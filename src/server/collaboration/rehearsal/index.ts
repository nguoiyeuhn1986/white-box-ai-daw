/**
 * Phase 11.2 — Server rehearsal collaboration barrel.
 */

export {
  createFakeCollaborationMonotonicClock,
  FakeCollaborationMonotonicClock,
  createRehearsalTransportEpoch,
  nextRehearsalSchedulingGeneration,
  nextRehearsalTransportGeneration,
  rehearsalEpochPinsEqual,
  validateRehearsalEpochPins,
  type CollaborationMonotonicClock,
  type RehearsalEpochPins,
  type RehearsalPositionDomain,
  type RehearsalTransportEpoch,
} from "./transportEpoch";

export {
  createAuthoritativeRehearsalClock,
  resolveRehearsalMusicalPosition,
  rehearsalClockUsesMonotonicSchedulingOnly,
  type AuthoritativeRehearsalClock,
  type RehearsalClockCommand,
  type RehearsalClockErrorCode,
  type RehearsalClockResult,
  type RehearsalMusicalTimingContext,
  type RehearsalResolvedPosition,
} from "./authoritativeClock";

export {
  DEFAULT_REHEARSAL_CONDUCTOR_LEASE_TTL_MS,
  DEFAULT_REHEARSAL_CONDUCTOR_LEASE_POLICY,
  createInMemoryRehearsalConductorLeaseStore,
  type RehearsalConductorLease,
  type RehearsalConductorLeasePolicy,
  type RehearsalConductorLeaseStore,
} from "./conductorLease";

export {
  DEFAULT_REHEARSAL_SESSION_TTL_MS,
  createInMemoryRehearsalSessionStore,
  type RehearsalCommandReceipt,
  type RehearsalLiveSessionRecord,
  type RehearsalSessionStore,
} from "./sessionStore";

export {
  asRehearsalTransportCommandId,
  createRehearsalSessionService,
  rehearsalTransportAuditIsContentFree,
  type RehearsalSessionService,
  type RehearsalTransportAuditEvent,
  type RehearsalTransportControlCommand,
  type RehearsalTransportControlKind,
  type RehearsalTransportControlResult,
} from "./sessionService";

export {
  createRehearsalGatewayExtension,
  rehearsalGatewayFrameIsFanoutEligible,
  type RehearsalGatewayConnectionState,
  type RehearsalGatewayExtension,
  type RehearsalGatewayReceiveResult,
} from "./gatewayExtension";

export {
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
} from "./security";

export {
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
} from "./recovery";

export {
  createRehearsalObservability,
  projectRehearsalOperationsCounters,
  rehearsalObservabilitySnapshotIsContentFree,
  type RehearsalMetricBucket,
  type RehearsalMetricName,
  type RehearsalObservability,
  type RehearsalObservabilitySnapshot,
} from "./observability";
