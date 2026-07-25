/**
 * Phase 11.1 — Collaborative rehearsal barrel.
 */

export {
  asRehearsalSessionId,
  asRehearsalEpochId,
  asRehearsalCommandId,
  asRehearsalParticipantId,
} from "./identity";

export {
  REHEARSAL_MODEL_VERSION,
  DEFAULT_REHEARSAL_SESSION_POLICY,
  DEFAULT_REHEARSAL_RECONNECT_POLICY,
  type RehearsalSessionId,
  type RehearsalEpochId,
  type RehearsalCommandId,
  type RehearsalParticipantId,
  type RehearsalTransportState,
  type RehearsalLoopRange,
  type RehearsalReconnectPolicy,
  type RehearsalParticipantReadiness,
  type RehearsalSessionState,
  type RehearsalSessionPolicy,
} from "./types";

export {
  REHEARSAL_RUNTIME_PERSISTENCE_FORBIDDEN_FIELDS,
  createRehearsalSession,
  validateRehearsalSession,
  validateRehearsalMusicalAnchor,
  validateRehearsalLoopRange,
  validateRehearsalReconnectPolicy,
  normalizeRehearsalParticipantReadiness,
  type CreateRehearsalSessionInput,
} from "./session";

export {
  createFakeRehearsalMonotonicClock,
  FakeRehearsalMonotonicClock,
  createRehearsalClockSyncSample,
  mapClientMonotonicToEstimatedServerMs,
  validateRehearsalClockSyncSample,
  type RehearsalMonotonicClock,
  type RehearsalClockSyncSample,
  type RehearsalClockSyncMetrics,
  type RehearsalClockSyncValidationCode,
  type RehearsalClockSyncValidationResult,
} from "./clockSync";

export {
  DEFAULT_REHEARSAL_CLOCK_SYNC_POLICY,
  createRehearsalLatencyEstimator,
  rehearsalClockSyncSnapshotIsSerializable,
  type RehearsalClockSyncPolicy,
  type RehearsalClockSyncSnapshot,
  type RehearsalClockSyncIngestResult,
  type RehearsalLatencyEstimator,
} from "./latencyEstimator";
