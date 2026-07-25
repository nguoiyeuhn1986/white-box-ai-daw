/**
 * Phase 12.1 — Canonical semantic merge model types.
 *
 * Describes merge intent, conflict topology, and resolution dispositions
 * without applying operations or mutating canonical score state.
 */

import type {
  CollaborationActorId,
  CollaborationOperationId,
  CollaborationScopeKind,
} from "../types";

export type SemanticMergeRequestId = string & {
  readonly __brand: "SemanticMergeRequestId";
};

export type SemanticMergePlanId = string & {
  readonly __brand: "SemanticMergePlanId";
};

export type SemanticMergeConflictId = string & {
  readonly __brand: "SemanticMergeConflictId";
};

export type SemanticMergeResolutionId = string & {
  readonly __brand: "SemanticMergeResolutionId";
};

export const SEMANTIC_MERGE_MODEL_VERSION = 1 as const;

export type SemanticMergeRelationKind =
  | "independent"
  | "commutative"
  | "sameValue"
  | "superseding"
  | "deleteDelete"
  | "deleteUpdate"
  | "insertIdentityCollision"
  | "orderSensitive"
  | "structural"
  | "topology"
  | "manual";

export type SemanticMergeDisposition =
  | "applyIncoming"
  | "keepHead"
  | "coalesce"
  | "transform"
  | "noop"
  | "manualReview"
  | "reject";

export type SemanticMergeOperationProvenance = Readonly<{
  operationId: CollaborationOperationId;
  actorId: CollaborationActorId;
  clientSequence: number;
  lamport: number;
  createdAtUnixMs: number;
}>;

export type SemanticMergeDependencyEdge = Readonly<{
  fromConflictId: SemanticMergeConflictId;
  toConflictId: SemanticMergeConflictId;
}>;

export type SemanticMergeConflictNode = Readonly<{
  id: SemanticMergeConflictId;
  relation: SemanticMergeRelationKind;
  disposition: SemanticMergeDisposition;
  headOperationFingerprint: string;
  incomingOperationFingerprint: string;
  affectedEntityIds: readonly string[];
  affectedMeasureIds: readonly string[];
  scopeKinds: readonly CollaborationScopeKind[];
}>;

export type SemanticMergeConflictGraph = Readonly<{
  nodes: readonly SemanticMergeConflictNode[];
  edges: readonly SemanticMergeDependencyEdge[];
}>;

export type SemanticMergeRequest = Readonly<{
  modelVersion: typeof SEMANTIC_MERGE_MODEL_VERSION;
  id: SemanticMergeRequestId;
  baseRevision: number;
  baseFingerprint: string;
  headRevision: number;
  headFingerprint: string;
  incomingOperationId: CollaborationOperationId;
  incomingOperationFingerprint: string;
  provenance: SemanticMergeOperationProvenance;
  affectedEntityIds: readonly string[];
  affectedMeasureIds: readonly string[];
  scopeKinds: readonly CollaborationScopeKind[];
  dependencyEdges: readonly SemanticMergeDependencyEdge[];
  conflictGraph: SemanticMergeConflictGraph;
  requestFingerprint: string;
}>;

export type SemanticMergeResolution = Readonly<{
  id: SemanticMergeResolutionId;
  conflictId: SemanticMergeConflictId;
  relation: SemanticMergeRelationKind;
  disposition: SemanticMergeDisposition;
}>;

export type SemanticMergePlan = Readonly<{
  modelVersion: typeof SEMANTIC_MERGE_MODEL_VERSION;
  id: SemanticMergePlanId;
  requestId: SemanticMergeRequestId;
  baseRevision: number;
  headRevision: number;
  incomingOperationFingerprint: string;
  conflictGraph: SemanticMergeConflictGraph;
  resolutions: readonly SemanticMergeResolution[];
  planFingerprint: string;
}>;

export type SemanticMergePolicy = Readonly<{
  maxAffectedEntities: number;
  maxAffectedMeasures: number;
  maxDependencyEdges: number;
  maxConflictNodes: number;
  maxConflictEdges: number;
  maxResolutions: number;
}>;

export const DEFAULT_SEMANTIC_MERGE_POLICY: SemanticMergePolicy = Object.freeze({
  maxAffectedEntities: 256,
  maxAffectedMeasures: 256,
  maxDependencyEdges: 128,
  maxConflictNodes: 64,
  maxConflictEdges: 128,
  maxResolutions: 64,
});

export const SEMANTIC_MERGE_RELATION_KINDS = Object.freeze([
  "independent",
  "commutative",
  "sameValue",
  "superseding",
  "deleteDelete",
  "deleteUpdate",
  "insertIdentityCollision",
  "orderSensitive",
  "structural",
  "topology",
  "manual",
] as const satisfies readonly SemanticMergeRelationKind[]);

export const SEMANTIC_MERGE_DISPOSITIONS = Object.freeze([
  "applyIncoming",
  "keepHead",
  "coalesce",
  "transform",
  "noop",
  "manualReview",
  "reject",
] as const satisfies readonly SemanticMergeDisposition[]);
