/**
 * Phase 3I.2 — Project ScoreEventChangeSet onto EditChangeSet.
 */

import {
  normalizeEditChangeSet,
  type EditChangeSet,
} from "@/lib/editing/commandBus";
import type { ScoreEventChangeSet } from "./types";

export function scoreEventChangeSetToEditChangeSet(
  changeSet: ScoreEventChangeSet
): EditChangeSet {
  return normalizeEditChangeSet({
    measureIds: changeSet.affectedMeasureIds,
    instrumentIds: changeSet.affectedInstrumentIds,
    staffIds: changeSet.affectedStaffIds,
    engravingMarkIds: [
      ...changeSet.createdEventIds,
      ...changeSet.updatedEventIds,
      ...changeSet.removedEventIds,
    ].map(String),
    structuralChange: changeSet.measureDurationContextChanged,
  });
}
