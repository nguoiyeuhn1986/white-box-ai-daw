/**
 * Phase 3H.2 / 4.9 — Project TopologyChangeSet onto shared EditChangeSet.
 */

import {
  normalizeEditChangeSet,
  type EditChangeSet,
} from "@/lib/editing/commandBus";
import {
  hasOrchestralSemanticsInvalidation,
} from "./changeSet";
import type { TopologyChangeSet } from "./types";

export function topologyChangeSetToEditChangeSet(
  topology: TopologyChangeSet
): EditChangeSet {
  const geometry = topology.invalidation?.scoreGeometryChanged === true;
  const semantics = hasOrchestralSemanticsInvalidation(topology.invalidation);
  return normalizeEditChangeSet({
    noteIds: [],
    instrumentIds: [
      ...topology.createdInstrumentIds,
      ...topology.removedInstrumentIds,
      ...topology.reorderedInstrumentIds,
      ...((topology.affectedTranspositionPolicyInstrumentIds ??
        []) as import("@/types/orchestralScore").InstrumentId[]),
    ],
    staffIds: [
      ...topology.createdStaffIds,
      ...topology.removedStaffIds,
      ...topology.reorderedStaffIds,
    ],
    measureIds: [],
    relationIds: [
      ...(topology.affectedInstrumentChangeIds ?? []),
      ...(topology.affectedDivisiStructureIds ?? []),
      ...(topology.affectedCueDirectiveIds ?? []),
      ...(topology.affectedPartDefinitionIds ?? []),
      ...(topology.affectedCondensingGroupIds ?? []),
      ...(topology.affectedPercussionMapIds ?? []),
    ],
    engravingMarkIds: [],
    structuralChange: geometry || semantics || topology.topologyChanged,
    orchestralSemantics: topology.invalidation
      ? { ...topology.invalidation }
      : undefined,
  });
}
