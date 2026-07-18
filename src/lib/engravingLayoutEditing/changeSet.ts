/**
 * Phase 3J.1–3J.2 — Engraving directive ChangeSet helpers (pure).
 */

import { dedupeSortIds } from "@/lib/editing/commandBus";
import type {
  EngravingDirectiveId,
  InstrumentId,
  LayoutProfileId,
  MeasureId,
  StaffId,
} from "@/types/orchestralScore";
import type { EngravingDirectiveChangeSet } from "./types";

export type EngravingDirectiveChangeSetInput = {
  createdDirectiveIds?: readonly EngravingDirectiveId[];
  updatedDirectiveIds?: readonly EngravingDirectiveId[];
  removedDirectiveIds?: readonly EngravingDirectiveId[];
  affectedLayoutProfileIds?: readonly LayoutProfileId[];
  affectedMeasureIds?: readonly MeasureId[];
  affectedInstrumentIds?: readonly InstrumentId[];
  affectedStaffIds?: readonly StaffId[];
  affectedFamilyIds?: readonly string[];
  earliestSystemPackingMeasureId?: MeasureId | null;
  horizontalLayoutChanged?: boolean;
  verticalLayoutChanged?: boolean;
  systemPackingChanged?: boolean;
  pagePackingChanged?: boolean;
  continuousSystemPlanChanged?: boolean;
  viewportAnchorRevalidationRequired?: boolean;
  headerFooterContextChanged?: boolean;
  partLayoutContextChanged?: boolean;
};

export function createEmptyEngravingChangeSet(): EngravingDirectiveChangeSet {
  return Object.freeze({
    createdDirectiveIds: Object.freeze([]) as readonly EngravingDirectiveId[],
    updatedDirectiveIds: Object.freeze([]) as readonly EngravingDirectiveId[],
    removedDirectiveIds: Object.freeze([]) as readonly EngravingDirectiveId[],
    affectedLayoutProfileIds: Object.freeze([]) as readonly LayoutProfileId[],
    affectedMeasureIds: Object.freeze([]) as readonly MeasureId[],
    affectedInstrumentIds: Object.freeze([]) as readonly InstrumentId[],
    affectedStaffIds: Object.freeze([]) as readonly StaffId[],
    affectedFamilyIds: Object.freeze([]) as readonly string[],
    earliestSystemPackingMeasureId: null,
    horizontalLayoutChanged: false,
    verticalLayoutChanged: false,
    systemPackingChanged: false,
    pagePackingChanged: false,
    continuousSystemPlanChanged: false,
    viewportAnchorRevalidationRequired: false,
    headerFooterContextChanged: false,
    partLayoutContextChanged: false,
  });
}

export function normalizeEngravingChangeSet(
  input: EngravingDirectiveChangeSetInput = {}
): EngravingDirectiveChangeSet {
  return Object.freeze({
    createdDirectiveIds: Object.freeze(
      dedupeSortIds(input.createdDirectiveIds ?? [])
    ) as readonly EngravingDirectiveId[],
    updatedDirectiveIds: Object.freeze(
      dedupeSortIds(input.updatedDirectiveIds ?? [])
    ) as readonly EngravingDirectiveId[],
    removedDirectiveIds: Object.freeze(
      dedupeSortIds(input.removedDirectiveIds ?? [])
    ) as readonly EngravingDirectiveId[],
    affectedLayoutProfileIds: Object.freeze(
      dedupeSortIds(input.affectedLayoutProfileIds ?? [])
    ) as readonly LayoutProfileId[],
    affectedMeasureIds: Object.freeze(
      dedupeSortIds(input.affectedMeasureIds ?? [])
    ) as readonly MeasureId[],
    affectedInstrumentIds: Object.freeze(
      dedupeSortIds(input.affectedInstrumentIds ?? [])
    ) as readonly InstrumentId[],
    affectedStaffIds: Object.freeze(
      dedupeSortIds(input.affectedStaffIds ?? [])
    ) as readonly StaffId[],
    affectedFamilyIds: Object.freeze(
      dedupeSortIds(input.affectedFamilyIds ?? [])
    ),
    earliestSystemPackingMeasureId:
      input.earliestSystemPackingMeasureId ?? null,
    horizontalLayoutChanged: input.horizontalLayoutChanged === true,
    verticalLayoutChanged: input.verticalLayoutChanged === true,
    systemPackingChanged: input.systemPackingChanged === true,
    pagePackingChanged: input.pagePackingChanged === true,
    continuousSystemPlanChanged: input.continuousSystemPlanChanged === true,
    viewportAnchorRevalidationRequired:
      input.viewportAnchorRevalidationRequired === true,
    headerFooterContextChanged: input.headerFooterContextChanged === true,
    partLayoutContextChanged: input.partLayoutContextChanged === true,
  });
}
