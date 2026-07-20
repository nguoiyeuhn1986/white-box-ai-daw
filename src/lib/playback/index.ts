/**
 * Phase 6.1 — Canonical playback projection and runtime model.
 *
 * Pure projection only — no audio device, Web Audio, timers, or score mutation.
 */

export {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  sortPlaybackDiagnostics,
  type PlaybackDiagnostic,
  type PlaybackDiagnosticCode,
  type PlaybackDiagnosticSeverity,
} from "./diagnostics";

export {
  asPlaybackConfigurationId,
  asPlaybackControlEventId,
  asPlaybackEventId,
  asPlaybackProjectionId,
  asPlaybackRoutingGraphId,
  asPlaybackRoutingTargetId,
  derivedPlaybackEventId,
  derivedPlaybackProjectionId,
  type PlaybackConfigurationId,
  type PlaybackControlEventId,
  type PlaybackEventId,
  type PlaybackProjectionId,
  type PlaybackRoutingGraphId,
  type PlaybackRoutingTargetId,
} from "./identity";

export type {
  CanonicalPitch,
  PlaybackActiveVoiceSnapshot,
  PlaybackArticulationState,
  PlaybackChordEvent,
  PlaybackConfiguration,
  PlaybackControlEvent,
  PlaybackDocumentSnapshot,
  PlaybackDynamicEvent,
  PlaybackEngineStatus,
  PlaybackExpressionState,
  PlaybackHairpinEvent,
  PlaybackInstrumentAssignment,
  PlaybackInstrumentChangeEvent,
  PlaybackLoopRange,
  PlaybackNoteEvent,
  PlaybackPedalEvent,
  PlaybackPerformanceEvent,
  PlaybackPercussionEvent,
  PlaybackProjection,
  PlaybackProjectionInput,
  PlaybackProjectionRequest,
  PlaybackRange,
  PlaybackRoutingProjection,
  PlaybackRuntimeSnapshot,
  PlaybackSectionStateEvent,
  PlaybackTechniqueEvent,
  PlaybackTempoMap,
  PlaybackTempoMapEntry,
  PlaybackTransportState,
  RationalScoreOffset,
  ResolvedPlaybackRange,
} from "./types";

export {
  createDefaultPlaybackRuntimeSnapshot,
  createDefaultPlaybackTransportState,
  DEFAULT_PLAYBACK_VOICE_ID,
} from "./types";

export {
  parseSerializedPlaybackProjection,
  serializeCanonical,
  serializeGlobalPosition,
  serializePlaybackProjection,
  serializeRational,
  sortKeysDeep,
  stableFingerprint,
} from "./serialize";

export {
  computePlaybackSourceFingerprint,
  fingerprintMatchesRequest,
} from "./fingerprint";

export {
  resolvePlaybackRange,
  positionWithinResolvedRange,
  eventEndOffset,
} from "./resolvePlaybackRange";

export { projectPlaybackTempoMap } from "./tempoProjection";

export {
  buildPlaybackRoutingProjection,
  createDefaultPlaybackConfiguration,
  defaultRoutingTargetForInstrument,
  resolveNoteRoutingTarget,
  validatePlaybackConfiguration,
} from "./routingProjection";

export {
  resolveEffectivePlaybackInstrument,
  type EffectivePlaybackInstrument,
} from "./resolveEffectivePlaybackInstrument";

export {
  projectCanonicalNotes,
  concertSpellingUnaffectedByWrittenDisplay,
} from "./projectCanonicalNotes";

export { projectPlaybackControlEvents } from "./projectPlaybackControlEvents";

export { normalizePlaybackProjection } from "./normalizePlaybackProjection";

export {
  validatePlaybackProjection,
  projectionHasBlockingErrors,
} from "./validatePlaybackProjection";

export { buildPlaybackProjection } from "./buildPlaybackProjection";
