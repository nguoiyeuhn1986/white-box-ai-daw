/**
 * Phase 12.3 — Structural semantic merge scopes and evaluation.
 */

import { collaborationFingerprint, deepFreezeCanonical } from "../canonicalJson";
import type { CollaborationMutationClass } from "../types";
import {
  detectAmbiguousAnchorLineage,
  remapAnchorId,
  type AnchorLineageGraph,
} from "./anchorRemap";
import type { SemanticMergeDisposition, SemanticMergeRelationKind } from "./types";

export const STRUCTURAL_MERGE_SCOPES = Object.freeze([
  "measureInsert",
  "measureDelete",
  "splitMeasure",
  "joinMeasure",
  "rangeDelete",
  "meterAnchor",
  "keyAnchor",
  "tempoAnchor",
  "scoreEventAnchor",
  "layoutBreakAnchor",
] as const);

export type StructuralMergeScope = (typeof STRUCTURAL_MERGE_SCOPES)[number];

export const STRUCTURAL_MERGE_RULE_IDS = Object.freeze({
  INDEPENDENT_ANCHOR_INSERT: "RULE_STRUCTURAL_INDEPENDENT_ANCHOR_INSERT",
  KNOWN_LINEAGE_REMAP: "RULE_STRUCTURAL_KNOWN_LINEAGE_REMAP",
  DELETE_DELETE_NOOP: "RULE_STRUCTURAL_DELETE_DELETE_NOOP",
  INDEPENDENT_METADATA: "RULE_STRUCTURAL_INDEPENDENT_METADATA",
  DISJOINT_RANGE_ORDER: "RULE_STRUCTURAL_DISJOINT_RANGE_ORDER",
  SPLIT_DELETE_MANUAL: "RULE_STRUCTURAL_SPLIT_DELETE_MANUAL",
  JOIN_CHILD_EDIT_MANUAL: "RULE_STRUCTURAL_JOIN_CHILD_EDIT_MANUAL",
  DIVERGENT_METER_TEMPO_MANUAL: "RULE_STRUCTURAL_DIVERGENT_METER_TEMPO_MANUAL",
  MISSING_CUE_ENDPOINT_MANUAL: "RULE_STRUCTURAL_MISSING_CUE_ENDPOINT_MANUAL",
  AMBIGUOUS_LINEAGE_MANUAL: "RULE_STRUCTURAL_AMBIGUOUS_LINEAGE_MANUAL",
  OVERLAP_MANUAL: "RULE_STRUCTURAL_OVERLAP_MANUAL",
} as const);

export type StructuralTopologyOperationDescriptor = Readonly<{
  descriptorId: string;
  layer: "structural" | "topology";
  scope: string;
  mutation: CollaborationMutationClass;
  stableEntityId: string;
  anchorId: string;
  parentAnchorId?: string;
  childAnchorIds: readonly string[];
  instrumentId?: string;
  staffId?: string;
  measureIds: readonly string[];
  rangeStart?: string;
  rangeEnd?: string;
  lineageKey?: string;
  orderingKey?: string;
  relationEndpointId?: string;
  valueFingerprint: string;
  operationId: string;
  operationFingerprint: string;
}>;

export type StructuralTopologyMergeEvaluation = Readonly<{
  ruleId: string;
  relation: SemanticMergeRelationKind;
  disposition: SemanticMergeDisposition;
  summary: string;
  requiresManual: boolean;
  rejects: boolean;
  createsRevision: boolean;
}>;

function uniqueSorted(values: readonly string[]): readonly string[] {
  return Object.freeze(
    [...new Set(values.filter((value) => value.length > 0))].sort()
  );
}

function evaluation(
  ruleId: string,
  relation: SemanticMergeRelationKind,
  disposition: SemanticMergeDisposition,
  summary: string,
  options: {
    requiresManual?: boolean;
    rejects?: boolean;
    createsRevision?: boolean;
  } = {}
): StructuralTopologyMergeEvaluation {
  return deepFreezeCanonical({
    ruleId,
    relation,
    disposition,
    summary,
    requiresManual: options.requiresManual ?? false,
    rejects: options.rejects ?? false,
    createsRevision: options.createsRevision ?? disposition === "applyIncoming",
  });
}

export function createStructuralTopologyDescriptor(input: {
  layer: "structural" | "topology";
  scope: string;
  mutation: CollaborationMutationClass;
  stableEntityId: string;
  anchorId: string;
  parentAnchorId?: string;
  childAnchorIds?: readonly string[];
  instrumentId?: string;
  staffId?: string;
  measureIds?: readonly string[];
  rangeStart?: string;
  rangeEnd?: string;
  lineageKey?: string;
  orderingKey?: string;
  relationEndpointId?: string;
  valueFingerprint?: string;
  operationId: string;
  operationFingerprint: string;
}): StructuralTopologyOperationDescriptor {
  const base = {
    layer: input.layer,
    scope: input.scope,
    mutation: input.mutation,
    stableEntityId: input.stableEntityId,
    anchorId: input.anchorId,
    childAnchorIds: uniqueSorted(input.childAnchorIds ?? []),
    measureIds: uniqueSorted(input.measureIds ?? []),
    valueFingerprint: input.valueFingerprint ?? "value:none",
    ...(input.parentAnchorId !== undefined
      ? { parentAnchorId: input.parentAnchorId }
      : {}),
    ...(input.instrumentId !== undefined
      ? { instrumentId: input.instrumentId }
      : {}),
    ...(input.staffId !== undefined ? { staffId: input.staffId } : {}),
    ...(input.rangeStart !== undefined ? { rangeStart: input.rangeStart } : {}),
    ...(input.rangeEnd !== undefined ? { rangeEnd: input.rangeEnd } : {}),
    ...(input.lineageKey !== undefined ? { lineageKey: input.lineageKey } : {}),
    ...(input.orderingKey !== undefined ? { orderingKey: input.orderingKey } : {}),
    ...(input.relationEndpointId !== undefined
      ? { relationEndpointId: input.relationEndpointId }
      : {}),
  };
  const descriptorId = collaborationFingerprint(base, "colst");
  return deepFreezeCanonical({
    ...base,
    descriptorId,
    operationId: input.operationId,
    operationFingerprint: input.operationFingerprint,
  });
}

function sameAnchor(
  left: StructuralTopologyOperationDescriptor,
  right: StructuralTopologyOperationDescriptor
): boolean {
  return left.anchorId === right.anchorId;
}

function disjointAnchors(
  left: StructuralTopologyOperationDescriptor,
  right: StructuralTopologyOperationDescriptor
): boolean {
  return left.anchorId !== right.anchorId;
}

function isMetadataAnchorScope(scope: string): boolean {
  return (
    scope === "meterAnchor" ||
    scope === "keyAnchor" ||
    scope === "tempoAnchor" ||
    scope === "scoreEventAnchor" ||
    scope === "layoutBreakAnchor"
  );
}

export function evaluateStructuralMerge(input: {
  head: StructuralTopologyOperationDescriptor;
  incoming: StructuralTopologyOperationDescriptor;
  lineage: AnchorLineageGraph;
  editedChildMeasureIds?: ReadonlySet<string>;
  deletedAnchorIds?: ReadonlySet<string>;
}): StructuralTopologyMergeEvaluation {
  const { head, incoming, lineage } = input;

  if (detectAmbiguousAnchorLineage(lineage).length > 0) {
    return evaluation(
      STRUCTURAL_MERGE_RULE_IDS.AMBIGUOUS_LINEAGE_MANUAL,
      "manual",
      "manualReview",
      "Ambiguous anchor lineage requires manual review",
      { requiresManual: true, createsRevision: false }
    );
  }

  if (
    incoming.relationEndpointId &&
    input.deletedAnchorIds?.has(incoming.relationEndpointId)
  ) {
    return evaluation(
      STRUCTURAL_MERGE_RULE_IDS.MISSING_CUE_ENDPOINT_MANUAL,
      "manual",
      "manualReview",
      "Cue or relation endpoint no longer exists",
      { requiresManual: true, createsRevision: false }
    );
  }

  if (
    head.scope === "splitMeasure" &&
    incoming.scope === "measureDelete" &&
    sameAnchor(head, incoming)
  ) {
    return evaluation(
      STRUCTURAL_MERGE_RULE_IDS.SPLIT_DELETE_MANUAL,
      "structural",
      "manualReview",
      "Split and delete on the same measure require manual review",
      { requiresManual: true, createsRevision: false }
    );
  }

  if (
    head.scope === "joinMeasure" &&
    incoming.childAnchorIds.some((childId) =>
      input.editedChildMeasureIds?.has(childId)
    )
  ) {
    return evaluation(
      STRUCTURAL_MERGE_RULE_IDS.JOIN_CHILD_EDIT_MANUAL,
      "structural",
      "manualReview",
      "Join while child measures are being edited requires manual review",
      { requiresManual: true, createsRevision: false }
    );
  }

  if (
    (head.scope === "meterAnchor" || head.scope === "tempoAnchor") &&
    (incoming.scope === "meterAnchor" || incoming.scope === "tempoAnchor") &&
    sameAnchor(head, incoming) &&
    head.valueFingerprint !== incoming.valueFingerprint
  ) {
    return evaluation(
      STRUCTURAL_MERGE_RULE_IDS.DIVERGENT_METER_TEMPO_MANUAL,
      "manual",
      "manualReview",
      "Divergent meter/tempo on the same anchor requires manual review",
      { requiresManual: true, createsRevision: false }
    );
  }

  if (
    head.mutation === "delete" &&
    incoming.mutation === "delete" &&
    head.stableEntityId === incoming.stableEntityId
  ) {
    return evaluation(
      STRUCTURAL_MERGE_RULE_IDS.DELETE_DELETE_NOOP,
      "deleteDelete",
      "noop",
      "Delete/delete on the same stable structural entity coalesces",
      { createsRevision: false }
    );
  }

  const remap = remapAnchorId({ graph: lineage, sourceAnchorId: incoming.anchorId });
  if (remap.ok && head.anchorId === remap.targetAnchorId) {
    return evaluation(
      STRUCTURAL_MERGE_RULE_IDS.KNOWN_LINEAGE_REMAP,
      "superseding",
      "transform",
      "Incoming anchor remaps through known lineage",
      { createsRevision: true }
    );
  }

  if (
    head.scope === "measureInsert" &&
    incoming.scope === "measureInsert" &&
    disjointAnchors(head, incoming)
  ) {
    return evaluation(
      STRUCTURAL_MERGE_RULE_IDS.INDEPENDENT_ANCHOR_INSERT,
      "independent",
      "applyIncoming",
      "Independent structural inserts at distinct anchors commute"
    );
  }

  if (
    isMetadataAnchorScope(head.scope) &&
    isMetadataAnchorScope(incoming.scope) &&
    head.scope !== incoming.scope &&
    sameAnchor(head, incoming)
  ) {
    return evaluation(
      STRUCTURAL_MERGE_RULE_IDS.INDEPENDENT_METADATA,
      "commutative",
      "applyIncoming",
      "Independent score-event anchor metadata changes commute"
    );
  }

  if (
    head.orderingKey &&
    incoming.orderingKey &&
    head.orderingKey === incoming.orderingKey &&
    head.rangeStart &&
    incoming.rangeStart &&
    head.rangeStart === incoming.rangeStart
  ) {
    return evaluation(
      STRUCTURAL_MERGE_RULE_IDS.OVERLAP_MANUAL,
      "orderSensitive",
      "manualReview",
      "Order-sensitive structural changes on the same range require review",
      { requiresManual: true, createsRevision: false }
    );
  }

  if (
    head.rangeStart &&
    incoming.rangeStart &&
    head.rangeStart !== incoming.rangeStart &&
    head.orderingKey &&
    incoming.orderingKey
  ) {
    return evaluation(
      STRUCTURAL_MERGE_RULE_IDS.DISJOINT_RANGE_ORDER,
      "commutative",
      "applyIncoming",
      "Disjoint range order changes with stable normalization commute"
    );
  }

  if (head.stableEntityId !== incoming.stableEntityId) {
    return evaluation(
      STRUCTURAL_MERGE_RULE_IDS.INDEPENDENT_ANCHOR_INSERT,
      "independent",
      "applyIncoming",
      "Disjoint structural entities commute"
    );
  }

  return evaluation(
    STRUCTURAL_MERGE_RULE_IDS.OVERLAP_MANUAL,
    "manual",
    "manualReview",
    "Structural overlap requires manual review",
    { requiresManual: true, createsRevision: false }
  );
}
