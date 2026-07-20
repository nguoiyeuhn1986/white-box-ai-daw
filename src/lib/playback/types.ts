/**
 * Phase 6.1 — Canonical playback projection and runtime contracts.
 *
 * Immutable derived performance data only — never mutates score notation.
 * No audio nodes, DOM refs, timers, or device state.
 */

import type {
  InstrumentId,
  MeasureId,
  NoteId,
  StaffId,
  TrackId,
  VoiceId,
} from "@/types/orchestralScore";
import type { InstrumentChangeEvent } from "@/lib/instrumentTopology/doublingChangeTypes";
import type { PercussionMap } from "@/lib/instrumentTopology/percussionMapTypes";
import type { PercussionSoundId } from "@/lib/orchestralSemantics/types";
import type { CanonicalPitch } from "@/lib/fullScoreGeneration/types";
import type { ExpressiveMarkState } from "@/types/expressiveMarks";
import type {
  ArticulationKind,
  DynamicKind,
  HairpinKind,
} from "@/types/expressiveMarks";
import type { PerformanceMarkState } from "@/types/performanceMarks";
import type { PedalKind } from "@/types/performanceMarks";
import type { NoteRoutingState } from "@/types/noteRouting";
import type { ScoreEventsState } from "@/types/scoreEvents";
import type { ScoreTimeline } from "@/types/scoreTimeline";
import type { Rational } from "@/types/scorePosition";
import type { Tracks } from "@/types/music";
import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import type {
  InstrumentDefinition,
  StaffDefinition,
  StaffTrackMapping,
} from "@/types/orchestralScore";
import type { PlaybackDiagnostic } from "./diagnostics";
import type {
  PlaybackConfigurationId,
  PlaybackProjectionId,
  PlaybackEventId,
  PlaybackControlEventId,
  PlaybackRoutingGraphId,
  PlaybackRoutingTargetId,
} from "./identity";

export type { CanonicalPitch };

/** Absolute whole-note offset from score start (derived, not persisted). */
export type RationalScoreOffset = Rational;

export type PlaybackRange =
  | { type: "fullScore" }
  | {
      type: "measureRange";
      startMeasureId: MeasureId;
      endMeasureId: MeasureId;
    }
  | {
      type: "musicalRange";
      start: GlobalRationalPosition;
      end: GlobalRationalPosition;
    };

export type ResolvedPlaybackRange = {
  type: PlaybackRange["type"];
  start: GlobalRationalPosition;
  end: GlobalRationalPosition;
  startOffset: RationalScoreOffset;
  endOffset: RationalScoreOffset;
};

export type PlaybackProjectionRequest = {
  documentId: string;
  scoreRevision: number;
  range: PlaybackRange;
  instrumentIds?: InstrumentId[];
  playbackConfigurationId: PlaybackConfigurationId;
};

/** Phase 6.1 semantic tempo index on projections (no clock conversion). */
export type PlaybackProjectionTempoIndexEntry = {
  position: GlobalRationalPosition;
  offset: RationalScoreOffset;
  bpm?: number;
  text?: string;
  beatUnit?: import("@/types/scoreEvents").TempoBeatUnit;
};

export type PlaybackProjectionTempoIndex = readonly PlaybackProjectionTempoIndexEntry[];

export type PlaybackArticulationState = {
  kinds: readonly ArticulationKind[];
};

export type PlaybackExpressionState = {
  dynamic?: DynamicKind;
  velocityHint?: number;
};

export type PlaybackNoteEvent = {
  readonly kind: "note";
  id: PlaybackEventId;
  sourceNoteId: NoteId;
  instrumentId: InstrumentId;
  trackId: TrackId;
  staffId: StaffId;
  voiceId: VoiceId;
  start: RationalScoreOffset;
  duration: Rational;
  globalStart: GlobalRationalPosition;
  soundingPitch: CanonicalPitch;
  velocity: number;
  articulationState: PlaybackArticulationState;
  expressionState: PlaybackExpressionState;
  routingTargetId: PlaybackRoutingTargetId;
};

export type PlaybackChordEvent = {
  readonly kind: "chord";
  id: PlaybackEventId;
  sourceNoteIds: readonly NoteId[];
  instrumentId: InstrumentId;
  trackId: TrackId;
  staffId: StaffId;
  voiceId: VoiceId;
  start: RationalScoreOffset;
  duration: Rational;
  globalStart: GlobalRationalPosition;
  notes: readonly {
    sourceNoteId: NoteId;
    soundingPitch: CanonicalPitch;
    velocity: number;
    articulationState: PlaybackArticulationState;
  }[];
  expressionState: PlaybackExpressionState;
  routingTargetId: PlaybackRoutingTargetId;
};

export type PlaybackPercussionEvent = {
  readonly kind: "percussion";
  id: PlaybackEventId;
  sourceNoteId: NoteId;
  instrumentId: InstrumentId;
  trackId: TrackId;
  staffId: StaffId;
  voiceId: VoiceId;
  start: RationalScoreOffset;
  duration: Rational;
  globalStart: GlobalRationalPosition;
  percussionSoundId: PercussionSoundId;
  pitched: boolean;
  soundingPitch?: CanonicalPitch;
  velocity: number;
  articulationState: PlaybackArticulationState;
  expressionState: PlaybackExpressionState;
  routingTargetId: PlaybackRoutingTargetId;
};

export type PlaybackPerformanceEvent =
  | PlaybackNoteEvent
  | PlaybackChordEvent
  | PlaybackPercussionEvent;

export type PlaybackDynamicEvent = {
  readonly controlKind: "dynamic";
  id: PlaybackControlEventId;
  instrumentId: InstrumentId;
  staffId: StaffId;
  anchor: GlobalRationalPosition;
  offset: RationalScoreOffset;
  kind: DynamicKind;
};

export type PlaybackHairpinEvent = {
  readonly controlKind: "hairpin";
  id: PlaybackControlEventId;
  instrumentId: InstrumentId;
  staffId: StaffId;
  kind: HairpinKind;
  start: GlobalRationalPosition;
  end: GlobalRationalPosition;
  startOffset: RationalScoreOffset;
  endOffset: RationalScoreOffset;
};

export type PlaybackPedalEvent = {
  readonly controlKind: "pedal";
  id: PlaybackControlEventId;
  instrumentId: InstrumentId;
  staffId: StaffId;
  kind: PedalKind;
  start: GlobalRationalPosition;
  end: GlobalRationalPosition;
  startOffset: RationalScoreOffset;
  endOffset: RationalScoreOffset;
};

export type PlaybackTechniqueEvent = {
  readonly controlKind: "technique";
  id: PlaybackControlEventId;
  instrumentId: InstrumentId;
  staffId: StaffId;
  anchor: GlobalRationalPosition;
  offset: RationalScoreOffset;
  text: string;
};

export type PlaybackInstrumentChangeEvent = {
  readonly controlKind: "instrumentChange";
  id: PlaybackControlEventId;
  projectInstrumentId: InstrumentId;
  anchor: GlobalRationalPosition;
  offset: RationalScoreOffset;
  fromRegistryInstrumentId: string;
  toRegistryInstrumentId: string;
  sourceChangeEventId: string;
};

export type PlaybackSectionStateEvent = {
  readonly controlKind: "sectionState";
  id: PlaybackControlEventId;
  instrumentId: InstrumentId;
  anchor: GlobalRationalPosition;
  offset: RationalScoreOffset;
  sectionLabel: string;
};

export type PlaybackControlEvent =
  | PlaybackDynamicEvent
  | PlaybackHairpinEvent
  | PlaybackPedalEvent
  | PlaybackTechniqueEvent
  | PlaybackInstrumentChangeEvent
  | PlaybackSectionStateEvent;

export type PlaybackInstrumentAssignment = {
  instrumentId: InstrumentId;
  routingTargetId: PlaybackRoutingTargetId;
};

export type PlaybackRoutingProjection = {
  graphId: PlaybackRoutingGraphId;
  assignments: readonly PlaybackInstrumentAssignment[];
  noteTargets: Readonly<Record<string, PlaybackRoutingTargetId>>;
};

export type PlaybackProjection = {
  id: PlaybackProjectionId;
  documentId: string;
  sourceRevision: number;
  sourceFingerprint: string;
  range: ResolvedPlaybackRange;
  tempoIndex: PlaybackProjectionTempoIndex;
  events: readonly PlaybackPerformanceEvent[];
  controlEvents: readonly PlaybackControlEvent[];
  routing: PlaybackRoutingProjection;
  diagnostics: readonly PlaybackDiagnostic[];
};

export type PlaybackDocumentSnapshot = {
  documentId: string;
  scoreRevision: number;
  timeline: ScoreTimeline;
  instruments: InstrumentDefinition[];
  staves: StaffDefinition[];
  staffTrackMappings: StaffTrackMapping[];
  instrumentChanges?: readonly InstrumentChangeEvent[];
  expressiveMarks?: ExpressiveMarkState;
  performanceMarks?: PerformanceMarkState;
  percussionMaps?: readonly PercussionMap[];
  /** Display-only — never affects projection sounding pitch. */
  pitchDisplay?: "concert" | "written";
};

export type PlaybackProjectionInput = {
  snapshot: PlaybackDocumentSnapshot;
  tracks: Tracks;
  scoreEvents: ScoreEventsState;
  noteRouting: NoteRoutingState;
  request: PlaybackProjectionRequest;
  configuration: PlaybackConfiguration;
  fallbackTimeSignature?: string;
  fallbackTempo?: number;
};

export type PlaybackConfiguration = {
  id: PlaybackConfigurationId;
  name: string;
  routingGraphId: PlaybackRoutingGraphId;
  masterGainDb: number;
  sampleRatePreference?: number;
  bufferSizePreference?: number;
  instrumentAssignments: readonly PlaybackInstrumentAssignment[];
};

export type PlaybackLoopRange = {
  start: GlobalRationalPosition;
  end: GlobalRationalPosition;
};

export type PlaybackTransportState = {
  status:
    | "stopped"
    | "starting"
    | "playing"
    | "paused"
    | "seeking"
    | "stopping"
    | "error";
  position: GlobalRationalPosition;
  loop?: PlaybackLoopRange;
  playbackRate: number;
  projectionId?: PlaybackProjectionId;
  /** Runtime score-time seconds at `position` (Phase 6.2). */
  scoreSeconds?: number;
  errorMessage?: string;
};

export type PlaybackEngineStatus =
  | "idle"
  | "armed"
  | "running"
  | "error"
  | "unsupported";

export type PlaybackActiveVoiceSnapshot = {
  eventId: PlaybackEventId;
  sourceNoteId: NoteId;
  instrumentId: InstrumentId;
  routingTargetId: PlaybackRoutingTargetId;
};

export type PlaybackRuntimeSnapshot = {
  transport: PlaybackTransportState;
  activeVoices: readonly PlaybackActiveVoiceSnapshot[];
  engineStatus: PlaybackEngineStatus;
  diagnostics: readonly PlaybackDiagnostic[];
};

export const DEFAULT_PLAYBACK_VOICE_ID = "voice-default" as VoiceId;

export function createDefaultPlaybackTransportState(): PlaybackTransportState {
  return Object.freeze({
    status: "stopped",
    position: Object.freeze({
      measureId: "" as MeasureId,
      position: Object.freeze({ numerator: 0, denominator: 1 }),
    }),
    playbackRate: 1,
  });
}

export function createDefaultPlaybackRuntimeSnapshot(): PlaybackRuntimeSnapshot {
  return Object.freeze({
    transport: createDefaultPlaybackTransportState(),
    activeVoices: Object.freeze([]),
    engineStatus: "idle",
    diagnostics: Object.freeze([]),
  });
}
