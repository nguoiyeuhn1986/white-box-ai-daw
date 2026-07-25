/**
 * Phase 12.4 — Durable server semantic merge exports.
 */

export {
  asCollaborationMergeSessionId,
  type CollaborationMergeSessionId,
  type MergeSessionStatus,
  type MergeConflictClassification,
  type MergeConflictResolutionState,
  type DurableCollaborationMergeSession,
  type DurableCollaborationMergeConflict,
  type DurableCollaborationMergeResolution,
  type DurableOperationLineageMetadata,
  type CommitDurableMergeTransactionInput,
  type CommitDurableMergeTransactionResult,
  type OpenDurableMergeSessionInput,
  type CollaborationMergeRepository,
} from "./repository";

export {
  mergeSessionOpenedAudit,
  mergeResolutionCommittedAudit,
  mergeSessionResolvedAudit,
  mergeSessionAbortedAudit,
  mergeAuditMetadataIsContentFree,
} from "./audit";

export {
  buildMergeReviewSurface,
  mergeReviewSurfaceIsReadOnly,
  type MergeReviewSurfaceAccess,
} from "./reviewSurface";

export {
  createServerSemanticMergeService,
  DEFAULT_SEMANTIC_MERGE_SERVER_POLICY,
  type SemanticMergeServerPolicy,
  type SemanticMergeEvaluationResult,
  type SemanticMergeResolutionResult,
  type ServerSemanticMergeService,
} from "./service";

export {
  evaluateSemanticMergeForSequencer,
  recentOperationsRequireManualReview,
  type SemanticMergeSequencerContext,
  type SemanticMergeSequencerDecision,
} from "./sequencerIntegration";

export {
  createSemanticMergeGatewayExtension,
  type SemanticMergeGatewayConnectionState,
  type SemanticMergeGatewayExtension,
} from "./gatewayExtension";
