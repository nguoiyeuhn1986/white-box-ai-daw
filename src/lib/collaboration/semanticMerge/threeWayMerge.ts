/**
 * Phase 12.2 — Deterministic three-way semantic merge planner.
 */

import { cloneCanonicalJson, deepFreezeCanonical } from "../canonicalJson";
import type { CollaborationOperation } from "../types";
import {
  asSemanticMergeConflictId,
  asSemanticMergePlanId,
  asSemanticMergeRequestId,
  asSemanticMergeResolutionId,
} from "./identity";
import {
  createSemanticMergePlan,
  createSemanticMergeRequest,
} from "./normalization";
import {
  extractSemanticOperationFootprints,
  normalizeSemanticMergeBranchSnapshot,
  type SemanticMergeBranchSnapshot,
  type SemanticOperationFootprint,
} from "./operationFootprint";
import {
  compareSemanticFootprintsForMerge,
  evaluateSemanticMergeRule,
  SEMANTIC_MERGE_RULE_IDS,
  type SemanticRuleEvaluation,
} from "./semanticRules";
import type {
  SemanticMergeConflictGraph,
  SemanticMergeConflictNode,
  SemanticMergePlan,
  SemanticMergeRequest,
  SemanticMergeResolution,
} from "./types";

export type SemanticMergeEngineDiagnostic = Readonly<{
  code: string;
  severity: "info" | "warning" | "error";
  message: string;
  ruleId?: string;
  entityIds?: readonly string[];
}>;

export type SemanticMergeProof = Readonly<{
  ruleId: string;
  relation: SemanticMergeConflictNode["relation"];
  disposition: SemanticMergeConflictNode["disposition"];
  summary: string;
  conflictId: string;
}>;

export type SemanticThreeWayMergeStatus = "auto" | "manual" | "reject" | "noop";

export type SemanticThreeWayMergeResult = Readonly<{
  status: SemanticThreeWayMergeStatus;
  request: SemanticMergeRequest;
  plan: SemanticMergePlan;
  proofs: readonly SemanticMergeProof[];
  diagnostics: readonly SemanticMergeEngineDiagnostic[];
  createsRevision: boolean;
}>;

export type PlanSemanticThreeWayMergeInput = Readonly<{
  requestId: string;
  planId: string;
  base: SemanticMergeBranchSnapshot;
  head: SemanticMergeBranchSnapshot;
  incomingOperation: CollaborationOperation;
}>;

function uniqueSorted(values: readonly string[]): readonly string[] {
  return Object.freeze(
    [...new Set(values.filter((value) => value.length > 0))].sort()
  );
}

function headDeletedEntityIds(
  headFootprints: readonly SemanticOperationFootprint[]
): ReadonlySet<string> {
  return new Set(
    headFootprints
      .filter((footprint) => footprint.mutation === "delete")
      .map((footprint) => footprint.entityId)
  );
}

function conflictIdForPair(
  head: SemanticOperationFootprint | null,
  incoming: SemanticOperationFootprint
): string {
  return head
    ? `conflict:${head.footprintId}:${incoming.footprintId}`
    : `conflict:none:${incoming.footprintId}`;
}

function resolutionIdForConflict(conflictId: string): string {
  return `resolution:${conflictId}`;
}

function diagnosticFromRule(
  evaluation: SemanticRuleEvaluation,
  entityIds: readonly string[]
): SemanticMergeEngineDiagnostic {
  return Object.freeze({
    code: evaluation.ruleId,
    severity: evaluation.rejects
      ? "error"
      : evaluation.requiresManual
        ? "warning"
        : "info",
    message: evaluation.summary,
    ruleId: evaluation.ruleId,
    entityIds: uniqueSorted(entityIds),
  });
}

function shouldRecordRule(evaluation: SemanticRuleEvaluation): boolean {
  return (
    evaluation.ruleId === SEMANTIC_MERGE_RULE_IDS.OPERATION_RETRY_IDEMPOTENT ||
    evaluation.ruleId === SEMANTIC_MERGE_RULE_IDS.SAME_FINGERPRINT_NOOP ||
    evaluation.ruleId === SEMANTIC_MERGE_RULE_IDS.DELETE_DELETE_NOOP ||
    evaluation.ruleId === SEMANTIC_MERGE_RULE_IDS.IDENTICAL_VALUE_COALESCE ||
    evaluation.ruleId === SEMANTIC_MERGE_RULE_IDS.DELETE_UPDATE_MANUAL ||
    evaluation.ruleId === SEMANTIC_MERGE_RULE_IDS.INSERT_IDENTITY_COLLISION_MANUAL ||
    evaluation.ruleId === SEMANTIC_MERGE_RULE_IDS.RELATION_ENDPOINT_DELETED_MANUAL ||
    evaluation.ruleId === SEMANTIC_MERGE_RULE_IDS.INCOMPATIBLE_PITCH_MANUAL ||
    evaluation.ruleId === SEMANTIC_MERGE_RULE_IDS.INCOMPATIBLE_DURATION_MANUAL ||
    evaluation.ruleId === SEMANTIC_MERGE_RULE_IDS.ORDER_SENSITIVE_MANUAL ||
    evaluation.ruleId === SEMANTIC_MERGE_RULE_IDS.STRUCTURAL_DEFERRED ||
    evaluation.ruleId === SEMANTIC_MERGE_RULE_IDS.TOPOLOGY_DEFERRED ||
    evaluation.ruleId === SEMANTIC_MERGE_RULE_IDS.SAME_FIELD_DIFF_VALUE_MANUAL
  );
}

function updateStatus(
  current: SemanticThreeWayMergeStatus,
  evaluation: SemanticRuleEvaluation
): SemanticThreeWayMergeStatus {
  if (evaluation.rejects) return "reject";
  if (evaluation.requiresManual && current !== "reject") return "manual";
  if (
    evaluation.disposition === "noop" &&
    current === "auto" &&
    !evaluation.createsRevision
  ) {
    return "noop";
  }
  return current;
}

function recordEvaluation(input: {
  head: SemanticOperationFootprint | null;
  incoming: SemanticOperationFootprint;
  evaluation: SemanticRuleEvaluation;
  headOperationFingerprint: string;
  incomingOperationFingerprint: string;
  nodes: SemanticMergeConflictNode[];
  resolutions: SemanticMergeResolution[];
  proofs: SemanticMergeProof[];
  diagnostics: SemanticMergeEngineDiagnostic[];
}): void {
  const conflictId = conflictIdForPair(input.head, input.incoming);
  const entityIds = uniqueSorted(
    input.head
      ? [input.head.entityId, input.incoming.entityId]
      : [input.incoming.entityId]
  );
  const measureIds = uniqueSorted(
    input.head
      ? [input.head.measureId, input.incoming.measureId]
      : [input.incoming.measureId]
  );
  input.nodes.push({
    id: asSemanticMergeConflictId(conflictId),
    relation: input.evaluation.relation,
    disposition: input.evaluation.disposition,
    headOperationFingerprint: input.headOperationFingerprint,
    incomingOperationFingerprint: input.incomingOperationFingerprint,
    affectedEntityIds: entityIds,
    affectedMeasureIds: measureIds,
    scopeKinds: Object.freeze(
      input.head
        ? [input.head.scopeKind, input.incoming.scopeKind].sort()
        : [input.incoming.scopeKind]
    ),
  });
  input.resolutions.push({
    id: asSemanticMergeResolutionId(resolutionIdForConflict(conflictId)),
    conflictId: asSemanticMergeConflictId(conflictId),
    relation: input.evaluation.relation,
    disposition: input.evaluation.disposition,
  });
  input.proofs.push(
    Object.freeze({
      ruleId: input.evaluation.ruleId,
      relation: input.evaluation.relation,
      disposition: input.evaluation.disposition,
      summary: input.evaluation.summary,
      conflictId,
    })
  );
  input.diagnostics.push(diagnosticFromRule(input.evaluation, entityIds));
}

function evaluateIncomingAgainstHead(input: {
  headFootprints: readonly SemanticOperationFootprint[];
  incomingFootprints: readonly SemanticOperationFootprint[];
  headOperationFingerprint: string;
  incomingOperationFingerprint: string;
}): {
  nodes: SemanticMergeConflictNode[];
  resolutions: SemanticMergeResolution[];
  proofs: SemanticMergeProof[];
  diagnostics: SemanticMergeEngineDiagnostic[];
  createsRevision: boolean;
  status: SemanticThreeWayMergeStatus;
} {
  const deletedIds = headDeletedEntityIds(input.headFootprints);
  const sortedIncoming = [...input.incomingFootprints].sort(
    compareSemanticFootprintsForMerge
  );
  const sortedHead = [...input.headFootprints].sort(
    compareSemanticFootprintsForMerge
  );

  const nodes: SemanticMergeConflictNode[] = [];
  const resolutions: SemanticMergeResolution[] = [];
  const proofs: SemanticMergeProof[] = [];
  const diagnostics: SemanticMergeEngineDiagnostic[] = [];
  let createsRevision = false;
  let status: SemanticThreeWayMergeStatus = "auto";

  for (const incoming of sortedIncoming) {
    if (sortedHead.length === 0) {
      if (incoming.scopeKind === "topology") {
        const evaluation = evaluateSemanticMergeRule({
          head: incoming,
          incoming,
          headDeletedEntityIds: deletedIds,
        });
        recordEvaluation({
          head: null,
          incoming,
          evaluation,
          headOperationFingerprint: input.headOperationFingerprint,
          incomingOperationFingerprint: input.incomingOperationFingerprint,
          nodes,
          resolutions,
          proofs,
          diagnostics,
        });
        status = updateStatus(status, evaluation);
        continue;
      }
      if (incoming.mutation === "structural") {
        const evaluation = evaluateSemanticMergeRule({
          head: incoming,
          incoming,
          headDeletedEntityIds: deletedIds,
        });
        recordEvaluation({
          head: null,
          incoming,
          evaluation,
          headOperationFingerprint: input.headOperationFingerprint,
          incomingOperationFingerprint: input.incomingOperationFingerprint,
          nodes,
          resolutions,
          proofs,
          diagnostics,
        });
        status = updateStatus(status, evaluation);
        continue;
      }
    }

    let recorded = false;
    for (const head of sortedHead) {
      const evaluation = evaluateSemanticMergeRule({
        head,
        incoming,
        headDeletedEntityIds: deletedIds,
      });

      if (
        evaluation.ruleId === SEMANTIC_MERGE_RULE_IDS.DISJOINT_ENTITY_COMMUTE ||
        evaluation.ruleId === SEMANTIC_MERGE_RULE_IDS.DISJOINT_MEASURE_COMMUTE ||
        evaluation.ruleId === SEMANTIC_MERGE_RULE_IDS.COMMENT_DOMAIN_COMMUTE ||
        evaluation.ruleId === SEMANTIC_MERGE_RULE_IDS.LAYOUT_PROFILE_COMMUTE ||
        evaluation.ruleId === SEMANTIC_MERGE_RULE_IDS.METADATA_FIELD_COMMUTE
      ) {
        if (evaluation.createsRevision) createsRevision = true;
        continue;
      }

      if (!shouldRecordRule(evaluation) && head.entityId !== incoming.entityId) {
        continue;
      }

      if (shouldRecordRule(evaluation) || head.entityId === incoming.entityId) {
        recordEvaluation({
          head,
          incoming,
          evaluation,
          headOperationFingerprint: input.headOperationFingerprint,
          incomingOperationFingerprint: input.incomingOperationFingerprint,
          nodes,
          resolutions,
          proofs,
          diagnostics,
        });
        if (evaluation.createsRevision) createsRevision = true;
        status = updateStatus(status, evaluation);
        recorded = true;
        break;
      }
    }

    if (!recorded) {
      const evaluation = evaluateSemanticMergeRule({
        head: incoming,
        incoming,
        headDeletedEntityIds: deletedIds,
      });
      if (evaluation.ruleId === SEMANTIC_MERGE_RULE_IDS.SAME_FINGERPRINT_NOOP) {
        recordEvaluation({
          head: null,
          incoming,
          evaluation,
          headOperationFingerprint: input.headOperationFingerprint,
          incomingOperationFingerprint: input.incomingOperationFingerprint,
          nodes,
          resolutions,
          proofs,
          diagnostics,
        });
        status = updateStatus(status, evaluation);
        continue;
      }
      const independent = {
        ruleId: SEMANTIC_MERGE_RULE_IDS.INDEPENDENT_NO_OVERLAP,
        relation: "independent" as const,
        disposition: "applyIncoming" as const,
        summary: "Incoming edit applies independently of head",
        requiresManual: false,
        rejects: false,
        createsRevision: true,
      };
      recordEvaluation({
        head: null,
        incoming,
        evaluation: independent,
        headOperationFingerprint: input.headOperationFingerprint,
        incomingOperationFingerprint: input.incomingOperationFingerprint,
        nodes,
        resolutions,
        proofs,
        diagnostics,
      });
      createsRevision = true;
    }
  }

  nodes.sort((left, right) => String(left.id).localeCompare(String(right.id)));
  resolutions.sort((left, right) =>
    String(left.conflictId).localeCompare(String(right.conflictId))
  );
  proofs.sort((left, right) => left.conflictId.localeCompare(right.conflictId));
  diagnostics.sort((left, right) => left.code.localeCompare(right.code));

  return {
    nodes,
    resolutions,
    proofs,
    diagnostics,
    createsRevision,
    status: nodes.length === 0 ? "noop" : status,
  };
}

export function planSemanticThreeWayMerge(
  input: PlanSemanticThreeWayMergeInput
): SemanticThreeWayMergeResult {
  const base = normalizeSemanticMergeBranchSnapshot(input.base);
  const head = normalizeSemanticMergeBranchSnapshot(input.head);
  const incomingOperation = cloneCanonicalJson(input.incomingOperation);
  const incomingFootprints = extractSemanticOperationFootprints(incomingOperation);

  const evaluation = evaluateIncomingAgainstHead({
    headFootprints: head.footprints,
    incomingFootprints,
    headOperationFingerprint: head.fingerprint,
    incomingOperationFingerprint: incomingOperation.contentFingerprint,
  });

  const conflictGraph: SemanticMergeConflictGraph = deepFreezeCanonical({
    nodes: Object.freeze(evaluation.nodes),
    edges: Object.freeze([]),
  });

  const request = createSemanticMergeRequest({
    id: asSemanticMergeRequestId(input.requestId),
    baseRevision: base.revision,
    baseFingerprint: base.fingerprint,
    headRevision: head.revision,
    headFingerprint: head.fingerprint,
    incomingOperationId: incomingOperation.id,
    incomingOperationFingerprint: incomingOperation.contentFingerprint,
    provenance: {
      operationId: incomingOperation.id,
      actorId: incomingOperation.actorId,
      clientSequence: incomingOperation.clientSequence,
      lamport: incomingOperation.lamport,
      createdAtUnixMs: incomingOperation.createdAtUnixMs,
    },
    affectedEntityIds: uniqueSorted(
      incomingFootprints.map((footprint) => footprint.entityId)
    ),
    affectedMeasureIds: uniqueSorted(
      incomingFootprints.map((footprint) => footprint.measureId)
    ),
    scopeKinds: Object.freeze(
      [...new Set(incomingFootprints.map((footprint) => footprint.scopeKind))].sort()
    ),
    dependencyEdges: [],
    conflictGraph,
  });

  const plan = createSemanticMergePlan({
    id: asSemanticMergePlanId(input.planId),
    request,
    resolutions: evaluation.resolutions,
  });

  return deepFreezeCanonical({
    status: evaluation.status,
    request,
    plan,
    proofs: Object.freeze(evaluation.proofs),
    diagnostics: Object.freeze(evaluation.diagnostics),
    createsRevision: evaluation.createsRevision,
  });
}

export function planSemanticThreeWayMergePermutationInvariant(
  input: PlanSemanticThreeWayMergeInput,
  permuteHead: (
    footprints: readonly SemanticOperationFootprint[]
  ) => readonly SemanticOperationFootprint[]
): SemanticThreeWayMergeResult {
  return planSemanticThreeWayMerge({
    ...input,
    head: {
      ...input.head,
      footprints: permuteHead(input.head.footprints),
    },
  });
}
