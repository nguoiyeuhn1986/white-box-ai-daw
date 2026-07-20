/**
 * Phase 6.1–6.2 — Canonical playback projection, tempo map, transport.
 *
 * Pure projection and musical clock only — no audio device or voice scheduling.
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
  PlaybackProjectionTempoIndex,
  PlaybackProjectionTempoIndexEntry,
  PlaybackRange,
  PlaybackRoutingProjection,
  PlaybackRuntimeSnapshot,
  PlaybackSectionStateEvent,
  PlaybackTechniqueEvent,
  PlaybackTransportState,
  RationalScoreOffset,
  ResolvedPlaybackRange,
} from "./types";

export {
  createDefaultPlaybackRuntimeSnapshot,
  createDefaultPlaybackTransportState,
  DEFAULT_PLAYBACK_VOICE_ID,
} from "./types";

export type {
  PlaybackTempoCurve,
  PlaybackTempoMap,
  PlaybackTempoSegment,
} from "./tempoMapTypes";

export { emptyPlaybackTempoMap } from "./tempoMapTypes";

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

export {
  defaultTempoBeatUnitRational,
  tempoBeatUnitToRational,
} from "./tempoBeatUnit";

export { buildPlaybackTempoMap } from "./buildPlaybackTempoMap";

export { validateTempoMap } from "./validateTempoMap";

export {
  globalPositionFromOffset,
  offsetFromGlobalPosition,
  resolveMeasureStartOffset,
  resolveTempoAtPosition,
  scoreDurationToSeconds,
  scorePositionToSeconds,
  secondsToScorePosition,
  secondsPerWholeAtTempo,
  clampPositionToPlaybackRange,
} from "./timeConversion";

export {
  createFakeMonotonicClock,
  createMonotonicPlaybackClock,
  FakeMonotonicPlaybackClock,
  type MonotonicPlaybackClock,
} from "./clock";

export {
  applyTransportAction,
  createTransportSession,
  resolvePlayheadSnapshot,
  tickTransportPosition,
  type PlaybackPlayheadSnapshot,
  type TransportAction,
  type TransportSession,
  type TransportStableStatus,
} from "./transportStateMachine";
