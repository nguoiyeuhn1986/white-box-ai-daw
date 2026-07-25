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

export {
  REHEARSAL_PROTOCOL_EXTENSION_NAME,
  REHEARSAL_PROTOCOL_VERSION,
  DEFAULT_REHEARSAL_PROTOCOL_MAX_FRAME_BYTES,
  REHEARSAL_PROTOCOL_FRAME_TYPES,
  createCollaborationRehearsalWrapperFrame,
  negotiateRehearsalProtocolExtension,
  parseCollaborationRehearsalWrapperFrame,
  parseRehearsalProtocolInnerFrame,
  rehearsalExtensionAdvertised,
  rehearsalProtocolFrameContainsCredentials,
  rehearsalProtocolFrameIsConfirmedBroadcast,
  rehearsalProtocolFrameIsClientRequest,
  serializeCollaborationRehearsalWrapperFrame,
  validateCollaborationRehearsalWrapperFrame,
  type CollaborationProtocolExtension,
  type CollaborationRehearsalWrapperFrame,
  type RehearsalProtocolFrameType,
  type RehearsalProtocolInnerFrame,
  type RehearsalClockPingFrame,
  type RehearsalClockPongFrame,
  type RehearsalJoinFrame,
  type RehearsalLeaveFrame,
  type RehearsalReadinessFrame,
  type RehearsalControlRequestFrame,
  type RehearsalControlConfirmedFrame,
  type RehearsalEpochAnchorFrame,
  type RehearsalTransportStateFrame,
  type RehearsalSynchronizationErrorFrame,
  type ParseRehearsalProtocolResult,
} from "./protocol";

export {
  DEFAULT_REHEARSAL_DRIFT_POLICY,
  planRehearsalDriftCorrection,
  rehearsalDriftAnchorKey,
  validateRehearsalDriftPolicy,
  type RehearsalDriftCorrectionKind,
  type RehearsalDriftCorrectionPlan,
  type RehearsalDriftMeasurement,
  type RehearsalDriftPolicy,
} from "./driftCorrection";

export {
  createRehearsalClientController,
  estimateRehearsalMappedPositionMs,
  rehearsalClientControllerSnapshotIsSerializable,
  rehearsalClientControllerUsesInjectableClockOnly,
  type RehearsalClientController,
  type RehearsalClientControllerSnapshot,
} from "./clientController";

export {
  REHEARSAL_SURFACE_FORBIDDEN_FIELDS,
  bucketRehearsalConfidence,
  bucketRehearsalDrift,
  bucketRehearsalJitter,
  bucketRehearsalRtt,
  createRehearsalSurfaceController,
  projectRehearsalSurfaceSnapshot,
  rehearsalSurfaceSnapshotIsBounded,
  rehearsalSurfaceSnapshotIsSerializable,
  rehearsalSurfaceSnapshotIsUiSafe,
  rehearsalSurfaceUsesNoAudioRuntime,
  resolveRehearsalLocalConnectionState,
  resolveRehearsalLocalSyncState,
  resolveRehearsalReconnectStatus,
  resolveRehearsalResyncStatus,
  resolveRehearsalStaleSourceWarning,
  resolveRehearsalTechnicalReadiness,
  type RehearsalCorrectionSurfaceState,
  type RehearsalLocalConnectionState,
  type RehearsalLocalSyncState,
  type RehearsalReconnectStatus,
  type RehearsalResyncStatus,
  type RehearsalSurfaceBucket,
  type RehearsalSurfaceController,
  type RehearsalSurfaceLiveFingerprints,
  type RehearsalSurfaceProjectionInput,
  type RehearsalSurfaceSnapshot,
  type RehearsalTechnicalReadiness,
  type RehearsalUserReadiness,
} from "./surface";
