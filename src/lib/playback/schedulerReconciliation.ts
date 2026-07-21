/**
 * Phase 6.6 — Seek and loop reconciliation for the realtime scheduler.
 */

import type { MonotonicPlaybackClock } from "./clock";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  type PlaybackDiagnostic,
} from "./diagnostics";
import type { InterpretedNoteParameters } from "./interpretationTypes";
import { findSustainingSourceNoteIds } from "./buildPlaybackSchedulePlan";
import type { PlaybackAudioBackend, PlaybackBackendLatency } from "./playbackBackendTypes";
import type { PlaybackTempoMap } from "./tempoMapTypes";
import type { TransportSession } from "./transportStateMachine";
import type { RealtimeSchedulerState } from "./schedulerTypes";
import type { PlaybackControlEvent } from "./types";
import type { TimelineDurationTopology } from "@/lib/structuralEditing/timelineTypes";
import { resolveControlStateAtOffset } from "./controlStateAtPosition";
import { offsetFromGlobalPosition } from "./timeConversion";
import { SEEK_RETRIGGER_POLICY } from "./schedulerPolicy";

export function validateSchedulerLatency(
  latency: PlaybackBackendLatency
): readonly PlaybackDiagnostic[] {
  const diagnostics: PlaybackDiagnostic[] = [];
  if (
    latency.outputLatencySeconds < 0 ||
    latency.processingLatencySeconds < 0 ||
    latency.totalCompensationSeconds < 0
  ) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_LATENCY_INVALID,
        "error",
        "Negative latency values are invalid",
        []
      )
    );
  }
  if (
    latency.totalCompensationSeconds >
    latency.outputLatencySeconds + latency.processingLatencySeconds + 0.001
  ) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_LATENCY_INVALID,
        "warning",
        "Total compensation exceeds declared output + processing latency",
        []
      )
    );
  }
  return Object.freeze(diagnostics);
}

function resetSchedulerState(input: {
  session: TransportSession;
  scoreSeconds: number;
  suppressedAttackSourceNoteIds: ReadonlySet<string>;
  diagnostics: readonly PlaybackDiagnostic[];
}): RealtimeSchedulerState {
  return Object.freeze({
    schedulingCursorSeconds: input.scoreSeconds,
    schedulingEpoch: input.session.schedulingEpoch,
    loopEpoch: input.session.loopEpoch,
    scheduledKeys: Object.freeze(new Set<string>()),
    voices: Object.freeze({}),
    suppressedAttackSourceNoteIds: Object.freeze(
      new Set(input.suppressedAttackSourceNoteIds)
    ),
    diagnostics: Object.freeze([...input.diagnostics]),
  });
}

function endNonSustainingVoices(
  state: RealtimeSchedulerState,
  sustaining: ReadonlySet<string>
): Record<string, import("./schedulerTypes").DerivedVoiceState> {
  const next: Record<string, import("./schedulerTypes").DerivedVoiceState> = {};
  for (const [id, voice] of Object.entries(state.voices)) {
    if (sustaining.has(String(voice.sourceNoteId))) {
      next[id] = Object.freeze({ ...voice, phase: "active" as const });
    } else if (voice.phase !== "ended") {
      next[id] = Object.freeze({ ...voice, phase: "ended" as const });
    }
  }
  return next;
}

export function reconcileSchedulerOnSeek(input: {
  state: RealtimeSchedulerState;
  session: TransportSession;
  clock: MonotonicPlaybackClock;
  events: readonly InterpretedNoteParameters[];
  tempoMap: PlaybackTempoMap;
  controlEvents?: readonly PlaybackControlEvent[];
  topology?: TimelineDurationTopology;
  backend?: PlaybackAudioBackend;
}): RealtimeSchedulerState {
  const nowSeconds = input.clock.nowSeconds();
  const scoreSeconds = input.session.transport.scoreSeconds ?? 0;
  const diagnostics: PlaybackDiagnostic[] = [];

  if (input.backend) {
    input.backend.cancelAfter(nowSeconds);
  }

  let controlOk = true;
  if (input.controlEvents && input.topology) {
    const offset = offsetFromGlobalPosition(
      input.session.transport.position,
      input.topology
    );
    if (!offset) {
      controlOk = false;
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_SEEK_RECONCILIATION_FAILED,
          "warning",
          "Control state reconstruction failed at seek destination",
          []
        )
      );
    } else {
      resolveControlStateAtOffset(input.controlEvents, offset);
    }
  }

  const sustaining =
    SEEK_RETRIGGER_POLICY === "conservative"
      ? findSustainingSourceNoteIds({
          events: input.events,
          tempoMap: input.tempoMap,
          scoreSeconds,
        })
      : new Set<string>();

  const endedVoices = endNonSustainingVoices(input.state, sustaining);
  const next = resetSchedulerState({
    session: input.session,
    scoreSeconds,
    suppressedAttackSourceNoteIds: sustaining,
    diagnostics,
  });

  if (!controlOk) {
    return Object.freeze({
      ...next,
      voices: Object.freeze(endedVoices),
    });
  }

  return Object.freeze({
    ...next,
    voices: Object.freeze(endedVoices),
  });
}

export function reconcileSchedulerOnLoopWrap(input: {
  state: RealtimeSchedulerState;
  session: TransportSession;
  clock: MonotonicPlaybackClock;
  events: readonly InterpretedNoteParameters[];
  tempoMap: PlaybackTempoMap;
  loopEndScoreSeconds: number;
  loopStartScoreSeconds: number;
  backend?: PlaybackAudioBackend;
}): RealtimeSchedulerState {
  const nowSeconds = input.clock.nowSeconds();
  const diagnostics: PlaybackDiagnostic[] = [];

  if (input.backend) {
    input.backend.cancelAfter(nowSeconds);
  }

  const voicesPastLoopEnd: Record<string, import("./schedulerTypes").DerivedVoiceState> =
    {};
  for (const [id, voice] of Object.entries(input.state.voices)) {
    if (
      voice.noteOnTimeSeconds !== undefined &&
      voice.noteOffTimeSeconds !== undefined &&
      voice.noteOnTimeSeconds < input.loopEndScoreSeconds &&
      voice.noteOffTimeSeconds > input.loopEndScoreSeconds &&
      voice.phase !== "ended"
    ) {
      voicesPastLoopEnd[id] = Object.freeze({
        ...voice,
        phase: "releasing" as const,
        noteOffTimeSeconds: input.loopEndScoreSeconds,
      });
    }
  }

  const sustaining = findSustainingSourceNoteIds({
    events: input.events,
    tempoMap: input.tempoMap,
    scoreSeconds: input.loopStartScoreSeconds,
  });

  let failed = false;
  if (input.loopStartScoreSeconds < 0 || input.loopEndScoreSeconds <= input.loopStartScoreSeconds) {
    failed = true;
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_LOOP_RECONCILIATION_FAILED,
        "warning",
        "Invalid loop range during wrap reconciliation",
        []
      )
    );
  }

  const next = resetSchedulerState({
    session: input.session,
    scoreSeconds: input.loopStartScoreSeconds,
    suppressedAttackSourceNoteIds: sustaining,
    diagnostics,
  });

  return Object.freeze({
    ...next,
    voices: Object.freeze({ ...voicesPastLoopEnd }),
    diagnostics: Object.freeze(
      failed ? next.diagnostics : Object.freeze([...next.diagnostics])
    ),
  });
}

export function invalidateSchedulerOnSeek(input: {
  state: RealtimeSchedulerState;
  session: TransportSession;
  clock: MonotonicPlaybackClock;
  events?: readonly InterpretedNoteParameters[];
  tempoMap?: PlaybackTempoMap;
  topology?: TimelineDurationTopology;
  controlEvents?: readonly PlaybackControlEvent[];
  backend?: PlaybackAudioBackend;
}): RealtimeSchedulerState {
  if (input.events && input.tempoMap) {
    return reconcileSchedulerOnSeek({
      state: input.state,
      session: input.session,
      clock: input.clock,
      events: input.events,
      tempoMap: input.tempoMap,
      controlEvents: input.controlEvents,
      topology: input.topology,
      backend: input.backend,
    });
  }

  const nowSeconds = input.clock.nowSeconds();
  if (input.backend) {
    input.backend.cancelAfter(nowSeconds);
  }

  const scoreSeconds = input.session.transport.scoreSeconds ?? 0;
  return Object.freeze({
    schedulingCursorSeconds: scoreSeconds,
    schedulingEpoch: input.session.schedulingEpoch,
    loopEpoch: input.session.loopEpoch,
    scheduledKeys: Object.freeze(new Set<string>()),
    voices: Object.freeze({}),
    suppressedAttackSourceNoteIds: Object.freeze(new Set<string>()),
    diagnostics: Object.freeze([]),
  });
}
