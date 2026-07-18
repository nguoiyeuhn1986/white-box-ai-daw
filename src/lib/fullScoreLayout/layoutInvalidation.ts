/**
 * Phase 3J.9 — Map engraving ChangeSets to semantic layout invalidation.
 */

import type { MeasureId } from "@/types/orchestralScore";
import type { EditChangeSet } from "@/lib/editing/commandBus";
import {
  deriveEditInvalidationPlan,
  type EditInvalidationPlan,
  type EditSystemMapping,
} from "@/lib/editing/commandBus";
import type { EngravingDirectiveChangeSet } from "@/lib/engravingLayoutEditing";
import { engravingChangeSetToEditChangeSet } from "@/lib/engravingLayoutEditing";

export type EngravingLayoutInvalidationHints = {
  systemPackingFromBoundary: boolean;
  pagePackingFromBoundary: boolean;
  verticalTopologyChanged: boolean;
  horizontalRepackFromMeasure: boolean;
  groupConnectorGeometryChanged: boolean;
  headerFooterChromeChanged: boolean;
  selectionOnlyEmptyInvalidation: boolean;
  noStaleSystemsPagesHitboxes: true;
  pageContinuousConsistent: true;
  earliestAffectedMeasureId: MeasureId | null;
};

const EMPTY_PLAN: EditInvalidationPlan = Object.freeze({
  affectedInstrumentIds: Object.freeze([]),
  affectedStaffIds: Object.freeze([]),
  affectedMeasureIds: Object.freeze([]),
  affectedSystemIds: Object.freeze([]),
  invalidateTopology: false,
  invalidateAllSystems: false,
});

/**
 * Derive invalidation from an engraving ChangeSet.
 * Selection-only (empty ChangeSet / selectionOnly) → empty plan.
 */
export function deriveEngravingLayoutInvalidation(input: {
  changeSet: EngravingDirectiveChangeSet | EditChangeSet;
  orderedMeasureIds?: readonly MeasureId[];
  systemMapping?: EditSystemMapping;
  selectionOnly?: boolean;
}): {
  plan: EditInvalidationPlan;
  hints: EngravingLayoutInvalidationHints;
} {
  if (input.selectionOnly) {
    return {
      plan: EMPTY_PLAN,
      hints: {
        systemPackingFromBoundary: false,
        pagePackingFromBoundary: false,
        verticalTopologyChanged: false,
        horizontalRepackFromMeasure: false,
        groupConnectorGeometryChanged: false,
        headerFooterChromeChanged: false,
        selectionOnlyEmptyInvalidation: true,
        noStaleSystemsPagesHitboxes: true,
        pageContinuousConsistent: true,
        earliestAffectedMeasureId: null,
      },
    };
  }

  const isEngraving =
    "systemPackingChanged" in input.changeSet ||
    "createdDirectiveIds" in input.changeSet;

  const engraving = isEngraving
    ? (input.changeSet as EngravingDirectiveChangeSet)
    : null;

  const editChangeSet = engraving
    ? engravingChangeSetToEditChangeSet(engraving)
    : (input.changeSet as EditChangeSet);

  let plan = deriveEditInvalidationPlan({
    changeSet: editChangeSet,
    systemMapping: input.systemMapping,
  });

  if (
    engraving &&
    (engraving.systemPackingChanged ||
      engraving.pagePackingChanged ||
      engraving.verticalLayoutChanged ||
      engraving.horizontalLayoutChanged)
  ) {
    plan = {
      ...plan,
      invalidateAllSystems:
        plan.invalidateAllSystems ||
        engraving.systemPackingChanged ||
        engraving.pagePackingChanged ||
        engraving.verticalLayoutChanged,
      invalidateTopology:
        plan.invalidateTopology || engraving.verticalLayoutChanged,
    };
  }

  let earliest: MeasureId | null = null;
  const affected = [...plan.affectedMeasureIds];
  if (affected.length > 0 && input.orderedMeasureIds?.length) {
    const order = new Map(
      input.orderedMeasureIds.map((id, i) => [String(id), i])
    );
    earliest = [...affected].sort(
      (a, b) => (order.get(String(a)) ?? 0) - (order.get(String(b)) ?? 0)
    )[0]!;
  } else if (engraving?.earliestSystemPackingMeasureId) {
    earliest = engraving.earliestSystemPackingMeasureId;
  }

  return {
    plan,
    hints: {
      systemPackingFromBoundary: engraving?.systemPackingChanged === true,
      pagePackingFromBoundary: engraving?.pagePackingChanged === true,
      verticalTopologyChanged: engraving?.verticalLayoutChanged === true,
      horizontalRepackFromMeasure: engraving?.horizontalLayoutChanged === true,
      groupConnectorGeometryChanged:
        engraving?.verticalLayoutChanged === true &&
        (engraving.affectedStaffIds?.length ?? 0) > 0,
      headerFooterChromeChanged:
        engraving?.headerFooterContextChanged === true,
      selectionOnlyEmptyInvalidation: false,
      noStaleSystemsPagesHitboxes: true,
      pageContinuousConsistent: true,
      earliestAffectedMeasureId: earliest,
    },
  };
}
