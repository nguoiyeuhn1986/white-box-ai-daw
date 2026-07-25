/**
 * Phase 12.1 — Canonical semantic merge model.
 */

export {
  asSemanticMergeRequestId,
  asSemanticMergePlanId,
  asSemanticMergeConflictId,
  asSemanticMergeResolutionId,
} from "./identity";

export {
  SEMANTIC_MERGE_MODEL_VERSION,
  DEFAULT_SEMANTIC_MERGE_POLICY,
  SEMANTIC_MERGE_RELATION_KINDS,
  SEMANTIC_MERGE_DISPOSITIONS,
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
} from "./types";

export {
  normalizeSemanticMergeConflictNode,
  normalizeSemanticMergeDependencyEdge,
  normalizeSemanticMergeConflictGraph,
  detectSemanticMergeGraphCycle,
  validateSemanticMergeConflictGraph,
} from "./conflictGraph";

export {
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
  type CreateSemanticMergeRequestInput,
  type CreateSemanticMergePlanInput,
} from "./normalization";

export {
  SEMANTIC_MERGE_RULE_IDS,
  compareSemanticFootprintsForMerge,
  evaluateSemanticMergeRule,
} from "./semanticRules";

export {
  rationalsEqual,
  semanticOperationFootprintId,
  createSemanticOperationFootprint,
  extractSemanticOperationFootprints,
  normalizeSemanticMergeBranchSnapshot,
  semanticFootprintsOverlap,
  semanticFootprintsDisjointEntities,
  semanticFootprintsDisjointMeasures,
  type SemanticEditDomain,
  type SemanticFootprintRational,
  type SemanticMergeOperationPayload,
  type SemanticOperationFootprint,
  type SemanticMergeBranchSnapshot,
  type SemanticRuleEvaluation,
} from "./operationFootprint";

export {
  planSemanticThreeWayMerge,
  planSemanticThreeWayMergePermutationInvariant,
  type SemanticMergeEngineDiagnostic,
  type SemanticMergeProof,
  type SemanticThreeWayMergeStatus,
  type SemanticThreeWayMergeResult,
  type PlanSemanticThreeWayMergeInput,
} from "./threeWayMerge";

export {
  validateSemanticThreeWayMergeResult,
  semanticMergeEngineResultIsImmutable,
} from "./mergeValidation";
