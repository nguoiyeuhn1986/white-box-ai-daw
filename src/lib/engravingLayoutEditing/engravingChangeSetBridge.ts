/**
 * Phase 3J.2 — Project EngravingDirectiveChangeSet onto EditChangeSet.
 * Layout-only: never reports note mutations.
 */

import {
  normalizeEditChangeSet,
  type EditChangeSet,
} from "@/lib/editing/commandBus";
import type { EngravingDirectiveChangeSet } from "./types";

export function engravingChangeSetToEditChangeSet(
  changeSet: EngravingDirectiveChangeSet
): EditChangeSet {
  return normalizeEditChangeSet({
    measureIds: changeSet.affectedMeasureIds,
    instrumentIds: changeSet.affectedInstrumentIds,
    staffIds: changeSet.affectedStaffIds,
    engravingMarkIds: [
      ...changeSet.createdDirectiveIds,
      ...changeSet.updatedDirectiveIds,
      ...changeSet.removedDirectiveIds,
    ].map(String),
    noteIds: [],
    structuralChange: false,
  });
}
