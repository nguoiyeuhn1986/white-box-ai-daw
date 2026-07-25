/**
 * Phase 12.1 — Semantic merge request/plan normalization and fingerprints.
 */

import {
  cloneCanonicalJson,
  collaborationFingerprint,
  deepFreezeCanonical,
} from "../canonicalJson";
import type { CollaborationScopeKind } from "../types";
import {
  normalizeSemanticMergeConflictGraph,
  validateSemanticMergeConflictGraph,
} from "./conflictGraph";
import {
  asSemanticMergeConflictId,
  asSemanticMergePlanId,
  asSemanticMergeRequestId,
  asSemanticMergeResolutionId,
} from "./identity";
import type {
  SemanticMergeConflictGraph,
  SemanticMergeDependencyEdge,
  SemanticMergeOperationProvenance,
  SemanticMergePlan,
  SemanticMergePolicy,
  SemanticMergeRequest,
  SemanticMergeResolution,
} from "./types";
import {
  DEFAULT_SEMANTIC_MERGE_POLICY,
  SEMANTIC_MERGE_MODEL_VERSION,
} from "./types";

const FINGERPRINT_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

function uniqueSorted(values: readonly string[]): readonly string[] {
  return Object.freeze(
    [...new Set(values.filter((value) => value.length > 0))].sort()
  );
}

function compareDependencyEdges(
  left: SemanticMergeDependencyEdge,
  right: SemanticMergeDependencyEdge
): number {
  const from = String(left.fromConflictId).localeCompare(
    String(right.fromConflictId)
  );
  if (from !== 0) return from;
  return String(left.toConflictId).localeCompare(String(right.toConflictId));
}

function compareResolutions(
  left: SemanticMergeResolution,
  right: SemanticMergeResolution
): number {
  const conflict = String(left.conflictId).localeCompare(
    String(right.conflictId)
  );
  if (conflict !== 0) return conflict;
  return String(left.id).localeCompare(String(right.id));
}

function assertNonNegativeSafeInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(`${label} must be a non-negative safe integer`);
  }
}

function assertFingerprint(value: string, label: string): void {
  if (!FINGERPRINT_PATTERN.test(value)) {
    throw new TypeError(`${label} must be a bounded fingerprint string`);
  }
}

function assertNonNegativeUnixMs(value: number, label: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new TypeError(`${label} must be a finite non-negative number`);
  }
}

export function normalizeSemanticMergeProvenance(
  provenance: SemanticMergeOperationProvenance
): SemanticMergeOperationProvenance {
  assertNonNegativeSafeInteger(
    provenance.clientSequence,
    "clientSequence"
  );
  assertNonNegativeSafeInteger(provenance.lamport, "lamport");
  assertNonNegativeUnixMs(provenance.createdAtUnixMs, "createdAtUnixMs");
  return deepFreezeCanonical({
    operationId: provenance.operationId,
    actorId: provenance.actorId,
    clientSequence: provenance.clientSequence,
    lamport: provenance.lamport,
    createdAtUnixMs: provenance.createdAtUnixMs,
  });
}

export function normalizeSemanticMergeDependencyEdges(
  edges: readonly SemanticMergeDependencyEdge[]
): readonly SemanticMergeDependencyEdge[] {
  return Object.freeze(
    [...edges]
      .map((edge) =>
        deepFreezeCanonical({
          fromConflictId: asSemanticMergeConflictId(
            String(edge.fromConflictId)
          ),
          toConflictId: asSemanticMergeConflictId(String(edge.toConflictId)),
        })
      )
      .sort(compareDependencyEdges)
  );
}

export function normalizeSemanticMergeScopeKinds(
  scopeKinds: readonly CollaborationScopeKind[]
): readonly CollaborationScopeKind[] {
  return Object.freeze(
    [...new Set(scopeKinds)].sort() as CollaborationScopeKind[]
  );
}

export function semanticMergeRequestFingerprintInput(
  request: Omit<SemanticMergeRequest, "requestFingerprint">
) {
  return {
    modelVersion: request.modelVersion,
    id: request.id,
    baseRevision: request.baseRevision,
    baseFingerprint: request.baseFingerprint,
    headRevision: request.headRevision,
    headFingerprint: request.headFingerprint,
    incomingOperationId: request.incomingOperationId,
    incomingOperationFingerprint: request.incomingOperationFingerprint,
    provenance: request.provenance,
    affectedEntityIds: request.affectedEntityIds,
    affectedMeasureIds: request.affectedMeasureIds,
    scopeKinds: request.scopeKinds,
    dependencyEdges: request.dependencyEdges,
    conflictGraph: request.conflictGraph,
  };
}

export function semanticMergePlanFingerprintInput(
  plan: Omit<SemanticMergePlan, "planFingerprint">
) {
  return {
    modelVersion: plan.modelVersion,
    id: plan.id,
    requestId: plan.requestId,
    baseRevision: plan.baseRevision,
    headRevision: plan.headRevision,
    incomingOperationFingerprint: plan.incomingOperationFingerprint,
    conflictGraph: plan.conflictGraph,
    resolutions: plan.resolutions,
  };
}

export function semanticMergeRequestFingerprint(
  request: Omit<SemanticMergeRequest, "requestFingerprint">
): string {
  return collaborationFingerprint(
    semanticMergeRequestFingerprintInput(request),
    "colmr"
  );
}

export function semanticMergePlanFingerprint(
  plan: Omit<SemanticMergePlan, "planFingerprint">
): string {
  return collaborationFingerprint(
    semanticMergePlanFingerprintInput(plan),
    "colmp"
  );
}

export type CreateSemanticMergeRequestInput = Readonly<{
  id: SemanticMergeRequest["id"];
  baseRevision: number;
  baseFingerprint: string;
  headRevision: number;
  headFingerprint: string;
  incomingOperationId: SemanticMergeRequest["incomingOperationId"];
  incomingOperationFingerprint: string;
  provenance: SemanticMergeOperationProvenance;
  affectedEntityIds: readonly string[];
  affectedMeasureIds: readonly string[];
  scopeKinds: readonly CollaborationScopeKind[];
  dependencyEdges: readonly SemanticMergeDependencyEdge[];
  conflictGraph: SemanticMergeConflictGraph;
}>;

export function createSemanticMergeRequest(
  input: CreateSemanticMergeRequestInput,
  policy: SemanticMergePolicy = DEFAULT_SEMANTIC_MERGE_POLICY
): SemanticMergeRequest {
  const normalizedGraph = normalizeSemanticMergeConflictGraph(
    input.conflictGraph
  );
  validateSemanticMergeConflictGraph(normalizedGraph, policy);

  const affectedEntityIds = uniqueSorted(input.affectedEntityIds);
  const affectedMeasureIds = uniqueSorted(input.affectedMeasureIds);
  const dependencyEdges = normalizeSemanticMergeDependencyEdges(
    input.dependencyEdges
  );

  if (affectedEntityIds.length > policy.maxAffectedEntities) {
    throw new TypeError(
      `Affected entities exceed maxAffectedEntities (${policy.maxAffectedEntities})`
    );
  }
  if (affectedMeasureIds.length > policy.maxAffectedMeasures) {
    throw new TypeError(
      `Affected measures exceed maxAffectedMeasures (${policy.maxAffectedMeasures})`
    );
  }
  if (dependencyEdges.length > policy.maxDependencyEdges) {
    throw new TypeError(
      `Dependency edges exceed maxDependencyEdges (${policy.maxDependencyEdges})`
    );
  }

  assertNonNegativeSafeInteger(input.baseRevision, "baseRevision");
  assertNonNegativeSafeInteger(input.headRevision, "headRevision");
  assertFingerprint(input.baseFingerprint, "baseFingerprint");
  assertFingerprint(input.headFingerprint, "headFingerprint");
  assertFingerprint(
    input.incomingOperationFingerprint,
    "incomingOperationFingerprint"
  );

  const withoutFingerprint: Omit<SemanticMergeRequest, "requestFingerprint"> = {
    modelVersion: SEMANTIC_MERGE_MODEL_VERSION,
    id: asSemanticMergeRequestId(String(input.id)),
    baseRevision: input.baseRevision,
    baseFingerprint: input.baseFingerprint,
    headRevision: input.headRevision,
    headFingerprint: input.headFingerprint,
    incomingOperationId: input.incomingOperationId,
    incomingOperationFingerprint: input.incomingOperationFingerprint,
    provenance: normalizeSemanticMergeProvenance(input.provenance),
    affectedEntityIds,
    affectedMeasureIds,
    scopeKinds: normalizeSemanticMergeScopeKinds(input.scopeKinds),
    dependencyEdges,
    conflictGraph: normalizedGraph,
  };

  return deepFreezeCanonical({
    ...withoutFingerprint,
    requestFingerprint: semanticMergeRequestFingerprint(withoutFingerprint),
  });
}

export function validateSemanticMergeRequest(
  request: SemanticMergeRequest,
  policy: SemanticMergePolicy = DEFAULT_SEMANTIC_MERGE_POLICY
): void {
  const expected = semanticMergeRequestFingerprint({
    modelVersion: request.modelVersion,
    id: request.id,
    baseRevision: request.baseRevision,
    baseFingerprint: request.baseFingerprint,
    headRevision: request.headRevision,
    headFingerprint: request.headFingerprint,
    incomingOperationId: request.incomingOperationId,
    incomingOperationFingerprint: request.incomingOperationFingerprint,
    provenance: request.provenance,
    affectedEntityIds: request.affectedEntityIds,
    affectedMeasureIds: request.affectedMeasureIds,
    scopeKinds: request.scopeKinds,
    dependencyEdges: request.dependencyEdges,
    conflictGraph: request.conflictGraph,
  });
  if (request.requestFingerprint !== expected) {
    throw new TypeError("Semantic merge request fingerprint mismatch");
  }
  validateSemanticMergeConflictGraph(request.conflictGraph, policy);
  if (request.affectedEntityIds.length > policy.maxAffectedEntities) {
    throw new TypeError("Semantic merge request exceeds affected entity bound");
  }
  if (request.affectedMeasureIds.length > policy.maxAffectedMeasures) {
    throw new TypeError("Semantic merge request exceeds affected measure bound");
  }
  if (request.dependencyEdges.length > policy.maxDependencyEdges) {
    throw new TypeError("Semantic merge request exceeds dependency edge bound");
  }
}

export type CreateSemanticMergePlanInput = Readonly<{
  id: SemanticMergePlan["id"];
  request: SemanticMergeRequest;
  resolutions: readonly SemanticMergeResolution[];
}>;

export function normalizeSemanticMergeResolution(
  resolution: SemanticMergeResolution
): SemanticMergeResolution {
  return deepFreezeCanonical({
    id: asSemanticMergeResolutionId(String(resolution.id)),
    conflictId: asSemanticMergeConflictId(String(resolution.conflictId)),
    relation: resolution.relation,
    disposition: resolution.disposition,
  });
}

export function createSemanticMergePlan(
  input: CreateSemanticMergePlanInput,
  policy: SemanticMergePolicy = DEFAULT_SEMANTIC_MERGE_POLICY
): SemanticMergePlan {
  validateSemanticMergeRequest(input.request, policy);

  const resolutions = Object.freeze(
    [...input.resolutions]
      .map((resolution) => normalizeSemanticMergeResolution(resolution))
      .sort(compareResolutions)
  );

  if (resolutions.length > policy.maxResolutions) {
    throw new TypeError(
      `Resolutions exceed maxResolutions (${policy.maxResolutions})`
    );
  }

  const conflictIds = new Set(
    input.request.conflictGraph.nodes.map((node) => String(node.id))
  );
  for (const resolution of resolutions) {
    if (!conflictIds.has(String(resolution.conflictId))) {
      throw new TypeError(
        `Resolution references unknown conflict ${String(resolution.conflictId)}`
      );
    }
  }

  const withoutFingerprint: Omit<SemanticMergePlan, "planFingerprint"> = {
    modelVersion: SEMANTIC_MERGE_MODEL_VERSION,
    id: asSemanticMergePlanId(String(input.id)),
    requestId: input.request.id,
    baseRevision: input.request.baseRevision,
    headRevision: input.request.headRevision,
    incomingOperationFingerprint: input.request.incomingOperationFingerprint,
    conflictGraph: cloneCanonicalJson(input.request.conflictGraph),
    resolutions,
  };

  return deepFreezeCanonical({
    ...withoutFingerprint,
    planFingerprint: semanticMergePlanFingerprint(withoutFingerprint),
  });
}

export function validateSemanticMergePlan(
  plan: SemanticMergePlan,
  policy: SemanticMergePolicy = DEFAULT_SEMANTIC_MERGE_POLICY
): void {
  const expected = semanticMergePlanFingerprint({
    modelVersion: plan.modelVersion,
    id: plan.id,
    requestId: plan.requestId,
    baseRevision: plan.baseRevision,
    headRevision: plan.headRevision,
    incomingOperationFingerprint: plan.incomingOperationFingerprint,
    conflictGraph: plan.conflictGraph,
    resolutions: plan.resolutions,
  });
  if (plan.planFingerprint !== expected) {
    throw new TypeError("Semantic merge plan fingerprint mismatch");
  }
  validateSemanticMergeConflictGraph(plan.conflictGraph, policy);
  if (plan.resolutions.length > policy.maxResolutions) {
    throw new TypeError("Semantic merge plan exceeds resolution bound");
  }
}

export function normalizeSemanticMergeRequest(
  request: SemanticMergeRequest
): SemanticMergeRequest {
  return createSemanticMergeRequest({
    id: request.id,
    baseRevision: request.baseRevision,
    baseFingerprint: request.baseFingerprint,
    headRevision: request.headRevision,
    headFingerprint: request.headFingerprint,
    incomingOperationId: request.incomingOperationId,
    incomingOperationFingerprint: request.incomingOperationFingerprint,
    provenance: request.provenance,
    affectedEntityIds: request.affectedEntityIds,
    affectedMeasureIds: request.affectedMeasureIds,
    scopeKinds: request.scopeKinds,
    dependencyEdges: request.dependencyEdges,
    conflictGraph: request.conflictGraph,
  });
}
