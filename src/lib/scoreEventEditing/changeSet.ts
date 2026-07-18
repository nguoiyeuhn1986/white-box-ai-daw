/**
 * Phase 3I.1 — Score-event ChangeSet helpers (pure).
 */

import { dedupeSortIds } from "@/lib/editing/commandBus";
import type {
  InstrumentId,
  MeasureId,
  ScoreEventId,
  StaffId,
} from "@/types/orchestralScore";
import type { ScoreEventChangeSet, ScoreEventFamily } from "./types";

export type ScoreEventChangeSetInput = {
  createdEventIds?: readonly ScoreEventId[];
  updatedEventIds?: readonly ScoreEventId[];
  removedEventIds?: readonly ScoreEventId[];
  affectedMeasureIds?: readonly MeasureId[];
  affectedInstrumentIds?: readonly InstrumentId[];
  affectedStaffIds?: readonly StaffId[];
  eventFamiliesChanged?: readonly ScoreEventFamily[];
  effectiveContextChanged?: boolean;
  measureDurationContextChanged?: boolean;
  systemStartSignatureChanged?: boolean;
  spacingLayoutContextChanged?: boolean;
  navigationMetadataChanged?: boolean;
};

const FAMILY_ORDER: readonly ScoreEventFamily[] = Object.freeze([
  "tempo",
  "tempoTransition",
  "keySignature",
  "timeSignature",
  "clef",
  "rehearsalMark",
  "navigationMark",
  "scoreAnnotation",
  "staffMeterContext",
  "barNumberPolicy",
]);

function normalizeFamilies(
  families: readonly ScoreEventFamily[]
): readonly ScoreEventFamily[] {
  const seen = new Set<ScoreEventFamily>();
  const out: ScoreEventFamily[] = [];
  for (const family of FAMILY_ORDER) {
    if (families.includes(family) && !seen.has(family)) {
      seen.add(family);
      out.push(family);
    }
  }
  for (const family of families) {
    if (!seen.has(family)) {
      seen.add(family);
      out.push(family);
    }
  }
  return Object.freeze(out);
}

export function createEmptyScoreEventChangeSet(): ScoreEventChangeSet {
  return Object.freeze({
    createdEventIds: Object.freeze([]) as readonly ScoreEventId[],
    updatedEventIds: Object.freeze([]) as readonly ScoreEventId[],
    removedEventIds: Object.freeze([]) as readonly ScoreEventId[],
    affectedMeasureIds: Object.freeze([]) as readonly MeasureId[],
    affectedInstrumentIds: Object.freeze([]) as readonly InstrumentId[],
    affectedStaffIds: Object.freeze([]) as readonly StaffId[],
    eventFamiliesChanged: Object.freeze([]) as readonly ScoreEventFamily[],
    effectiveContextChanged: false,
    measureDurationContextChanged: false,
    systemStartSignatureChanged: false,
    spacingLayoutContextChanged: false,
    navigationMetadataChanged: false,
  });
}

export function normalizeScoreEventChangeSet(
  input: ScoreEventChangeSetInput = {}
): ScoreEventChangeSet {
  return Object.freeze({
    createdEventIds: dedupeSortIds(input.createdEventIds ?? []),
    updatedEventIds: dedupeSortIds(input.updatedEventIds ?? []),
    removedEventIds: dedupeSortIds(input.removedEventIds ?? []),
    affectedMeasureIds: dedupeSortIds(input.affectedMeasureIds ?? []),
    affectedInstrumentIds: dedupeSortIds(input.affectedInstrumentIds ?? []),
    affectedStaffIds: dedupeSortIds(input.affectedStaffIds ?? []),
    eventFamiliesChanged: normalizeFamilies(input.eventFamiliesChanged ?? []),
    effectiveContextChanged: input.effectiveContextChanged === true,
    measureDurationContextChanged:
      input.measureDurationContextChanged === true,
    systemStartSignatureChanged: input.systemStartSignatureChanged === true,
    spacingLayoutContextChanged: input.spacingLayoutContextChanged === true,
    navigationMetadataChanged: input.navigationMetadataChanged === true,
  });
}
