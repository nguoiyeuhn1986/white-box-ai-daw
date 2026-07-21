/**
 * Phase 6.6 — Backend-neutral audio interface and scheduled command types.
 *
 * No live audio objects. Concrete MIDI/VST bytes resolved by backend adapters.
 */

import type { NoteId, InstrumentId } from "@/types/orchestralScore";
import type { CanonicalPitch } from "@/lib/fullScoreGeneration/types";
import type { MonotonicPlaybackClock } from "./clock";
import type { PlaybackEventId, PlaybackRoutingTargetId } from "./identity";
import type { InterpretedPedalParams } from "./interpretationTypes";
import type { PlaybackRoutingGraph } from "./routingGraphTypes";
import type {
  ResolvedSampleArticulation,
  SampleLibraryRegistry,
} from "./sampleLibraryTypes";
import type { RealtimeSchedulerConfiguration } from "./schedulerTypes";
import type {
  SampleArticulationActivation,
  SampleArticulationRelease,
} from "./sampleLibraryTypes";

export type PlaybackBackendLatency = {
  readonly outputLatencySeconds: number;
  readonly processingLatencySeconds: number;
  readonly totalCompensationSeconds: number;
};

export type ResolvedPlaybackBackendConfiguration = {
  readonly routingGraph: PlaybackRoutingGraph;
  readonly sampleRegistry: SampleLibraryRegistry;
  readonly scheduler: RealtimeSchedulerConfiguration;
  readonly latency: PlaybackBackendLatency;
};

export type StopAllPlaybackOptions = {
  readonly panic: boolean;
  readonly reason?: string;
};

export interface PlaybackAudioBackend {
  prepare(configuration: ResolvedPlaybackBackendConfiguration): Promise<void>;
  schedule(commands: readonly ScheduledPlaybackCommand[]): void;
  cancelAfter(timeSeconds: number): void;
  stopAll(options: StopAllPlaybackOptions): void;
  getClock(): MonotonicPlaybackClock;
  getLatency(): PlaybackBackendLatency;
  dispose(): Promise<void>;
}

export type ScheduledCommandReference = {
  readonly eventId: PlaybackEventId;
  readonly sourceNoteId: NoteId;
  readonly instrumentId: InstrumentId;
  readonly routingTargetId: PlaybackRoutingTargetId;
  readonly schedulingEpoch: number;
  readonly loopEpoch: number;
};

export type ScheduledNoteOn = {
  readonly kind: "noteOn";
  readonly timeSeconds: number;
  readonly ref: ScheduledCommandReference;
  readonly pitch: CanonicalPitch;
  readonly velocity: number;
  readonly expression: number;
  readonly gateDurationSeconds: number;
};

export type ScheduledNoteOff = {
  readonly kind: "noteOff";
  readonly timeSeconds: number;
  readonly ref: ScheduledCommandReference;
  readonly pitch: CanonicalPitch;
};

export type ScheduledArticulationChange = {
  readonly kind: "articulationChange";
  readonly timeSeconds: number;
  readonly ref: ScheduledCommandReference;
  readonly activation: SampleArticulationActivation;
  readonly release?: SampleArticulationRelease;
  readonly exactMatch: boolean;
  readonly fallbackUsed: boolean;
};

export type ScheduledExpressionPoint = {
  readonly kind: "expressionPoint";
  readonly timeSeconds: number;
  readonly ref: ScheduledCommandReference;
  readonly expression: number;
  readonly controllerIntent?: ResolvedSampleArticulation["dynamicIntent"]["controllerIntent"];
  readonly expressionIntent?: ResolvedSampleArticulation["dynamicIntent"]["expressionIntent"];
};

export type ScheduledPedalChange = {
  readonly kind: "pedalChange";
  readonly timeSeconds: number;
  readonly ref: ScheduledCommandReference;
  readonly pedal: InterpretedPedalParams;
};

export type ScheduledPitchTransition = {
  readonly kind: "pitchTransition";
  readonly timeSeconds: number;
  readonly ref: ScheduledCommandReference;
  readonly targetPitch: CanonicalPitch;
  readonly transitionIntent: "continuous" | "stepped" | "unsupported";
  readonly durationSeconds: number;
};

export type ScheduledAllNotesOff = {
  readonly kind: "allNotesOff";
  readonly timeSeconds: number;
  readonly ref?: ScheduledCommandReference;
  readonly panic: boolean;
};

export type ScheduledPlaybackCommand =
  | ScheduledNoteOn
  | ScheduledNoteOff
  | ScheduledArticulationChange
  | ScheduledExpressionPoint
  | ScheduledPedalChange
  | ScheduledPitchTransition
  | ScheduledAllNotesOff;
