/**
 * Phase 8 — Collaboration, Sync, Presence, and Review.
 */

export {
  stableJsonStringify,
  utf8ByteLength,
  toCanonicalJsonValue,
  cloneCanonicalJson,
  deepFreezeCanonical,
  collaborationFingerprint,
  type CanonicalJsonPrimitive,
  type CanonicalJsonValue,
} from "./canonicalJson";

export {
  asCollaborationActorId,
  asCollaborationSessionId,
  asCollaborationProjectId,
  asCollaborationOperationId,
  asCollaborationCommentThreadId,
  asCollaborationCommentId,
  asCollaborationCheckpointId,
  collaborationOperationId,
} from "./identity";

export {
  COLLABORATION_PROTOCOL_VERSION,
  DEFAULT_COLLABORATION_SESSION_POLICY,
  type CollaborationActorId,
  type CollaborationSessionId,
  type CollaborationProjectId,
  type CollaborationOperationId,
  type CollaborationCommentThreadId,
  type CollaborationCommentId,
  type CollaborationCheckpointId,
  type CollaborationRole,
  type CollaborationCapability,
  type CollaborationOperationKind,
  type CollaborationScopeKind,
  type CollaborationMutationClass,
  type CollaborationScope,
  type CollaborationVectorClock,
  type CollaborationOperation,
  type ConfirmedCollaborationOperation,
  type CollaborationDiagnosticSeverity,
  type CollaborationDiagnostic,
  type CollaborationParticipant,
  type CollaborationConnectionStatus,
  type CollaborationPresenceSelection,
  type CollaborationPresence,
  type CollaborationAnchor,
  type CollaborationCommentMessage,
  type CollaborationCommentThread,
  type CollaborationSessionPolicy,
} from "./types";

export {
  createCollaborationClock,
  tickCollaborationClock,
  observeCollaborationClock,
  normalizeVectorClock,
  compareVectorClocks,
  vectorClockDominates,
  type CollaborationClock,
  type VectorClockRelation,
} from "./clock";

export {
  capabilitiesForRole,
  roleHasCapability,
  requiredCapabilityForOperation,
  authorizeCollaborationOperation,
  canAssignCollaborationRole,
} from "./permissions";

export {
  buildCollaborationBootstrapSnapshot,
  validateCollaborationBootstrapSnapshot,
  collaborationSnapshotUnchanged,
  type CollaborationBootstrapSnapshot,
} from "./snapshot";

export {
  createCollaborationOperation,
  normalizeCollaborationScope,
  collaborationOperationFingerprintInput,
  validateCollaborationOperation,
  type CreateCollaborationOperationInput,
} from "./operation";

export {
  serializeCollaborationFrame,
  parseCollaborationFrame,
  type CollaborationHelloFrame,
  type CollaborationWelcomeFrame,
  type CollaborationProtocolExtension,
  type CollaborationOperationFrame,
  type CollaborationAckFrame,
  type CollaborationPresenceFrame,
  type CollaborationSnapshotFrame,
  type CollaborationErrorFrame,
  type CollaborationFrame,
  type ParseCollaborationFrameResult,
} from "./protocol";

export {
  collaborationScopesOverlap,
  compareOperationPriority,
  resolveCollaborationConflict,
  type CollaborationConflictResolution,
} from "./conflictResolution";

export {
  asSemanticMergeRequestId,
  asSemanticMergePlanId,
  asSemanticMergeConflictId,
  asSemanticMergeResolutionId,
  SEMANTIC_MERGE_MODEL_VERSION,
  DEFAULT_SEMANTIC_MERGE_POLICY,
  SEMANTIC_MERGE_RELATION_KINDS,
  SEMANTIC_MERGE_DISPOSITIONS,
  normalizeSemanticMergeConflictNode,
  normalizeSemanticMergeDependencyEdge,
  normalizeSemanticMergeConflictGraph,
  detectSemanticMergeGraphCycle,
  validateSemanticMergeConflictGraph,
  normalizeSemanticMergeProvenance,
  normalizeSemanticMergeDependencyEdges,
  normalizeSemanticMergeScopeKinds,
  normalizeSemanticMergeResolution,
  normalizeSemanticMergeRequest,
  semanticMergeRequestFingerprintInput,
  semanticMergePlanFingerprintInput,
  semanticMergeRequestFingerprint,
  semanticMergePlanFingerprint,
  createSemanticMergeRequest,
  validateSemanticMergeRequest,
  createSemanticMergePlan,
  validateSemanticMergePlan,
  type SemanticMergeRequestId,
  type SemanticMergePlanId,
  type SemanticMergeConflictId,
  type SemanticMergeResolutionId,
  type SemanticMergeRelationKind,
  type SemanticMergeDisposition,
  type SemanticMergeOperationProvenance,
  type SemanticMergeDependencyEdge,
  type SemanticMergeConflictNode,
  type SemanticMergeConflictGraph,
  type SemanticMergeRequest,
  type SemanticMergeResolution,
  type SemanticMergePlan,
  type SemanticMergePolicy,
  type CreateSemanticMergeRequestInput,
  type CreateSemanticMergePlanInput,
} from "./semanticMerge";

export {
  createCollaborationOperationLog,
  ingestConfirmedCollaborationOperation,
  findConfirmedCollaborationOperation,
  type CollaborationOperationLog,
  type IngestConfirmedOperationResult,
} from "./operationLog";

export {
  rebaseCollaborationTransaction,
  applyCollaborationEditOperation,
  type ApplyCollaborationOperationResult,
} from "./commandBridge";

export {
  createCollaborationPresenceState,
  normalizeCollaborationPresence,
  upsertCollaborationPresence,
  pruneExpiredCollaborationPresence,
  removeCollaborationPresence,
  type CollaborationPresenceState,
  type PresenceMutationResult,
} from "./presence";

export {
  createCollaborationCommentState,
  createCollaborationCommentThread,
  replyToCollaborationCommentThread,
  setCollaborationCommentThreadResolved,
  editCollaborationComment,
  type CollaborationCommentState,
  type CollaborationCommentMutationResult,
} from "./comments";

export {
  createCollaborationOfflineQueue,
  enqueueOfflineCollaborationOperation,
  markOfflineCollaborationAttempt,
  acknowledgeOfflineCollaborationOperation,
  quarantineOfflineCollaborationOperation,
  quarantineExternalCollaborationOperation,
  listDueOfflineCollaborationOperations,
  type PendingCollaborationOperation,
  type CollaborationOfflineQueue,
  type OfflineQueueMutationResult,
} from "./offlineQueue";

export {
  buildCollaborationCheckpoint,
  validateCollaborationCheckpoint,
  checkpointCoversOperationLog,
  type CollaborationCheckpoint,
} from "./checkpoint";

export {
  createPersistedCollaborationProjectState,
  serializePersistedCollaborationProjectState,
  parsePersistedCollaborationProjectState,
  type PersistedCollaborationProjectState,
  type ParsePersistedCollaborationStateResult,
} from "./persistence";

export {
  createInMemoryCollaborationTransport,
  type CollaborationTransportConnectRequest,
  type CollaborationTransportEvent,
  type CollaborationTransportAdapter,
  type InMemoryCollaborationTransportHarness,
} from "./transport";

export {
  createCollaborationSession,
  localCollaborationParticipant,
  setCollaborationConnectionStatus,
  replaceCollaborationParticipants,
  queueLocalCollaborationEdit,
  receiveConfirmedCollaborationOperation,
  completeRemoteCollaborationApplication,
  type CollaborationSessionState,
  type QueueLocalCollaborationEditResult,
  type ReceiveConfirmedCollaborationOperationResult,
} from "./session";

export {
  projectCollaborationSurfaceSnapshot,
  createCollaborationSurfaceController,
  type CollaborationSurfaceSnapshot,
  type CollaborationSurfaceController,
} from "./surface";

export {
  collaborationReconnectDelay,
  createWebSocketCollaborationTransport,
  type CollaborationWebSocketLike,
  type CollaborationWebSocketFactory,
  type CollaborationReconnectScheduler,
  type WebSocketCollaborationTransportOptions,
} from "./webSocketTransport";

export {
  collaborationOutboxKey,
  createDurableCollaborationOutboxRecord,
  createInMemoryCollaborationDurableOutbox,
  createIndexedDbCollaborationDurableOutbox,
  type DurableCollaborationOutboxRecord,
  type CollaborationDurableOutboxStore,
} from "./durableOutbox";

export {
  buildProductionCollaborationSurface,
  type CollaborationProjectSummary,
  type CollaborationMemberSurfaceItem,
  type CollaborationConflictSurfaceItem,
  type ProductionCollaborationSurface,
} from "./productionSurface";

export {
  asRehearsalSessionId,
  asRehearsalEpochId,
  asRehearsalCommandId,
  asRehearsalParticipantId,
  REHEARSAL_MODEL_VERSION,
  DEFAULT_REHEARSAL_SESSION_POLICY,
  DEFAULT_REHEARSAL_RECONNECT_POLICY,
  REHEARSAL_RUNTIME_PERSISTENCE_FORBIDDEN_FIELDS,
  createRehearsalSession,
  validateRehearsalSession,
  validateRehearsalMusicalAnchor,
  validateRehearsalLoopRange,
  validateRehearsalReconnectPolicy,
  normalizeRehearsalParticipantReadiness,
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
  type CreateRehearsalSessionInput,
  createFakeRehearsalMonotonicClock,
  FakeRehearsalMonotonicClock,
  createRehearsalClockSyncSample,
  mapClientMonotonicToEstimatedServerMs,
  validateRehearsalClockSyncSample,
  DEFAULT_REHEARSAL_CLOCK_SYNC_POLICY,
  createRehearsalLatencyEstimator,
  rehearsalClockSyncSnapshotIsSerializable,
  type RehearsalMonotonicClock,
  type RehearsalClockSyncSample,
  type RehearsalClockSyncMetrics,
  type RehearsalClockSyncValidationCode,
  type RehearsalClockSyncValidationResult,
  type RehearsalClockSyncPolicy,
  type RehearsalClockSyncSnapshot,
  type RehearsalClockSyncIngestResult,
  type RehearsalLatencyEstimator,
  REHEARSAL_PROTOCOL_EXTENSION_NAME,
  REHEARSAL_PROTOCOL_VERSION,
  DEFAULT_REHEARSAL_PROTOCOL_MAX_FRAME_BYTES,
  createCollaborationRehearsalWrapperFrame,
  negotiateRehearsalProtocolExtension,
  parseCollaborationRehearsalWrapperFrame,
  parseRehearsalProtocolInnerFrame,
  rehearsalExtensionAdvertised,
  rehearsalProtocolFrameContainsCredentials,
  rehearsalProtocolFrameIsConfirmedBroadcast,
  validateCollaborationRehearsalWrapperFrame,
  type CollaborationRehearsalWrapperFrame,
  type RehearsalProtocolInnerFrame,
  DEFAULT_REHEARSAL_DRIFT_POLICY,
  planRehearsalDriftCorrection,
  rehearsalDriftAnchorKey,
  validateRehearsalDriftPolicy,
  createRehearsalClientController,
  estimateRehearsalMappedPositionMs,
  rehearsalClientControllerSnapshotIsSerializable,
  rehearsalClientControllerUsesInjectableClockOnly,
  type RehearsalDriftCorrectionKind,
  type RehearsalDriftCorrectionPlan,
  type RehearsalDriftMeasurement,
  type RehearsalDriftPolicy,
  type RehearsalClientController,
  type RehearsalClientControllerSnapshot,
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
} from "./rehearsal";
