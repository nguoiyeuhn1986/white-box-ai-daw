/**
 * Phase 9 — Cloud collaboration, identity, and durable sync server core.
 *
 * Server-only exports stay outside the browser collaboration barrel so Node
 * crypto, durable repositories, and authenticated principals cannot leak into
 * client bundles by accident.
 */

export {
  DEFAULT_COLLABORATION_SERVER_POLICY,
  type CollaborationAccountId,
  type CollaborationInviteId,
  type CollaborationAuditEventId,
  type CollaborationAuthSessionId,
  type AuthenticatedCollaborationPrincipal,
  type CollaborationProjectStatus,
  type DurableCollaborationProject,
  type DurableCollaborationMember,
  type CollaborationInviteStatus,
  type DurableCollaborationInvite,
  type DurableOperationDisposition,
  type DurableCollaborationOperation,
  type DurableCollaborationCheckpoint,
  type CollaborationAuditAction,
  type DurableCollaborationAuditEvent,
  type CollaborationServerConnection,
  type CollaborationServerPolicy,
  type CollaborationServerErrorCode,
  type CollaborationServerError,
  type CollaborationServerResult,
} from "./types";

export {
  asCollaborationAccountId,
  asCollaborationInviteId,
  asCollaborationAuditEventId,
  asCollaborationAuthSessionId,
} from "./identity";

export {
  validateAuthenticatedCollaborationPrincipal,
  createInMemoryCollaborationAuthenticationProvider,
  type CollaborationCredential,
  type CollaborationAuthenticationProvider,
  type InMemoryAuthenticationRecord,
} from "./auth";

export * from "./deviceTrust";

export {
  authorizeCollaborationProjectAccess,
  authorizeProjectOwner,
  type AuthorizedCollaborationProjectAccess,
} from "./access";

export {
  createDurableCollaborationProject,
  renameDurableCollaborationProject,
  archiveDurableCollaborationProject,
  restoreDurableCollaborationProject,
  changeDurableCollaborationMemberRole,
  removeDurableCollaborationMember,
  listAuthorizedCollaborationProjects,
  readAuthorizedCollaborationProject,
} from "./projects";

export {
  NODE_COLLABORATION_INVITE_SECRETS,
  createDurableCollaborationInvite,
  acceptDurableCollaborationInvite,
  revokeDurableCollaborationInvite,
  type CollaborationInviteSecretAdapter,
  type CreateDurableCollaborationInviteResult,
} from "./invitations";

export {
  createInMemoryCollaborationDurableRepository,
  durableOperationFrom,
  durableCheckpointFrom,
  auditEventExists,
  type CollaborationDurableRepository,
  type CommitDurableOperationInput,
  type CommitDurableCheckpointInput,
  type CommitDurableOperationResult,
  type InMemoryCollaborationRepositoryHarness,
} from "./repository";

export {
  COLLABORATION_POSTGRES_SCHEMA_VERSION,
  COLLABORATION_POSTGRES_BASE_SCHEMA_VERSION,
  COLLABORATION_POSTGRES_UP_MIGRATION,
  COLLABORATION_POSTGRES_INTEGRITY_UP_MIGRATION,
  COLLABORATION_POSTGRES_INTEGRITY_DOWN_MIGRATION,
  COLLABORATION_POSTGRES_MAINTENANCE_UP_MIGRATION,
  COLLABORATION_POSTGRES_MAINTENANCE_DOWN_MIGRATION,
  COLLABORATION_POSTGRES_MERGE_UP_MIGRATION,
  COLLABORATION_POSTGRES_MERGE_DOWN_MIGRATION,
  COLLABORATION_POSTGRES_DOWN_MIGRATION,
  validateCollaborationPostgresMigration,
  validateCollaborationPostgresIntegrityMigration,
  validateCollaborationPostgresMaintenanceMigration,
  validateCollaborationPostgresMergeMigration,
} from "./postgresSchema";

export {
  createHeadlessCommandBusCollaborationProjection,
  type AuthoritativeProjectionHead,
  type AuthoritativeProjectionCandidate,
  type AuthoritativeCollaborationProjection,
  type HeadlessProjectionProject,
} from "./projection";

export {
  createAuthoritativeCollaborationSequencer,
  type SequenceCollaborationOperationResult,
  type AuthoritativeCollaborationSequencer,
} from "./sequencer";

export {
  createDurableCollaborationCheckpoint,
  buildCollaborationRecoveryPlan,
  type CollaborationRecoveryPlan,
} from "./checkpoints";

export {
  createCollaborationRealtimeGateway,
  type CollaborationGatewayPeer,
  type OpenCollaborationGatewayConnectionResult,
  type CollaborationRealtimeGateway,
} from "./gateway";

export {
  COLLABORATION_FANOUT_REDIS_CHANNEL,
  DEFAULT_FANOUT_EVENT_ID_CACHE_SIZE,
  assertFanoutSerializedFrame,
  createBoundedFanoutEventIdCache,
  createCollaborationFanoutDeliveryCoordinator,
  createCollaborationFanoutEventId,
  createInMemoryCollaborationFanoutBus,
  createInMemoryCollaborationFanoutRegistry,
  parseCollaborationFanoutEvent,
  serializeCollaborationFanoutEvent,
  type CollaborationFanoutBus,
  type CollaborationFanoutEvent,
  type CollaborationFanoutEventKind,
  type CollaborationFanoutHandler,
  type CollaborationFanoutHealth,
  type CollaborationFanoutPublishInput,
  type CollaborationFanoutDeliveryCoordinator,
  type InMemoryCollaborationFanoutRegistry,
} from "./fanout";

export {
  createRedisCollaborationFanoutBus,
  createRedisFanoutClients,
  collaborationFanoutRedisChannelForProject,
  type RedisFanoutPublisherClient,
  type RedisFanoutSubscriberClient,
} from "./redisFanout";

export {
  createCollaborationRuntimeLifecycle,
  type CollaborationRuntimeLifecycle,
} from "./runtimeLifecycle";

export {
  DEFAULT_COLLABORATION_HELLO_TIMEOUT_MS,
  DEFAULT_NODE_WEBSOCKET_MAX_PEER_BUFFERED_BYTES,
  NODE_WEBSOCKET_CLOSE_CAPACITY,
  NODE_WEBSOCKET_CLOSE_POLICY,
  NODE_WEBSOCKET_CLOSE_PROTOCOL,
  NODE_WEBSOCKET_OPEN,
  adaptWsWebSocket,
  createCollaborationNodeWebSocketRuntime,
  createCollaborationNodeWebSocketServerFromWs,
  createCollaborationRuntimeTimer,
  extractCollaborationCredentialFromRequest,
  type CollaborationNodeWebSocket,
  type CollaborationNodeWebSocketMessage,
  type CollaborationNodeWebSocketRequest,
  type CollaborationNodeWebSocketServer,
  type CollaborationRuntimeTimer,
} from "./nodeWebSocketRuntime";

export {
  COLLABORATION_BACKUP_FORMAT_VERSION,
  COLLABORATION_BACKUP_FINGERPRINT_NAMESPACE,
  COLLABORATION_BACKUP_REDACTED_INVITE_TOKEN,
  assertCollaborationRecoveryDrillReportSanitized,
  buildCollaborationBackupManifest,
  collectCollaborationBackupSnapshot,
  createCollaborationBackupBundle,
  createCollaborationRecoveryDrillReport,
  digestCollaborationBackupPayload,
  sanitizeCollaborationBackupSnapshot,
  scanCollaborationBackupForbiddenContent,
  validateCollaborationBackupBundle,
  validateCollaborationRestoreCollisionPolicy,
  verifyCompactedBackupOperationCoverage,
  type CollaborationBackupBundle,
  type CollaborationBackupManifest,
  type CollaborationBackupProjectManifest,
  type CollaborationBackupSnapshot,
  type CollaborationRecoveryDrillProjectReport,
  type CollaborationRecoveryDrillReport,
  type CollaborationRestoreCollisionPolicy,
} from "./backupRestore";

export {
  DEFAULT_COLLABORATION_MAINTENANCE_LEASE_TTL_MS,
  createInMemoryCollaborationMaintenanceLeaseStore,
  runCollaborationProjectCompactionMaintenance,
  type CollaborationMaintenanceLease,
  type CollaborationMaintenanceLeasePurpose,
  type CollaborationMaintenanceLeaseStore,
} from "./maintenance";

export {
  createCollaborationFixedWindowRateLimiter,
  validateCollaborationRequestOrigin,
  redactCollaborationOperationalMetadata,
  sanitizeCollaborationCloseReason,
  type CollaborationRateLimitDecision,
  type CollaborationRateLimiter,
} from "./security";

export {
  createCollaborationObservability,
  boundCollaborationOperationalEvents,
  DEFAULT_COLLABORATION_MAX_RECENT_EVENTS,
  type CollaborationMetricName,
  type CollaborationOperationalEvent,
  type CollaborationObservabilitySnapshot,
  type CollaborationObservability,
} from "./observability";

export {
  COLLABORATION_DEPLOYMENT_ENV_KEYS,
  COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES,
  runDeploymentPreflight,
  parseDeploymentConfig,
  type CollaborationDeploymentEnvironment,
  type DeploymentDiagnosticSeverity,
  type DeploymentDiagnostic,
  type CollaborationTimeoutPolicy,
  type CollaborationCapacityPolicy,
  type CollaborationDeploymentConfig,
  type DeploymentPreflightResult,
} from "./deploymentConfig";

export {
  buildDeploymentHealthChecks,
  createCollaborationHealthController,
  deriveHealthStateFromChecks,
  extractCollaborationDegradedDependencies,
  projectCollaborationHealthForOperations,
  sanitizeCollaborationHealthCheckMessage,
  type CollaborationHealthState,
  type CollaborationHealthCheckStatus,
  type CollaborationHealthCheck,
  type CollaborationHealthSnapshot,
  type CollaborationHealthController,
  type CollaborationOperationsHealthView,
} from "./health";

export {
  DEFAULT_COLLABORATION_OPERATIONS_SURFACE_MAX_EVENTS,
  createCollaborationProductionOperationsCollector,
  projectCollaborationProductionOperationsSurface,
  projectCollaborationRejectionCounts,
  projectCollaborationSchemaCompatibility,
  scanCollaborationProductionOperationsSurface,
  type CollaborationProductionConnectionCounts,
  type CollaborationProductionDegradedDependency,
  type CollaborationProductionOperationsRuntimeStats,
  type CollaborationProductionOperationsSurface,
  type CollaborationProductionRejectionCounts,
  type CollaborationProductionSchemaCompatibility,
} from "./productionOperationsSurface";

export {
  DEFAULT_COLLABORATION_MAX_BOUNDED_CACHE_SIZE,
  DEFAULT_COLLABORATION_MAX_CLOCK_SKEW_MS,
  DEFAULT_COLLABORATION_MAX_MESSAGE_QUEUE_SIZE,
  DEFAULT_COLLABORATION_MAX_PENDING_HANDSHAKES,
  DEFAULT_COLLABORATION_MAX_REPLAY_CACHE_SIZE,
  DEFAULT_COLLABORATION_HANDSHAKE_RATE_LIMITS,
  createBoundedCollaborationCache,
  createBoundedCollaborationHandshakeRegistry,
  createBoundedCollaborationMessageQueue,
  createCollaborationHandshakeRateLimiter,
  createCollaborationProductionSecurityPolicy,
  createCollaborationReplayPolicy,
  enforceCollaborationStrictOriginAllowlist,
  evaluateCollaborationClockSkew,
  evaluateCollaborationProductionReadiness,
  normalizeCollaborationTrustedProxyHeaders,
  redactCollaborationProductionSecurityRecord,
  redactCollaborationProductionSecurityValue,
  rejectMalformedCollaborationFrame,
  scanCollaborationProductionSecurityProjection,
  type CollaborationClockSkewResult,
  type CollaborationHandshakeRateLimitResult,
  type CollaborationMalformedFrameResult,
  type CollaborationNormalizedTrustedHeaders,
  type CollaborationProductionReadiness,
  type CollaborationProductionReadinessCheck,
  type CollaborationProductionSecurityPolicy,
  type CollaborationReplayPolicyResult,
} from "./productionSecurity";

export {
  COLLABORATION_ROLLOUT_STAGES,
  advanceCollaborationRolloutStage,
  createCollaborationRolloutPlan,
  decideCollaborationRollback,
  evaluateCollaborationRolloutStageGates,
  projectCollaborationRolloutStatus,
  requiredCollaborationRolloutGates,
  type CollaborationRollbackDecision,
  type CollaborationRolloutGateId,
  type CollaborationRolloutGateResult,
  type CollaborationRolloutStage,
  type CollaborationRolloutStatus,
} from "./rollout";

export {
  OIDC_AUTHENTICATION_ERROR_CODES,
  createOidcCollaborationAuthenticationProvider,
  createSessionTicketCollaborationAuthenticationProvider,
  createTestOidcJwks,
  verifyOidcBearerToken,
  type OidcSubjectMapping,
  type OidcSubjectMapper,
  type OidcCollaborationAuthenticationConfig,
} from "./oidcAuthentication";

export {
  SESSION_TICKET_CLAIMS,
  createCollaborationSessionTicketKeyRing,
  generateSessionTicketKeyPair,
  principalFromSessionTicketClaims,
  type SessionTicketKeyState,
  type SessionTicketClaims,
  type SessionTicketKeyDescriptor,
  type SessionTicketKeyRing,
} from "./sessionTickets";

export {
  createInMemoryCollaborationSessionRevocationStore,
  type CollaborationRevocationKind,
  type CollaborationRevocationRecord,
  type CollaborationSessionRevocationStore,
} from "./sessionRevocation";

export {
  OPERATION_INTEGRITY_PURPOSE,
  OPERATION_INTEGRITY_GENESIS_DIGEST,
  OPERATION_INTEGRITY_SERVER_SIGNATURE_DISCLAIMER,
  buildOperationIntegritySignedPayload,
  digestOperationIntegrityPayload,
  generateOperationIntegrityKeyPair,
  exportOperationIntegrityPublicKeyJwk,
  importOperationIntegrityPublicKeyJwk,
  createOperationIntegrityService,
  createOperationIntegrityKeyRing,
  createTestOperationIntegrityService,
  getDefaultOperationIntegrityService,
  type OperationIntegrityKeyDescriptor,
  type OperationIntegrityKeyRing,
  type OperationIntegrityService,
} from "./operationIntegrity";

export {
  type DurableOperationIntegrityReceipt,
  type DurableOperationIntegritySignedPayload,
  type OperationIntegrityKeyState,
  type OperationIntegrityPublicKeyRecord,
  type OperationIntegrityVerificationResult,
  type OperationIntegrityViolationCode,
} from "./types";

export {
  withPostgresTransaction,
  isPostgresUniqueViolation,
  applyCollaborationPostgresMigrations,
  rollbackCollaborationPostgresMigrations,
  createPostgresCollaborationDurableRepository,
  createPostgresCollaborationMaintenanceLeaseStore,
  POSTGRES_OPERATION_INTEGRITY_RECEIPT_EXTENSION_POINT,
  PostgresRowMappingError,
  parsePostgresBigint,
  parseStoredCollaborationOperation,
  parseStoredCollaborationCheckpoint,
  mapProjectRow,
  mapMemberRow,
  mapInviteRow,
  mapOperationRow,
  mapCheckpointRow,
  mapAuditRow,
  type PostgresPool,
  type PostgresPoolClient,
  type PostgresQueryable,
  type PostgresQueryResult,
  type CollaborationPostgresMigrationResult,
} from "./postgres";

export {
  createFakeCollaborationMonotonicClock,
  FakeCollaborationMonotonicClock,
  createRehearsalTransportEpoch,
  nextRehearsalSchedulingGeneration,
  nextRehearsalTransportGeneration,
  rehearsalEpochPinsEqual,
  validateRehearsalEpochPins,
  createAuthoritativeRehearsalClock,
  resolveRehearsalMusicalPosition,
  rehearsalClockUsesMonotonicSchedulingOnly,
  type CollaborationMonotonicClock,
  type RehearsalEpochPins,
  type RehearsalPositionDomain,
  type RehearsalTransportEpoch,
  type AuthoritativeRehearsalClock,
  type RehearsalClockCommand,
  type RehearsalClockErrorCode,
  type RehearsalClockResult,
  type RehearsalMusicalTimingContext,
  type RehearsalResolvedPosition,
  DEFAULT_REHEARSAL_CONDUCTOR_LEASE_TTL_MS,
  DEFAULT_REHEARSAL_CONDUCTOR_LEASE_POLICY,
  createInMemoryRehearsalConductorLeaseStore,
  DEFAULT_REHEARSAL_SESSION_TTL_MS,
  createInMemoryRehearsalSessionStore,
  asRehearsalTransportCommandId,
  createRehearsalSessionService,
  rehearsalTransportAuditIsContentFree,
  type RehearsalConductorLease,
  type RehearsalConductorLeasePolicy,
  type RehearsalConductorLeaseStore,
  type RehearsalCommandReceipt,
  type RehearsalLiveSessionRecord,
  type RehearsalSessionStore,
  type RehearsalSessionService,
  type RehearsalTransportAuditEvent,
  type RehearsalTransportControlCommand,
  type RehearsalTransportControlKind,
  type RehearsalTransportControlResult,
  createRehearsalGatewayExtension,
  rehearsalGatewayFrameIsFanoutEligible,
  type RehearsalGatewayConnectionState,
  type RehearsalGatewayExtension,
  type RehearsalGatewayReceiveResult,
  DEFAULT_REHEARSAL_SECURITY_POLICY,
  createRehearsalSecurityCoordinator,
  redactRehearsalSessionPayloadForLogs,
  rehearsalSecurityDiagnosticIsContentFree,
  type RehearsalFrameSecurityCategory,
  type RehearsalSecurityCoordinator,
  type RehearsalSecurityDecision,
  type RehearsalSecurityDiagnostic,
  type RehearsalSecurityDiagnosticCode,
  type RehearsalSecurityPolicy,
  cleanupExpiredRehearsalSessions,
  createInMemoryRehearsalEphemeralStore,
  evaluateRehearsalSynchronizationReadiness,
  persistRehearsalEpochSnapshot,
  planRehearsalGatewayReconnect,
  recoverRehearsalSessionEpoch,
  type RehearsalEphemeralEpochRecord,
  type RehearsalEphemeralStore,
  type RehearsalGatewayConnectionResumeState,
  type RehearsalGatewayReconnectPlan,
  type RehearsalRecoveryPlan,
  type RehearsalSynchronizationReadiness,
  createRehearsalObservability,
  projectRehearsalOperationsCounters,
  rehearsalObservabilitySnapshotIsContentFree,
  type RehearsalMetricBucket,
  type RehearsalMetricName,
  type RehearsalObservability,
  type RehearsalObservabilitySnapshot,
} from "./rehearsal";

export {
  asCollaborationMergeSessionId,
  createServerSemanticMergeService,
  createSemanticMergeGatewayExtension,
  evaluateSemanticMergeForSequencer,
  recentOperationsRequireManualReview,
  buildMergeReviewSurface,
  mergeReviewSurfaceIsReadOnly,
  mergeSessionOpenedAudit,
  mergeResolutionCommittedAudit,
  mergeSessionResolvedAudit,
  mergeSessionAbortedAudit,
  mergeAuditMetadataIsContentFree,
  DEFAULT_SEMANTIC_MERGE_SERVER_POLICY,
  type CollaborationMergeSessionId,
  type DurableCollaborationMergeSession,
  type DurableCollaborationMergeConflict,
  type DurableCollaborationMergeResolution,
  type CollaborationMergeRepository,
  type ServerSemanticMergeService,
  type SemanticMergeGatewayExtension,
  type SemanticMergeServerPolicy,
} from "./semanticMerge";

export {
  negotiateSemanticMergeProtocolExtension,
  validateMergeReviewSurfacePayload,
  SEMANTIC_MERGE_PROTOCOL_EXTENSION_NAME,
  SEMANTIC_MERGE_PROTOCOL_VERSION,
} from "@/lib/collaboration/semanticMerge/protocol";

export { createManualMergeResolution, MANUAL_MERGE_RESOLUTION_KINDS } from "@/lib/collaboration";
