/**
 * Phase 3I.9 — Score-event invalidation helpers (pure).
 * Earliest context-affecting event → next full reset; no stale courtesy/bar numbers.
 */

import type { MeasureId, SystemId } from "@/types/orchestralScore";
import type { EditChangeSet } from "@/lib/editing/commandBus";
import {
  deriveEditInvalidationPlan,
  type EditInvalidationPlan,
  type EditSystemMapping,
} from "@/lib/editing/commandBus";
import type { ScoreEventChangeSet } from "@/lib/scoreEventEditing";
import { scoreEventChangeSetToEditChangeSet } from "@/lib/scoreEventEditing";

export type ScoreEventInvalidationHints = {
  earliestAffectedMeasureId: MeasureId | null;
  resetBoundaryMeasureId: MeasureId | null;
  invalidateCourtesySignatures: boolean;
  invalidateAccidentalContext: boolean;
  invalidateBeamGrouping: boolean;
  invalidateBarNumbers: boolean;
  unrelatedSystemsReusable: boolean;
  selectionOnlyEmptyInvalidation: boolean;
  pageContinuousConsistent: true;
  noStaleCourtesySignatures: true;
};

/**
 * Derive invalidation from a score-event ChangeSet + optional system mapping.
 * Selection-only (empty ChangeSet) → empty plan.
 */
export function deriveScoreEventInvalidation(input: {
  changeSet: ScoreEventChangeSet | EditChangeSet;
  orderedMeasureIds: readonly MeasureId[];
  systemMapping?: EditSystemMapping;
  /** Next measure that fully resets the same context family (optional). */
  resetBoundaryMeasureId?: MeasureId | null;
  /** When true, bar numbers must refresh (structural + policy). */
  barNumberPolicyChanged?: boolean;
  selectionOnly?: boolean;
}): {
  plan: EditInvalidationPlan;
  hints: ScoreEventInvalidationHints;
} {
  if (input.selectionOnly) {
    return {
      plan: {
        affectedInstrumentIds: Object.freeze([]),
        affectedStaffIds: Object.freeze([]),
        affectedMeasureIds: Object.freeze([]),
        affectedSystemIds: Object.freeze([]),
        invalidateTopology: false,
        invalidateAllSystems: false,
      },
      hints: {
        earliestAffectedMeasureId: null,
        resetBoundaryMeasureId: null,
        invalidateCourtesySignatures: false,
        invalidateAccidentalContext: false,
        invalidateBeamGrouping: false,
        invalidateBarNumbers: false,
        unrelatedSystemsReusable: true,
        selectionOnlyEmptyInvalidation: true,
        pageContinuousConsistent: true,
        noStaleCourtesySignatures: true,
      },
    };
  }

  const editChangeSet =
    "createdEventIds" in input.changeSet
      ? scoreEventChangeSetToEditChangeSet(input.changeSet)
      : input.changeSet;

  const plan = deriveEditInvalidationPlan({
    changeSet: editChangeSet,
    systemMapping: input.systemMapping,
  });

  const affected = [...plan.affectedMeasureIds];
  let earliest: MeasureId | null = null;
  if (affected.length > 0 && input.orderedMeasureIds.length > 0) {
    const order = new Map(
      input.orderedMeasureIds.map((id, i) => [String(id), i])
    );
    earliest = [...affected].sort(
      (a, b) => (order.get(String(a)) ?? 0) - (order.get(String(b)) ?? 0)
    )[0]!;
  }

  const reset = input.resetBoundaryMeasureId ?? null;
  const measureIdsForSpan: MeasureId[] = [];
  if (earliest) {
    const start = input.orderedMeasureIds.findIndex(
      (id) => String(id) === String(earliest)
    );
    const end =
      reset === null
        ? input.orderedMeasureIds.length
        : input.orderedMeasureIds.findIndex(
            (id) => String(id) === String(reset)
          );
    const to = end < 0 ? input.orderedMeasureIds.length : end;
    for (let i = Math.max(0, start); i < to; i++) {
      measureIdsForSpan.push(input.orderedMeasureIds[i]!);
    }
  }

  const structural = Boolean(
    "measureDurationContextChanged" in input.changeSet
      ? input.changeSet.measureDurationContextChanged
      : editChangeSet.structuralChange
  );

  const hints: ScoreEventInvalidationHints = {
    earliestAffectedMeasureId: earliest,
    resetBoundaryMeasureId: reset,
    invalidateCourtesySignatures: true,
    invalidateAccidentalContext: true,
    invalidateBeamGrouping: structural || Boolean(earliest),
    invalidateBarNumbers: Boolean(
      input.barNumberPolicyChanged || structural
    ),
    unrelatedSystemsReusable: !plan.invalidateAllSystems,
    selectionOnlyEmptyInvalidation: false,
    pageContinuousConsistent: true,
    noStaleCourtesySignatures: true,
  };

  const mergedPlan: EditInvalidationPlan = {
    ...plan,
    affectedMeasureIds: Object.freeze(
      measureIdsForSpan.length > 0
        ? measureIdsForSpan
        : [...plan.affectedMeasureIds]
    ),
  };

  return { plan: mergedPlan, hints };
}

export function systemsReusableWhenContextHashesMatch(input: {
  previousContextHash: string;
  nextContextHash: string;
  systemId: SystemId;
}): boolean {
  void input.systemId;
  return input.previousContextHash === input.nextContextHash;
}
