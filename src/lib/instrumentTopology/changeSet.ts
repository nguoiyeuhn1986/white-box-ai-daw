/**
 * Phase 3H.1 — Topology ChangeSet helpers (pure).
 */

import { dedupeSortIds } from "@/lib/editing/commandBus";
import type { InstrumentId, StaffId } from "@/types/orchestralScore";
import type { TopologyChangeSet } from "./types";

export type TopologyChangeSetInput = {
  createdInstrumentIds?: readonly InstrumentId[];
  removedInstrumentIds?: readonly InstrumentId[];
  reorderedInstrumentIds?: readonly InstrumentId[];
  createdStaffIds?: readonly StaffId[];
  removedStaffIds?: readonly StaffId[];
  reorderedStaffIds?: readonly StaffId[];
  affectedFamilyIds?: readonly string[];
};

export function createEmptyTopologyChangeSet(): TopologyChangeSet {
  return Object.freeze({
    createdInstrumentIds: Object.freeze([]) as readonly InstrumentId[],
    removedInstrumentIds: Object.freeze([]) as readonly InstrumentId[],
    reorderedInstrumentIds: Object.freeze([]) as readonly InstrumentId[],
    createdStaffIds: Object.freeze([]) as readonly StaffId[],
    removedStaffIds: Object.freeze([]) as readonly StaffId[],
    reorderedStaffIds: Object.freeze([]) as readonly StaffId[],
    affectedFamilyIds: Object.freeze([]) as readonly string[],
    topologyChanged: true as const,
  });
}

export function normalizeTopologyChangeSet(
  input: TopologyChangeSetInput = {}
): TopologyChangeSet {
  return Object.freeze({
    createdInstrumentIds: dedupeSortIds(input.createdInstrumentIds ?? []),
    removedInstrumentIds: dedupeSortIds(input.removedInstrumentIds ?? []),
    reorderedInstrumentIds: dedupeSortIds(input.reorderedInstrumentIds ?? []),
    createdStaffIds: dedupeSortIds(input.createdStaffIds ?? []),
    removedStaffIds: dedupeSortIds(input.removedStaffIds ?? []),
    reorderedStaffIds: dedupeSortIds(input.reorderedStaffIds ?? []),
    affectedFamilyIds: dedupeSortIds(input.affectedFamilyIds ?? []),
    topologyChanged: true as const,
  });
}
