/**
 * Phase 3H.2 — Project TopologyChangeSet onto shared EditChangeSet.
 */

import {
  normalizeEditChangeSet,
  type EditChangeSet,
} from "@/lib/editing/commandBus";
import type { TopologyChangeSet } from "./types";

export function topologyChangeSetToEditChangeSet(
  topology: TopologyChangeSet
): EditChangeSet {
  return normalizeEditChangeSet({
    noteIds: [],
    instrumentIds: [
      ...topology.createdInstrumentIds,
      ...topology.removedInstrumentIds,
      ...topology.reorderedInstrumentIds,
    ],
    staffIds: [
      ...topology.createdStaffIds,
      ...topology.removedStaffIds,
      ...topology.reorderedStaffIds,
    ],
    measureIds: [],
    relationIds: [],
    engravingMarkIds: [],
    structuralChange: true,
  });
}
