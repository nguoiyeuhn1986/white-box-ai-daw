/**
 * Phase 3D.1 / 3D.6 / 3D.7 — Full Score editing targets, multi-scope planner,
 * execute, and post-edit coordination.
 *
 * Surface allowlist lives in commandBus/policy.ts (expanded in 3D.7).
 */

export type {
  FullScoreMutationEntity,
  FullScoreMutationTarget,
  FullScoreMutationScope,
  FullScoreMutationPlan,
  FullScoreMutationDocumentView,
  FullScoreMutationScopePolicy,
  DeriveFullScoreMutationTargetOptions,
} from "./types";

export {
  FULL_SCORE_MUTATION_DIAGNOSTIC_CODES,
  FULL_SCORE_MUTATION_DIAGNOSTIC_COMMAND_ID,
  fullScoreMutationDiagnostic,
  type FullScoreMutationDiagnosticCode,
} from "./diagnostics";

export {
  MULTI_EDIT_DIAGNOSTIC_CODES,
  FULL_SCORE_MULTI_EDIT_DIAGNOSTIC_COMMAND_ID,
  multiEditDiagnostic,
  type MultiEditDiagnosticCode,
} from "./multiEditDiagnostics";

export {
  deriveFullScoreMutationTarget,
  normalizeFullScoreMutationTarget,
  analyzeFullScoreMutationScope,
  reconcileMutationTargetWithDocument,
  validateMutationSelectionRevision,
  validateFullScoreMutationScopePolicy,
} from "./mutationTarget";

export {
  planFullScoreMultiScopeEdit,
  groupFullScoreMutationTargetByInstrument,
  listSupportedFullScoreMultiEditCommandTypes,
  withMultiEditTransactionRollback,
  type FullScoreEditTransactionPlan,
  type FullScoreMultiEditGroupedTarget,
  type FullScoreMultiScopeOperation,
  type FullScoreMultiScopeDeleteOperation,
  type FullScoreMultiScopeRepitchOperation,
  type FullScoreMultiScopeDurationOperation,
  type FullScoreMultiScopeTimeMoveOperation,
  type FullScoreMultiScopeReassignStaffOperation,
  type FullScoreMultiScopeReassignVoiceOperation,
  type PlanFullScoreMultiScopeEditInput,
} from "./multiScopeEditPlan";

export {
  deriveFullScoreMultiEditInvalidation,
  type DeriveFullScoreMultiEditInvalidationResult,
} from "./multiEditInvalidation";

export {
  executeFullScoreMultiScopeEdit,
  type ExecuteFullScoreMultiScopeEditInput,
  type ExecuteFullScoreMultiScopeEditResult,
} from "./executeMultiScopeEdit";

export {
  coordinateFullScorePostEdit,
  type CoordinateFullScorePostEditInput,
  type CoordinateFullScorePostEditResult,
  type FullScorePostEditEntityPatch,
  type FullScoreMultiScopeEditOperationType,
} from "./postEditCoordination";
