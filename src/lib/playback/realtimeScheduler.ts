/**
 * Phase 6.6 — Realtime scheduler with voice lifecycle and lookahead batching.
 *
 * Backend-independent. Does not mutate canonical score state.
 */

import type { MonotonicPlaybackClock } from "./clock";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  sortPlaybackDiagnostics,
  type PlaybackDiagnostic,
} from "./diagnostics";
import type { InterpretedNoteParameters } from "./interpretationTypes";
import {
  buildPlaybackScheduleItems,
  voiceStateFromScheduleItem,
} from "./buildPlaybackSchedulePlan";
import { defaultRoutingTargetForInstrument } from "./routingProjection";
import type { PlaybackRoutingTargetId } from "./identity";
import type { InstrumentId } from "@/types/orchestralScore";
import {
  isScheduleCancelled,
  scheduleCommandKey,
} from "./playbackVoiceIdentity";
import type {
  PlaybackAudioBackend,
  PlaybackBackendLatency,
  ScheduledPlaybackCommand,
} from "./playbackBackendTypes";
import type { ResolveSampleArticulationResult } from "./sampleLibraryTypes";
import type { PlaybackTempoMap } from "./tempoMapTypes";
import type { TransportSession } from "./transportStateMachine";
import type {
  DerivedVoiceState,
  RealtimeSchedulerConfiguration,
  RealtimeSchedulerState,
  SchedulerTickResult,
  VoiceLifecyclePhase,
} from "./schedulerTypes";
import { DEFAULT_REALTIME_SCHEDULER_CONFIGURATION } from "./schedulerTypes";
import {
  validateSchedulerLatency,
} from "./schedulerReconciliation";

export function createRealtimeSchedulerState(input?: {
  schedulingEpoch?: number;
  loopEpoch?: number;
}): RealtimeSchedulerState {
  return Object.freeze({
    schedulingCursorSeconds: 0,
    schedulingEpoch: input?.schedulingEpoch ?? 0,
    loopEpoch: input?.loopEpoch ?? 0,
    scheduledKeys: Object.freeze(new Set<string>()),
    voices: Object.freeze({}),
    suppressedAttackSourceNoteIds: Object.freeze(new Set<string>()),
    diagnostics: Object.freeze([]),
  });
}

const VALID_PHASE_TRANSITIONS: Record<VoiceLifecyclePhase, VoiceLifecyclePhase[]> = {
  planned: ["scheduled", "ended"],
  scheduled: ["active", "ended"],
  active: ["releasing", "ended"],
  releasing: ["ended"],
  ended: [],
};

function isValidPhaseTransition(
  from: VoiceLifecyclePhase,
  to: VoiceLifecyclePhase
): boolean {
  return VALID_PHASE_TRANSITIONS[from].includes(to);
}

function syncEpochFromSession(
  state: RealtimeSchedulerState,
  session: TransportSession,
  scoreSeconds: number
): RealtimeSchedulerState {
  if (
    state.schedulingEpoch === session.schedulingEpoch &&
    state.loopEpoch === session.loopEpoch
  ) {
    return state;
  }
  return Object.freeze({
    schedulingCursorSeconds: scoreSeconds,
    schedulingEpoch: session.schedulingEpoch,
    loopEpoch: session.loopEpoch,
    scheduledKeys: Object.freeze(new Set<string>()),
    voices: Object.freeze({}),
    suppressedAttackSourceNoteIds: Object.freeze(new Set<string>()),
    diagnostics: Object.freeze([]),
  });
}

function updateVoicePhase(
  voices: Record<string, DerivedVoiceState>,
  voiceId: string,
  phase: VoiceLifecyclePhase,
  diagnostics: PlaybackDiagnostic[]
): Record<string, DerivedVoiceState> {
  const existing = voices[voiceId];
  if (!existing) return voices;
  if (!isValidPhaseTransition(existing.phase, phase)) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_VOICE_STATE_INVALID,
        "warning",
        `Invalid voice phase transition ${existing.phase} → ${phase}`,
        [voiceId]
      )
    );
    return voices;
  }
  return {
    ...voices,
    [voiceId]: Object.freeze({ ...existing, phase }),
  };
}

function advanceVoicePhasesForTime(
  voices: Record<string, DerivedVoiceState>,
  nowSeconds: number,
  diagnostics: PlaybackDiagnostic[]
): Record<string, DerivedVoiceState> {
  let next = { ...voices };
  for (const [id, voice] of Object.entries(next)) {
    if (voice.phase === "ended") continue;
    if (
      voice.noteOffTimeSeconds !== undefined &&
      nowSeconds >= voice.noteOffTimeSeconds &&
      (voice.phase === "active" || voice.phase === "scheduled")
    ) {
      next = updateVoicePhase(next, id, "releasing", diagnostics);
    }
    if (
      voice.noteOffTimeSeconds !== undefined &&
      nowSeconds >= voice.noteOffTimeSeconds + 0.001 &&
      next[id]?.phase === "releasing"
    ) {
      next = updateVoicePhase(next, id, "ended", diagnostics);
    }
    if (
      voice.noteOnTimeSeconds !== undefined &&
      nowSeconds >= voice.noteOnTimeSeconds &&
      next[id]?.phase === "scheduled"
    ) {
      next = updateVoicePhase(next, id, "active", diagnostics);
    }
  }
  return next;
}

export function tickRealtimeScheduler(input: {
  state: RealtimeSchedulerState;
  session: TransportSession;
  clock: MonotonicPlaybackClock;
  tempoMap: PlaybackTempoMap;
  events: readonly InterpretedNoteParameters[];
  routingTargets: Readonly<Record<string, PlaybackRoutingTargetId>>;
  sampleResolutions: Readonly<Record<string, ResolveSampleArticulationResult>>;
  latency: PlaybackBackendLatency;
  config?: RealtimeSchedulerConfiguration;
  backend?: PlaybackAudioBackend;
  backendPrepared?: boolean;
  loopRange?: { startScoreSeconds: number; endScoreSeconds: number };
}): SchedulerTickResult {
  const config = input.config ?? DEFAULT_REALTIME_SCHEDULER_CONFIGURATION;
  const diagnostics: PlaybackDiagnostic[] = [];

  const scoreSeconds = input.session.transport.scoreSeconds ?? 0;
  const state = syncEpochFromSession(input.state, input.session, scoreSeconds);

  diagnostics.push(...validateSchedulerLatency(input.latency));

  if (input.backend && input.backendPrepared === false) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_BACKEND_NOT_READY,
        "warning",
        "Backend not ready — commands not dispatched",
        []
      )
    );
  }

  const nowSeconds = input.clock.nowSeconds();
  const windowStart = Math.max(state.schedulingCursorSeconds, scoreSeconds);
  const windowEnd = scoreSeconds + config.lookaheadSeconds;

  const built = buildPlaybackScheduleItems({
    events: input.events,
    tempoMap: input.tempoMap,
    routingTargets: input.routingTargets,
    sampleResolutions: input.sampleResolutions,
    schedulingEpoch: state.schedulingEpoch,
    loopEpoch: state.loopEpoch,
    latency: input.latency,
    windowStartSeconds: windowStart,
    windowEndSeconds: windowEnd,
    suppressedAttackSourceNoteIds: state.suppressedAttackSourceNoteIds,
  });
  diagnostics.push(...built.diagnostics);
  diagnostics.push(...state.diagnostics);

  const batch: ScheduledPlaybackCommand[] = [];
  const scheduledKeys = new Set(state.scheduledKeys);
  let voices: Record<string, DerivedVoiceState> = { ...state.voices };

  for (const item of built.items) {
    if (scheduledKeys.has(item.key)) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_SCHEDULER_DUPLICATE_EVENT,
          "info",
          "Duplicate schedule blocked",
          [item.key]
        )
      );
      continue;
    }

    const firstRef = item.commands.find((c) => c.ref !== undefined)?.ref;
    if (
      firstRef &&
      isScheduleCancelled(input.session.cancelledScheduledEventIds, firstRef.eventId)
    ) {
      continue;
    }

    const note = firstRef
      ? input.events.find((e) => String(e.sourceNoteId) === String(firstRef.sourceNoteId))
      : undefined;
    if (!note) continue;

    const routingTargetId =
      input.routingTargets[String(note.instrumentId)] ??
      defaultRoutingTargetForInstrument(note.instrumentId as InstrumentId);

    const voice = voiceStateFromScheduleItem({
      item,
      note,
      routingTargetId,
      schedulingEpoch: state.schedulingEpoch,
      loopEpoch: state.loopEpoch,
    });
    voices[voice.voiceId] = Object.freeze({ ...voice, phase: "planned" });

    for (const command of item.commands) {
      if (!command.ref) continue;
      const cmdKey = scheduleCommandKey({
        kind: command.kind,
        eventId: command.ref.eventId,
        sourceNoteId: command.ref.sourceNoteId,
        timeSeconds: command.timeSeconds,
        schedulingEpoch: state.schedulingEpoch,
        loopEpoch: state.loopEpoch,
      });

      if (scheduledKeys.has(cmdKey)) continue;

      if (command.timeSeconds < nowSeconds - config.lateEventToleranceSeconds) {
        diagnostics.push(
          playbackDiagnostic(
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_SCHEDULER_LATE_EVENT,
            "warning",
            "Late event skipped",
            [cmdKey]
          )
        );
        continue;
      }

      if (batch.length >= config.maximumBatchSize) {
        diagnostics.push(
          playbackDiagnostic(
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_SCHEDULER_QUEUE_OVERFLOW,
            "warning",
            "Batch size limit reached — remaining deferred",
            [String(config.maximumBatchSize)]
          )
        );
        break;
      }

      batch.push(command);
      scheduledKeys.add(cmdKey);
      if (command.kind === "noteOn") {
        voices = updateVoicePhase(voices, voice.voiceId, "scheduled", diagnostics);
      }
    }

    scheduledKeys.add(item.key);
  }

  if (input.backend && input.backendPrepared !== false && batch.length > 0) {
    input.backend.schedule(batch);
  }

  voices = advanceVoicePhasesForTime(voices, scoreSeconds, diagnostics);

  const nextState: RealtimeSchedulerState = Object.freeze({
    schedulingCursorSeconds: windowEnd,
    schedulingEpoch: state.schedulingEpoch,
    loopEpoch: state.loopEpoch,
    scheduledKeys: Object.freeze(scheduledKeys),
    voices: Object.freeze(voices),
    suppressedAttackSourceNoteIds: state.suppressedAttackSourceNoteIds,
    diagnostics: Object.freeze([]),
  });

  return Object.freeze({
    state: nextState,
    commands: Object.freeze(batch),
    diagnostics: sortPlaybackDiagnostics(diagnostics),
  });
}

export function panicRealtimeScheduler(input: {
  state: RealtimeSchedulerState;
  session: TransportSession;
  clock: MonotonicPlaybackClock;
  backend?: PlaybackAudioBackend;
}): SchedulerTickResult {
  const nowSeconds = input.clock.nowSeconds();
  const panicCommand: ScheduledPlaybackCommand = Object.freeze({
    kind: "allNotesOff",
    timeSeconds: nowSeconds,
    panic: true,
  });

  if (input.backend) {
    input.backend.stopAll({ panic: true, reason: "scheduler-panic" });
    input.backend.schedule([panicCommand]);
  }

  const endedVoices: Record<string, DerivedVoiceState> = {};
  for (const [id, voice] of Object.entries(input.state.voices)) {
    endedVoices[id] = Object.freeze({ ...voice, phase: "ended" as const });
  }

  return Object.freeze({
    state: Object.freeze({
      ...input.state,
      schedulingCursorSeconds: input.session.transport.scoreSeconds ?? 0,
      scheduledKeys: Object.freeze(new Set<string>()),
      voices: Object.freeze(endedVoices),
      suppressedAttackSourceNoteIds: Object.freeze(new Set<string>()),
      diagnostics: Object.freeze([
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_PANIC_REQUIRED,
          "info",
          "All-notes-off panic issued",
          []
        ),
      ]),
    }),
    commands: Object.freeze([panicCommand]),
    diagnostics: sortPlaybackDiagnostics([
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_PANIC_REQUIRED,
        "info",
        "All-notes-off panic issued",
        []
      ),
    ]),
  });
}

export {
  reconcileSchedulerOnSeek,
  reconcileSchedulerOnLoopWrap,
  invalidateSchedulerOnSeek,
} from "./schedulerReconciliation";

export function resolveActiveVoiceSnapshots(
  state: RealtimeSchedulerState
): import("./types").PlaybackActiveVoiceSnapshot[] {
  return Object.values(state.voices)
    .filter((v) => v.phase === "active" || v.phase === "scheduled")
    .sort((a, b) => String(a.voiceId).localeCompare(String(b.voiceId)))
    .map((v) =>
      Object.freeze({
        eventId: v.eventId,
        sourceNoteId: v.sourceNoteId,
        instrumentId: v.instrumentId,
        routingTargetId: v.routingTargetId,
      })
    );
}

export function resolvePlaybackRuntimeSnapshot(input: {
  session: TransportSession;
  schedulerState: RealtimeSchedulerState;
  engineStatus?: import("./types").PlaybackEngineStatus;
}): import("./types").PlaybackRuntimeSnapshot {
  return Object.freeze({
    transport: input.session.transport,
    activeVoices: Object.freeze(resolveActiveVoiceSnapshots(input.schedulerState)),
    engineStatus: input.engineStatus ?? "running",
    diagnostics: Object.freeze([...input.schedulerState.diagnostics]),
  });
}
