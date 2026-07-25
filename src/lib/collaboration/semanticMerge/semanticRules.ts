/**
 * Phase 12.2 — Deterministic semantic merge rules with proof identifiers.
 */

import {
  rationalsEqual,
  semanticFootprintsDisjointEntities,
  semanticFootprintsDisjointMeasures,
  semanticFootprintsOverlap,
  type SemanticOperationFootprint,
  type SemanticRuleEvaluation,
} from "./operationFootprint";
import type { SemanticMergeDisposition, SemanticMergeRelationKind } from "./types";

export type { SemanticRuleEvaluation };

export const SEMANTIC_MERGE_RULE_IDS = Object.freeze({
  DISJOINT_ENTITY_COMMUTE: "RULE_DISJOINT_ENTITY_COMMUTE",
  DISJOINT_MEASURE_COMMUTE: "RULE_DISJOINT_MEASURE_COMMUTE",
  IDENTICAL_VALUE_COALESCE: "RULE_IDENTICAL_VALUE_COALESCE",
  DELETE_DELETE_NOOP: "RULE_DELETE_DELETE_NOOP",
  COMMENT_DOMAIN_COMMUTE: "RULE_COMMENT_DOMAIN_COMMUTE",
  LAYOUT_PROFILE_COMMUTE: "RULE_LAYOUT_PROFILE_COMMUTE",
  METADATA_FIELD_COMMUTE: "RULE_METADATA_FIELD_COMMUTE",
  OPERATION_RETRY_IDEMPOTENT: "RULE_OPERATION_RETRY_IDEMPOTENT",
  SAME_FINGERPRINT_NOOP: "RULE_SAME_FINGERPRINT_NOOP",
  SAME_FIELD_DIFF_VALUE_MANUAL: "RULE_SAME_FIELD_DIFF_VALUE_MANUAL",
  DELETE_UPDATE_MANUAL: "RULE_DELETE_UPDATE_MANUAL",
  INSERT_IDENTITY_COLLISION_MANUAL: "RULE_INSERT_IDENTITY_COLLISION_MANUAL",
  RELATION_ENDPOINT_DELETED_MANUAL: "RULE_RELATION_ENDPOINT_DELETED_MANUAL",
  INCOMPATIBLE_PITCH_MANUAL: "RULE_INCOMPATIBLE_PITCH_MANUAL",
  INCOMPATIBLE_DURATION_MANUAL: "RULE_INCOMPATIBLE_DURATION_MANUAL",
  ORDER_SENSITIVE_MANUAL: "RULE_ORDER_SENSITIVE_MANUAL",
  STRUCTURAL_DEFERRED: "RULE_STRUCTURAL_DEFERRED",
  TOPOLOGY_DEFERRED: "RULE_TOPOLOGY_DEFERRED",
  INDEPENDENT_NO_OVERLAP: "RULE_INDEPENDENT_NO_OVERLAP",
} as const);

function rule(
  ruleId: string,
  relation: SemanticMergeRelationKind,
  disposition: SemanticMergeDisposition,
  summary: string,
  options: {
    requiresManual?: boolean;
    rejects?: boolean;
    createsRevision?: boolean;
  } = {}
): SemanticRuleEvaluation {
  return Object.freeze({
    ruleId,
    relation,
    disposition,
    summary,
    requiresManual: options.requiresManual ?? false,
    rejects: options.rejects ?? false,
    createsRevision: options.createsRevision ?? disposition === "applyIncoming",
  });
}

export function evaluateSemanticMergeRule(input: {
  head: SemanticOperationFootprint;
  incoming: SemanticOperationFootprint;
  headDeletedEntityIds: ReadonlySet<string>;
}): SemanticRuleEvaluation {
  const { head, incoming, headDeletedEntityIds } = input;

  if (
    incoming.relationEndpointId &&
    headDeletedEntityIds.has(incoming.relationEndpointId)
  ) {
    return rule(
      SEMANTIC_MERGE_RULE_IDS.RELATION_ENDPOINT_DELETED_MANUAL,
      "manual",
      "manualReview",
      "Relation endpoint was deleted on head",
      { requiresManual: true, createsRevision: false }
    );
  }

  if (head.scopeKind === "topology" || incoming.scopeKind === "topology") {
    return rule(
      SEMANTIC_MERGE_RULE_IDS.TOPOLOGY_DEFERRED,
      "topology",
      "manualReview",
      "Topology operations defer to Phase 12.3",
      { requiresManual: true, createsRevision: false }
    );
  }

  if (head.mutation === "structural" || incoming.mutation === "structural") {
    return rule(
      SEMANTIC_MERGE_RULE_IDS.STRUCTURAL_DEFERRED,
      "structural",
      "manualReview",
      "Structural operations defer to Phase 12.3",
      { requiresManual: true, createsRevision: false }
    );
  }

  if (
    head.operationId === incoming.operationId &&
    head.operationFingerprint === incoming.operationFingerprint
  ) {
    return rule(
      SEMANTIC_MERGE_RULE_IDS.OPERATION_RETRY_IDEMPOTENT,
      "sameValue",
      "noop",
      "Same operation retry is idempotent",
      { createsRevision: false }
    );
  }

  if (head.footprintId === incoming.footprintId) {
    return rule(
      SEMANTIC_MERGE_RULE_IDS.SAME_FINGERPRINT_NOOP,
      "sameValue",
      "noop",
      "Identical semantic fingerprint does not create a revision",
      { createsRevision: false }
    );
  }

  if (semanticFootprintsDisjointEntities(head, incoming)) {
    return rule(
      SEMANTIC_MERGE_RULE_IDS.DISJOINT_ENTITY_COMMUTE,
      "commutative",
      "applyIncoming",
      "Disjoint entity edits commute"
    );
  }

  if (semanticFootprintsDisjointMeasures(head, incoming)) {
    return rule(
      SEMANTIC_MERGE_RULE_IDS.DISJOINT_MEASURE_COMMUTE,
      "commutative",
      "applyIncoming",
      "Disjoint measure edits commute"
    );
  }

  if (head.domain === "comment" && incoming.domain === "comment") {
    if (head.stableIdentity !== incoming.stableIdentity) {
      return rule(
        SEMANTIC_MERGE_RULE_IDS.COMMENT_DOMAIN_COMMUTE,
        "commutative",
        "applyIncoming",
        "Comment operations on different anchors commute"
      );
    }
  }

  if (head.domain === "layoutMetadata" && incoming.domain === "layoutMetadata") {
    if (head.layoutProfileId !== incoming.layoutProfileId) {
      return rule(
        SEMANTIC_MERGE_RULE_IDS.LAYOUT_PROFILE_COMMUTE,
        "commutative",
        "applyIncoming",
        "Layout edits on different profiles commute"
      );
    }
    const headFields = new Set(head.fieldKeys);
    const incomingFields = new Set(incoming.fieldKeys);
    const overlap = [...incomingFields].some((field) => headFields.has(field));
    if (!overlap) {
      return rule(
        SEMANTIC_MERGE_RULE_IDS.METADATA_FIELD_COMMUTE,
        "commutative",
        "applyIncoming",
        "Metadata updates on different fields commute"
      );
    }
  }

  if (head.domain === "scoreMetadata" && incoming.domain === "scoreMetadata") {
    const headFields = new Set(head.fieldKeys);
    const incomingFields = new Set(incoming.fieldKeys);
    const overlap = [...incomingFields].some((field) => headFields.has(field));
    if (!overlap) {
      return rule(
        SEMANTIC_MERGE_RULE_IDS.METADATA_FIELD_COMMUTE,
        "commutative",
        "applyIncoming",
        "Metadata updates on different fields commute"
      );
    }
  }

  if (head.mutation === "delete" && incoming.mutation === "delete") {
    return rule(
      SEMANTIC_MERGE_RULE_IDS.DELETE_DELETE_NOOP,
      "deleteDelete",
      "noop",
      "Concurrent delete/delete on the same target coalesces to one delete",
      { createsRevision: false }
    );
  }

  if (
    (head.mutation === "delete" && incoming.mutation !== "delete") ||
    (incoming.mutation === "delete" && head.mutation !== "delete")
  ) {
    return rule(
      SEMANTIC_MERGE_RULE_IDS.DELETE_UPDATE_MANUAL,
      "deleteUpdate",
      "manualReview",
      "Update against a deleted object requires manual review",
      { requiresManual: true, createsRevision: false }
    );
  }

  if (
    head.mutation === "insert" &&
    incoming.mutation === "insert" &&
    head.stableIdentity &&
    incoming.stableIdentity &&
    head.stableIdentity === incoming.stableIdentity &&
    head.valueFingerprint !== incoming.valueFingerprint
  ) {
    return rule(
      SEMANTIC_MERGE_RULE_IDS.INSERT_IDENTITY_COLLISION_MANUAL,
      "insertIdentityCollision",
      "manualReview",
      "Insert with the same stable identity but different content requires review",
      { requiresManual: true, createsRevision: false }
    );
  }

  if (
    head.pitchTransform &&
    incoming.pitchTransform &&
    head.pitchTransform !== incoming.pitchTransform &&
    semanticFootprintsOverlap(head, incoming)
  ) {
    return rule(
      SEMANTIC_MERGE_RULE_IDS.INCOMPATIBLE_PITCH_MANUAL,
      "manual",
      "reject",
      "Incompatible pitch transformations cannot merge automatically",
      { requiresManual: true, rejects: true, createsRevision: false }
    );
  }

  if (
    head.duration &&
    incoming.duration &&
    !rationalsEqual(head.duration, incoming.duration) &&
    semanticFootprintsOverlap(head, incoming)
  ) {
    return rule(
      SEMANTIC_MERGE_RULE_IDS.INCOMPATIBLE_DURATION_MANUAL,
      "manual",
      "reject",
      "Incompatible rational durations cannot merge automatically",
      { requiresManual: true, rejects: true, createsRevision: false }
    );
  }

  if (
    head.orderingKey &&
    incoming.orderingKey &&
    head.orderingKey === incoming.orderingKey &&
    head.valueFingerprint !== incoming.valueFingerprint
  ) {
    return rule(
      SEMANTIC_MERGE_RULE_IDS.ORDER_SENSITIVE_MANUAL,
      "orderSensitive",
      "manualReview",
      "Order-sensitive operations lack deterministic ordering",
      { requiresManual: true, createsRevision: false }
    );
  }

  if (
    semanticFootprintsOverlap(head, incoming) &&
    head.valueFingerprint === incoming.valueFingerprint
  ) {
    return rule(
      SEMANTIC_MERGE_RULE_IDS.IDENTICAL_VALUE_COALESCE,
      "sameValue",
      "coalesce",
      "Identical value updates coalesce without a new revision",
      { createsRevision: false }
    );
  }

  if (!semanticFootprintsOverlap(head, incoming)) {
    return rule(
      SEMANTIC_MERGE_RULE_IDS.INDEPENDENT_NO_OVERLAP,
      "independent",
      "applyIncoming",
      "Independent semantic scopes may both apply"
    );
  }

  return rule(
    SEMANTIC_MERGE_RULE_IDS.SAME_FIELD_DIFF_VALUE_MANUAL,
    "manual",
    "manualReview",
    "Same field with different values requires manual review",
    { requiresManual: true, createsRevision: false }
  );
}

export function compareSemanticFootprintsForMerge(
  left: SemanticOperationFootprint,
  right: SemanticOperationFootprint
): number {
  const entity = left.entityId.localeCompare(right.entityId);
  if (entity !== 0) return entity;
  const measure = left.measureId.localeCompare(right.measureId);
  if (measure !== 0) return measure;
  const domain = left.domain.localeCompare(right.domain);
  if (domain !== 0) return domain;
  return left.footprintId.localeCompare(right.footprintId);
}
