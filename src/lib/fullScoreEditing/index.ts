/**
 * Phase 3D.1 — Full Score editing target contracts (audit + pure projection).
 *
 * No mutation commands. No allowlist expansion. No React wiring.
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
  deriveFullScoreMutationTarget,
  normalizeFullScoreMutationTarget,
  analyzeFullScoreMutationScope,
  reconcileMutationTargetWithDocument,
  validateMutationSelectionRevision,
  validateFullScoreMutationScopePolicy,
} from "./mutationTarget";
