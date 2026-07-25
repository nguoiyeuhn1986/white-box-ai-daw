/**
 * Phase 12.3 — Topology semantic merge scopes and evaluation.
 */

import { deepFreezeCanonical } from "../canonicalJson";
import {
  detectAmbiguousAnchorLineage,
  detectCyclicTopologyDependency,
  remapAnchorId,
  type AnchorLineageEdge,
  type AnchorLineageGraph,
} from "./anchorRemap";
import {
  evaluateStructuralMerge,
  type StructuralTopologyMergeEvaluation,
  type StructuralTopologyOperationDescriptor,
} from "./structuralMerge";
import type { SemanticMergeDisposition, SemanticMergeRelationKind } from "./types";

export const TOPOLOGY_MERGE_SCOPES = Object.freeze([
  "instrumentAdd",
  "instrumentRemove",
  "instrumentReorder",
  "staffAdd",
  "staffRemove",
  "staffReorder",
  "divisiStaff",
  "auxiliaryStaff",
  "playerDoubling",
  "instrumentChange",
  "partDefinition",
  "cueAnchor",
  "percussionMapping",
  "condensingProfileRef",
  "layoutProfileRef",
] as const);

export type TopologyMergeScope = (typeof TOPOLOGY_MERGE_SCOPES)[number];

export const TOPOLOGY_MERGE_RULE_IDS = Object.freeze({
  DISTINCT_INSTRUMENT_COMMUTE: "RULE_TOPOLOGY_DISTINCT_INSTRUMENT_COMMUTE",
  DISTINCT_STAFF_COMMUTE: "RULE_TOPOLOGY_DISTINCT_STAFF_COMMUTE",
  DELETE_DELETE_NOOP: "RULE_TOPOLOGY_DELETE_DELETE_NOOP",
  INDEPENDENT_METADATA: "RULE_TOPOLOGY_INDEPENDENT_METADATA",
  DISJOINT_REORDER: "RULE_TOPOLOGY_DISJOINT_REORDER",
  KNOWN_LINEAGE_REMAP: "RULE_TOPOLOGY_KNOWN_LINEAGE_REMAP",
  REMOVE_WITH_NOTE_EDITS_MANUAL: "RULE_TOPOLOGY_REMOVE_WITH_NOTE_EDITS_MANUAL",
  REORDER_SAME_RANGE_MANUAL: "RULE_TOPOLOGY_REORDER_SAME_RANGE_MANUAL",
  INCOMPATIBLE_OWNERSHIP_MANUAL: "RULE_TOPOLOGY_INCOMPATIBLE_OWNERSHIP_MANUAL",
  MISSING_CUE_ENDPOINT_MANUAL: "RULE_TOPOLOGY_MISSING_CUE_ENDPOINT_MANUAL",
  AMBIGUOUS_LINEAGE_MANUAL: "RULE_TOPOLOGY_AMBIGUOUS_LINEAGE_MANUAL",
  CYCLIC_DEPENDENCY_MANUAL: "RULE_TOPOLOGY_CYCLIC_DEPENDENCY_MANUAL",
  OVERLAP_MANUAL: "RULE_TOPOLOGY_OVERLAP_MANUAL",
} as const);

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

function isReorderScope(scope: string): boolean {
  return scope === "instrumentReorder" || scope === "staffReorder";
}

export function evaluateTopologyMerge(input: {
  head: StructuralTopologyOperationDescriptor;
  incoming: StructuralTopologyOperationDescriptor;
  lineage: AnchorLineageGraph;
  deletedAnchorIds?: ReadonlySet<string>;
  dependencyNodeIds?: readonly string[];
  dependencyEdges?: readonly AnchorLineageEdge[];
  editedEntityIds?: ReadonlySet<string>;
}): StructuralTopologyMergeEvaluation {
  const { head, incoming, lineage } = input;

  if (detectAmbiguousAnchorLineage(lineage).length > 0) {
    return evaluation(
      TOPOLOGY_MERGE_RULE_IDS.AMBIGUOUS_LINEAGE_MANUAL,
      "manual",
      "manualReview",
      "Ambiguous anchor lineage requires manual review",
      { requiresManual: true, createsRevision: false }
    );
  }

  const dependencyNodeIds =
    input.dependencyNodeIds ??
    [...new Set([head.anchorId, incoming.anchorId, head.stableEntityId, incoming.stableEntityId])];
  const dependencyEdges = input.dependencyEdges ?? [];
  if (detectCyclicTopologyDependency(dependencyEdges, dependencyNodeIds)) {
    return evaluation(
      TOPOLOGY_MERGE_RULE_IDS.CYCLIC_DEPENDENCY_MANUAL,
      "topology",
      "manualReview",
      "Cyclic topology dependency requires manual review",
      { requiresManual: true, createsRevision: false }
    );
  }

  if (
    incoming.relationEndpointId &&
    input.deletedAnchorIds?.has(incoming.relationEndpointId)
  ) {
    return evaluation(
      TOPOLOGY_MERGE_RULE_IDS.MISSING_CUE_ENDPOINT_MANUAL,
      "manual",
      "manualReview",
      "Cue or relation endpoint no longer exists",
      { requiresManual: true, createsRevision: false }
    );
  }

  if (
    (head.scope === "instrumentRemove" || head.scope === "staffRemove") &&
    input.editedEntityIds?.has(head.stableEntityId)
  ) {
    return evaluation(
      TOPOLOGY_MERGE_RULE_IDS.REMOVE_WITH_NOTE_EDITS_MANUAL,
      "topology",
      "manualReview",
      "Remove instrument/staff while concurrent note edits exist requires manual review",
      { requiresManual: true, createsRevision: false }
    );
  }

  if (
    isReorderScope(head.scope) &&
    isReorderScope(incoming.scope) &&
    head.orderingKey &&
    incoming.orderingKey &&
    head.orderingKey === incoming.orderingKey
  ) {
    return evaluation(
      TOPOLOGY_MERGE_RULE_IDS.REORDER_SAME_RANGE_MANUAL,
      "orderSensitive",
      "manualReview",
      "Reorder on the same topology range requires manual review",
      { requiresManual: true, createsRevision: false }
    );
  }

  if (
    head.instrumentId &&
    incoming.instrumentId &&
    head.instrumentId === incoming.instrumentId &&
    head.staffId &&
    incoming.staffId &&
    head.staffId !== incoming.staffId &&
    head.scope !== incoming.scope
  ) {
    return evaluation(
      TOPOLOGY_MERGE_RULE_IDS.INCOMPATIBLE_OWNERSHIP_MANUAL,
      "topology",
      "manualReview",
      "Incompatible instrument/staff ownership requires manual review",
      { requiresManual: true, createsRevision: false }
    );
  }

  if (
    head.mutation === "delete" &&
    incoming.mutation === "delete" &&
    head.stableEntityId === incoming.stableEntityId
  ) {
    return evaluation(
      TOPOLOGY_MERGE_RULE_IDS.DELETE_DELETE_NOOP,
      "deleteDelete",
      "noop",
      "Delete/delete on the same stable topology entity coalesces",
      { createsRevision: false }
    );
  }

  if (
    head.instrumentId &&
    incoming.instrumentId &&
    head.instrumentId !== incoming.instrumentId
  ) {
    return evaluation(
      TOPOLOGY_MERGE_RULE_IDS.DISTINCT_INSTRUMENT_COMMUTE,
      "commutative",
      "applyIncoming",
      "Changes on distinct instruments commute"
    );
  }

  if (head.staffId && incoming.staffId && head.staffId !== incoming.staffId) {
    return evaluation(
      TOPOLOGY_MERGE_RULE_IDS.DISTINCT_STAFF_COMMUTE,
      "commutative",
      "applyIncoming",
      "Changes on distinct staves commute"
    );
  }

  const remap = remapAnchorId({ graph: lineage, sourceAnchorId: incoming.anchorId });
  if (remap.ok && head.anchorId === remap.targetAnchorId) {
    return evaluation(
      TOPOLOGY_MERGE_RULE_IDS.KNOWN_LINEAGE_REMAP,
      "superseding",
      "transform",
      "Incoming topology anchor remaps through known lineage",
      { createsRevision: true }
    );
  }

  if (
    head.scope !== incoming.scope &&
    head.anchorId === incoming.anchorId &&
    head.valueFingerprint !== incoming.valueFingerprint
  ) {
    return evaluation(
      TOPOLOGY_MERGE_RULE_IDS.INDEPENDENT_METADATA,
      "commutative",
      "applyIncoming",
      "Independent topology metadata changes commute"
    );
  }

  if (
    isReorderScope(head.scope) &&
    isReorderScope(incoming.scope) &&
    head.orderingKey &&
    incoming.orderingKey &&
    head.orderingKey !== incoming.orderingKey
  ) {
    return evaluation(
      TOPOLOGY_MERGE_RULE_IDS.DISJOINT_REORDER,
      "commutative",
      "applyIncoming",
      "Disjoint topology reorder ranges with stable normalization commute"
    );
  }

  if (head.stableEntityId !== incoming.stableEntityId) {
    return evaluation(
      TOPOLOGY_MERGE_RULE_IDS.DISTINCT_INSTRUMENT_COMMUTE,
      "independent",
      "applyIncoming",
      "Disjoint topology entities commute"
    );
  }

  return evaluation(
    TOPOLOGY_MERGE_RULE_IDS.OVERLAP_MANUAL,
    "manual",
    "manualReview",
    "Topology overlap requires manual review",
    { requiresManual: true, createsRevision: false }
  );
}

export function evaluateStructuralTopologyMerge(input: {
  head: StructuralTopologyOperationDescriptor;
  incoming: StructuralTopologyOperationDescriptor;
  lineage: AnchorLineageGraph;
  editedChildMeasureIds?: ReadonlySet<string>;
  deletedAnchorIds?: ReadonlySet<string>;
  topologyDependencyNodeIds?: readonly string[];
  topologyDependencyEdges?: readonly AnchorLineageEdge[];
}): StructuralTopologyMergeEvaluation {
  if (input.head.layer === "topology" || input.incoming.layer === "topology") {
    return evaluateTopologyMerge({
      head: input.head,
      incoming: input.incoming,
      lineage: input.lineage,
      deletedAnchorIds: input.deletedAnchorIds,
      dependencyNodeIds: input.topologyDependencyNodeIds,
      dependencyEdges: input.topologyDependencyEdges,
      editedEntityIds: input.editedChildMeasureIds,
    });
  }
  return evaluateStructuralMerge({
    head: input.head,
    incoming: input.incoming,
    lineage: input.lineage,
    editedChildMeasureIds: input.editedChildMeasureIds,
    deletedAnchorIds: input.deletedAnchorIds,
  });
}
