/**
 * Phase 6.6 — Realtime scheduler configuration and voice lifecycle types.
 */

import type { NoteId, InstrumentId } from "@/types/orchestralScore";
import type { CanonicalPitch } from "@/lib/fullScoreGeneration/types";
import type { PlaybackDiagnostic } from "./diagnostics";
import type { PlaybackEventId, PlaybackRoutingTargetId } from "./identity";
import type { ScheduledPlaybackCommand } from "./playbackBackendTypes";

export type RealtimeSchedulerConfiguration = {
  readonly lookaheadSeconds: number;
  readonly schedulingIntervalSeconds: number;
  readonly lateEventToleranceSeconds: number;
  readonly maximumBatchSize: number;
};

export const DEFAULT_REALTIME_SCHEDULER_CONFIGURATION: RealtimeSchedulerConfiguration =
  Object.freeze({
    lookaheadSeconds: 0.5,
    schedulingIntervalSeconds: 0.05,
    lateEventToleranceSeconds: 0.02,
    maximumBatchSize: 256,
  });

export type VoiceLifecyclePhase =
  | "planned"
  | "scheduled"
  | "active"
  | "releasing"
  | "ended";

export type DerivedVoiceState = {
  readonly voiceId: string;
  readonly phase: VoiceLifecyclePhase;
  readonly eventId: PlaybackEventId;
  readonly sourceNoteId: NoteId;
  readonly instrumentId: InstrumentId;
  readonly routingTargetId: PlaybackRoutingTargetId;
  readonly pitch: CanonicalPitch;
  readonly schedulingEpoch: number;
  readonly loopEpoch: number;
  readonly noteOnTimeSeconds?: number;
  readonly noteOffTimeSeconds?: number;
};

export type RealtimeSchedulerState = {
  readonly schedulingCursorSeconds: number;
  readonly schedulingEpoch: number;
  readonly loopEpoch: number;
  readonly scheduledKeys: ReadonlySet<string>;
  readonly voices: Readonly<Record<string, DerivedVoiceState>>;
  /** Source note IDs whose attacks are suppressed (conservative seek sustain). */
  readonly suppressedAttackSourceNoteIds: ReadonlySet<string>;
  readonly diagnostics: readonly PlaybackDiagnostic[];
};

export type SchedulerTickResult = {
  readonly state: RealtimeSchedulerState;
  readonly commands: readonly ScheduledPlaybackCommand[];
  readonly diagnostics: readonly PlaybackDiagnostic[];
};

export type PlaybackScheduleItem = {
  readonly key: string;
  readonly startScoreSeconds: number;
  readonly endScoreSeconds: number;
  readonly noteOnTimeSeconds: number;
  readonly noteOffTimeSeconds: number;
  readonly commands: readonly ScheduledPlaybackCommand[];
};
