/**
 * Phase 6.6 — Build timestamped scheduled commands from interpreted performance events.
 *
 * Pure — no backend I/O. Applies latency compensation as negative time offset on output.
 */

import type { InstrumentId } from "@/types/orchestralScore";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  type PlaybackDiagnostic,
} from "./diagnostics";
import type { PlaybackRoutingTargetId } from "./identity";
import { defaultRoutingTargetForInstrument } from "./routingProjection";
import type {
  InterpretedNoteParameters,
  InterpretedTremoloParams,
} from "./interpretationTypes";
import {
  derivedVoiceId,
  scheduleCommandKey,
} from "./playbackVoiceIdentity";
import type {
  PlaybackBackendLatency,
  ScheduledCommandReference,
  ScheduledPlaybackCommand,
} from "./playbackBackendTypes";
import type { PlaybackScheduleItem } from "./schedulerTypes";
import type { PlaybackTempoMap } from "./tempoMapTypes";
import type { ResolveSampleArticulationResult } from "./sampleLibraryTypes";
import { scoreDurationToSeconds, scorePositionToSeconds } from "./timeConversion";
import { MAX_TREMOLO_PULSES } from "./schedulerPolicy";

export type BuildPlaybackScheduleInput = {
  events: readonly InterpretedNoteParameters[];
  tempoMap: PlaybackTempoMap;
  routingTargets: Readonly<Record<string, PlaybackRoutingTargetId>>;
  sampleResolutions: Readonly<Record<string, ResolveSampleArticulationResult>>;
  schedulingEpoch: number;
  loopEpoch: number;
  latency: PlaybackBackendLatency;
  windowStartSeconds: number;
  windowEndSeconds: number;
  suppressedAttackSourceNoteIds?: ReadonlySet<string>;
};

function commandRef(
  note: InterpretedNoteParameters,
  routingTargetId: PlaybackRoutingTargetId,
  schedulingEpoch: number,
  loopEpoch: number
): ScheduledCommandReference {
  return Object.freeze({
    eventId: note.eventId,
    sourceNoteId: note.sourceNoteId,
    instrumentId: note.instrumentId as InstrumentId,
    routingTargetId,
    schedulingEpoch,
    loopEpoch,
  });
}

function applyLatency(timeSeconds: number, latency: PlaybackBackendLatency): number {
  return Math.max(0, timeSeconds - latency.totalCompensationSeconds);
}

function computeReleaseScoreSeconds(input: {
  note: InterpretedNoteParameters;
  startScoreSeconds: number;
  noteOnScoreSeconds: number;
  gateDurationScoreSeconds: number;
  fullDurationScoreSeconds: number;
}): number {
  const { note, startScoreSeconds, noteOnScoreSeconds, gateDurationScoreSeconds, fullDurationScoreSeconds } =
    input;
  if (note.tiedToNext) {
    return startScoreSeconds + fullDurationScoreSeconds;
  }
  const trimmedGate =
    gateDurationScoreSeconds * (1 - Math.max(0, Math.min(1, note.releaseTrimRatio)));
  return noteOnScoreSeconds + trimmedGate;
}

function expandTremoloCommands(input: {
  tremolo: InterpretedTremoloParams;
  noteOnTimeSeconds: number;
  noteOffTimeSeconds: number;
  ref: ScheduledCommandReference;
  pitch: InterpretedNoteParameters["soundingPitch"];
  velocity: number;
  expression: number;
}): ScheduledPlaybackCommand[] {
  const { tremolo, noteOnTimeSeconds, noteOffTimeSeconds, ref, pitch, velocity, expression } =
    input;
  const gateSeconds = Math.max(0, noteOffTimeSeconds - noteOnTimeSeconds);
  if (gateSeconds <= 0 || tremolo.rateHz <= 0) return [];

  const interval = 1 / (2 * tremolo.rateHz);
  const maxByDuration = Math.floor(gateSeconds / interval);
  const maxPulses = Math.min(
    MAX_TREMOLO_PULSES,
    tremolo.strokes > 0 ? tremolo.strokes : maxByDuration,
    maxByDuration
  );
  if (maxPulses <= 0) return [];

  const extra: ScheduledPlaybackCommand[] = [];
  for (let i = 1; i <= maxPulses; i += 1) {
    const pulseOn = noteOnTimeSeconds + i * interval;
    const pulseOff = pulseOn + interval * 0.5;
    if (pulseOn >= noteOffTimeSeconds) break;
    extra.push(
      Object.freeze({
        kind: "noteOff" as const,
        timeSeconds: Math.min(pulseOff, noteOffTimeSeconds),
        ref,
        pitch,
      })
    );
    if (pulseOn < noteOffTimeSeconds) {
      extra.push(
        Object.freeze({
          kind: "noteOn" as const,
          timeSeconds: pulseOn,
          ref,
          pitch,
          velocity,
          expression,
          gateDurationSeconds: Math.max(0, noteOffTimeSeconds - pulseOn),
        })
      );
    }
  }
  return extra;
}

function expandArpeggioCommands(input: {
  attackOffsetsMs: readonly number[];
  noteOnTimeSeconds: number;
  noteOffTimeSeconds: number;
  ref: ScheduledCommandReference;
  pitch: InterpretedNoteParameters["soundingPitch"];
  velocity: number;
  expression: number;
}): ScheduledPlaybackCommand[] {
  const sortedOffsets = [...input.attackOffsetsMs].sort((a, b) => a - b);
  const extra: ScheduledPlaybackCommand[] = [];
  let previousOn = input.noteOnTimeSeconds;

  for (const offsetMs of sortedOffsets) {
    if (offsetMs <= 0) continue;
    const arpOn = input.noteOnTimeSeconds + offsetMs / 1000;
    if (arpOn >= input.noteOffTimeSeconds) continue;
    extra.push(
      Object.freeze({
        kind: "noteOff" as const,
        timeSeconds: arpOn,
        ref: input.ref,
        pitch: input.pitch,
      })
    );
    extra.push(
      Object.freeze({
        kind: "noteOn" as const,
        timeSeconds: arpOn,
        ref: input.ref,
        pitch: input.pitch,
        velocity: input.velocity,
        expression: input.expression,
        gateDurationSeconds: Math.max(0, input.noteOffTimeSeconds - arpOn),
      })
    );
    previousOn = arpOn;
  }

  if (previousOn < input.noteOffTimeSeconds) {
    const hasFinalOff = extra.some(
      (c) => c.kind === "noteOff" && c.timeSeconds >= input.noteOffTimeSeconds - 0.0001
    );
    if (!hasFinalOff) {
      // Final release remains at noteOffTimeSeconds (added by caller).
    }
  }

  return extra;
}

function sortCommands(commands: ScheduledPlaybackCommand[]): ScheduledPlaybackCommand[] {
  return [...commands].sort((a, b) => {
    if (a.timeSeconds !== b.timeSeconds) return a.timeSeconds - b.timeSeconds;
    const order = (k: string) =>
      k === "articulationChange"
        ? 0
        : k === "expressionPoint"
          ? 1
          : k === "pedalChange"
            ? 2
            : k === "pitchTransition"
              ? 3
              : k === "noteOn"
                ? 4
                : 5;
    return order(a.kind) - order(b.kind);
  });
}

export function buildPlaybackScheduleItems(
  input: BuildPlaybackScheduleInput
): { items: readonly PlaybackScheduleItem[]; diagnostics: readonly PlaybackDiagnostic[] } {
  const diagnostics: PlaybackDiagnostic[] = [];
  const items: PlaybackScheduleItem[] = [];
  const compensation = input.latency.totalCompensationSeconds;
  const suppressed = input.suppressedAttackSourceNoteIds ?? new Set<string>();

  const sorted = [...input.events].sort((a, b) => {
    const aStart = scorePositionToSeconds(input.tempoMap, a.startOffset);
    const bStart = scorePositionToSeconds(input.tempoMap, b.startOffset);
    if (aStart !== bStart) return aStart - bStart;
    return String(a.sourceNoteId).localeCompare(String(b.sourceNoteId));
  });

  for (const note of sorted) {
    if (note.tiedFromPrevious) continue;

    const routingTargetId =
      input.routingTargets[String(note.instrumentId)] ??
      defaultRoutingTargetForInstrument(note.instrumentId as InstrumentId);

    const startScoreSeconds = scorePositionToSeconds(
      input.tempoMap,
      note.startOffset
    );
    const performedDuration = normalizeRational(note.performedDuration);
    const gateDurationScoreSeconds = scoreDurationToSeconds(
      input.tempoMap,
      Object.freeze({
        numerator: Math.round(
          performedDuration.numerator * note.gateRatio * 1000
        ),
        denominator: performedDuration.denominator * 1000,
      }),
      note.startOffset
    );
    const fullDurationScoreSeconds = scoreDurationToSeconds(
      input.tempoMap,
      performedDuration,
      note.startOffset
    );

    const attackDelaySeconds =
      gateDurationScoreSeconds * note.attackDelayRatio;
    const noteOnScoreSeconds = startScoreSeconds + attackDelaySeconds;
    const noteOffScoreSeconds = computeReleaseScoreSeconds({
      note,
      startScoreSeconds,
      noteOnScoreSeconds,
      gateDurationScoreSeconds,
      fullDurationScoreSeconds,
    });
    const endScoreSeconds = startScoreSeconds + fullDurationScoreSeconds;

    const noteOnTimeSeconds = applyLatency(noteOnScoreSeconds, input.latency);
    const noteOffTimeSeconds = applyLatency(noteOffScoreSeconds, input.latency);

    if (noteOffTimeSeconds < input.windowStartSeconds - compensation) continue;
    if (noteOnTimeSeconds > input.windowEndSeconds + compensation) continue;

    const ref = commandRef(
      note,
      routingTargetId,
      input.schedulingEpoch,
      input.loopEpoch
    );

    const commands: ScheduledPlaybackCommand[] = [];
    const suppressAttack = suppressed.has(String(note.sourceNoteId));

    const sampleResult = input.sampleResolutions[String(note.sourceNoteId)];
    if (sampleResult?.resolved) {
      const artTime = applyLatency(
        Math.max(0, noteOnScoreSeconds - 0.001),
        input.latency
      );
      commands.push(
        Object.freeze({
          kind: "articulationChange" as const,
          timeSeconds: artTime,
          ref,
          activation: sampleResult.resolved.activation,
          release: sampleResult.resolved.release,
          exactMatch: sampleResult.resolved.exactMatch,
          fallbackUsed: sampleResult.resolved.fallbackUsed,
        })
      );
      if (sampleResult.resolved.fallbackUsed) {
        diagnostics.push(
          playbackDiagnostic(
            PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_ARTICULATION_FALLBACK_USED,
            "info",
            "Articulation fallback used before note attack",
            [String(note.sourceNoteId)]
          )
        );
      }
      if (sampleResult.resolved.dynamicIntent.expressionIntent) {
        commands.push(
          Object.freeze({
            kind: "expressionPoint" as const,
            timeSeconds: artTime,
            ref,
            expression: note.expression,
            controllerIntent: sampleResult.resolved.dynamicIntent.controllerIntent,
            expressionIntent: sampleResult.resolved.dynamicIntent.expressionIntent,
          })
        );
      }
    }

    if (note.pedal) {
      commands.push(
        Object.freeze({
          kind: "pedalChange" as const,
          timeSeconds: applyLatency(startScoreSeconds, input.latency),
          ref,
          pedal: note.pedal,
        })
      );
    }

    if (note.legatoFromPrevious) {
      const transitionIntent = note.glissando?.transitionIntent ?? "unsupported";
      const legatoTime = applyLatency(
        Math.max(0, noteOnScoreSeconds - 0.002),
        input.latency
      );
      commands.push(
        Object.freeze({
          kind: "pitchTransition" as const,
          timeSeconds: legatoTime,
          ref,
          targetPitch: note.soundingPitch,
          transitionIntent,
          durationSeconds: Math.max(0, attackDelaySeconds || 0.05),
        })
      );
      if (transitionIntent === "unsupported") {
        diagnostics.push(
          playbackDiagnostic(
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_LEGATO_MAPPING_UNSUPPORTED,
            "info",
            "Legato transition unsupported — backend may fall back",
            [String(note.sourceNoteId)]
          )
        );
      }
    } else if (note.glissando) {
      commands.push(
        Object.freeze({
          kind: "pitchTransition" as const,
          timeSeconds: noteOnTimeSeconds,
          ref,
          targetPitch: note.glissando.targetPitch,
          transitionIntent: note.glissando.transitionIntent,
          durationSeconds: Math.max(0, gateDurationScoreSeconds),
        })
      );
    }

    const velocity = Math.max(
      1,
      Math.min(127, Math.round(note.velocity * note.attackEmphasis))
    );

    if (!suppressAttack) {
      commands.push(
        Object.freeze({
          kind: "noteOn" as const,
          timeSeconds: noteOnTimeSeconds,
          ref,
          pitch: note.soundingPitch,
          velocity,
          expression: note.expression,
          gateDurationSeconds: Math.max(0, noteOffTimeSeconds - noteOnTimeSeconds),
        })
      );
    }

    commands.push(
      Object.freeze({
        kind: "noteOff" as const,
        timeSeconds: noteOffTimeSeconds,
        ref,
        pitch: note.soundingPitch,
      })
    );

    if (note.arpeggio?.attackOffsetsMs.length) {
      commands.push(
        ...expandArpeggioCommands({
          attackOffsetsMs: note.arpeggio.attackOffsetsMs,
          noteOnTimeSeconds,
          noteOffTimeSeconds,
          ref,
          pitch: note.soundingPitch,
          velocity,
          expression: note.expression,
        })
      );
    }

    if (note.tremolo) {
      commands.push(
        ...expandTremoloCommands({
          tremolo: note.tremolo,
          noteOnTimeSeconds,
          noteOffTimeSeconds,
          ref,
          pitch: note.soundingPitch,
          velocity,
          expression: note.expression,
        })
      );
    }

    const sortedCommands = sortCommands(commands);
    const hasNoteOn = sortedCommands.some((c) => c.kind === "noteOn");
    const hasNoteOff = sortedCommands.some((c) => c.kind === "noteOff");
    if (hasNoteOn && !hasNoteOff) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_NOTE_OFF_MISSING,
          "warning",
          "Note-on without matching note-off",
          [String(note.sourceNoteId)]
        )
      );
    }

    const key = scheduleCommandKey({
      kind: "voice",
      eventId: note.eventId,
      sourceNoteId: note.sourceNoteId,
      timeSeconds: noteOnTimeSeconds,
      schedulingEpoch: input.schedulingEpoch,
      loopEpoch: input.loopEpoch,
    });

    items.push(
      Object.freeze({
        key,
        startScoreSeconds,
        endScoreSeconds,
        noteOnTimeSeconds: suppressAttack ? noteOffTimeSeconds : noteOnTimeSeconds,
        noteOffTimeSeconds,
        commands: Object.freeze(sortedCommands),
      })
    );

    if (gateDurationScoreSeconds <= 0 && !note.tiedToNext) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_NOTE_OFF_MISSING,
          "warning",
          "Zero gate duration — note-off scheduled for cleanup",
          [String(note.sourceNoteId)]
        )
      );
    }
  }

  return Object.freeze({
    items: Object.freeze(items),
    diagnostics: Object.freeze(diagnostics),
  });
}

export function voiceStateFromScheduleItem(input: {
  item: PlaybackScheduleItem;
  note: InterpretedNoteParameters;
  routingTargetId: PlaybackRoutingTargetId;
  schedulingEpoch: number;
  loopEpoch: number;
}): import("./schedulerTypes").DerivedVoiceState {
  return Object.freeze({
    voiceId: derivedVoiceId({
      eventId: input.note.eventId,
      sourceNoteId: input.note.sourceNoteId,
      schedulingEpoch: input.schedulingEpoch,
      loopEpoch: input.loopEpoch,
    }),
    phase: "planned" as const,
    eventId: input.note.eventId,
    sourceNoteId: input.note.sourceNoteId,
    instrumentId: input.note.instrumentId as InstrumentId,
    routingTargetId: input.routingTargetId,
    pitch: input.note.soundingPitch,
    schedulingEpoch: input.schedulingEpoch,
    loopEpoch: input.loopEpoch,
    noteOnTimeSeconds: input.item.noteOnTimeSeconds,
    noteOffTimeSeconds: input.item.noteOffTimeSeconds,
  });
}

export function findSustainingSourceNoteIds(input: {
  events: readonly InterpretedNoteParameters[];
  tempoMap: PlaybackTempoMap;
  scoreSeconds: number;
}): ReadonlySet<string> {
  const sustaining = new Set<string>();
  for (const note of input.events) {
    if (note.tiedFromPrevious) continue;
    const start = scorePositionToSeconds(input.tempoMap, note.startOffset);
    const performedDuration = normalizeRational(note.performedDuration);
    const fullDuration = scoreDurationToSeconds(
      input.tempoMap,
      performedDuration,
      note.startOffset
    );
    const end = start + fullDuration;
    if (start < input.scoreSeconds && end > input.scoreSeconds) {
      sustaining.add(String(note.sourceNoteId));
    }
  }
  return Object.freeze(sustaining);
}
