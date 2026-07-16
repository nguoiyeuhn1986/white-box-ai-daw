/**
 * Phase 3F.9 — Enable/disable Full Score structural measure commands.
 * Clipboard state is irrelevant. Current Part structural mutation stays off.
 */

import type {
  FullScoreCaretState,
  FullScoreSelectionState,
} from "@/lib/fullScoreInteraction/types";
import type { ScoreTimeline } from "@/types/scoreTimeline";
import type { Rational } from "@/types/scorePosition";
import {
  resolveActiveStructuralMeasureId,
  resolveStructuralMeasureContext,
  resolveStructuralMeasureRangeContext,
} from "./resolveStructuralMeasureContext";

export type FullScoreStructuralCommandState = {
  enabled: boolean;
  tooltip: string;
  disabledReason?: string;
  /** True when delete would remove note content and needs explicit confirmation. */
  requiresDestructiveConfirmation?: boolean;
};

export type FullScoreStructuralCommandAvailability = {
  insertBefore: FullScoreStructuralCommandState;
  insertAfter: FullScoreStructuralCommandState;
  deleteMeasure: FullScoreStructuralCommandState;
  splitAtCaret: FullScoreStructuralCommandState;
  joinWithNext: FullScoreStructuralCommandState;
  insertRange: FullScoreStructuralCommandState;
  deleteRange: FullScoreStructuralCommandState;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
  activeMeasureId: string | null;
};

function disabled(
  tooltip: string,
  reason: string,
  extra?: Partial<FullScoreStructuralCommandState>
): FullScoreStructuralCommandState {
  return { enabled: false, tooltip, disabledReason: reason, ...extra };
}

function enabled(
  tooltip: string,
  extra?: Partial<FullScoreStructuralCommandState>
): FullScoreStructuralCommandState {
  return { enabled: true, tooltip, ...extra };
}

function isInteriorSplitPosition(
  position: Rational | null | undefined
): boolean {
  if (!position) return false;
  if (position.numerator <= 0) return false;
  // Non-zero offset inside the measure (denominator > 0 assumed).
  return position.numerator > 0 && position.denominator > 0;
}

export function resolveFullScoreStructuralCommands(input: {
  layoutMode: "part" | "full" | string | undefined;
  selection: FullScoreSelectionState;
  caret: FullScoreCaretState | null | undefined;
  timeline: ScoreTimeline | null | undefined;
  scoreEditorFocused: boolean;
  textOrInspectorFocused?: boolean;
  /** Measure has canonical non-rest content (from analysis). */
  activeMeasureHasContent?: boolean;
  /** Range has canonical content. */
  rangeHasContent?: boolean;
  /** UI confirmed destructive delete for contentful measures. */
  destructiveDeleteConfirmed?: boolean;
}): FullScoreStructuralCommandAvailability {
  const insertBeforeTip = "Insert measure before";
  const insertAfterTip = "Insert measure after";
  const deleteTip = "Delete measure";
  const splitTip = "Split measure at caret";
  const joinTip = "Join with next measure";
  const insertRangeTip = "Insert measure range";
  const deleteRangeTip = "Delete measure range";

  if (input.layoutMode !== "full") {
    const reason = "Full Score structural editing only";
    return {
      insertBefore: disabled(insertBeforeTip, reason),
      insertAfter: disabled(insertAfterTip, reason),
      deleteMeasure: disabled(deleteTip, reason),
      splitAtCaret: disabled(splitTip, reason),
      joinWithNext: disabled(joinTip, reason),
      insertRange: disabled(insertRangeTip, reason),
      deleteRange: disabled(deleteRangeTip, reason),
      anyEnabled: false,
      shortcutsEnabled: false,
      activeMeasureId: null,
    };
  }

  if (input.textOrInspectorFocused) {
    const reason = "Editor text field focused";
    return {
      insertBefore: disabled(insertBeforeTip, reason),
      insertAfter: disabled(insertAfterTip, reason),
      deleteMeasure: disabled(deleteTip, reason),
      splitAtCaret: disabled(splitTip, reason),
      joinWithNext: disabled(joinTip, reason),
      insertRange: disabled(insertRangeTip, reason),
      deleteRange: disabled(deleteRangeTip, reason),
      anyEnabled: false,
      shortcutsEnabled: false,
      activeMeasureId: null,
    };
  }

  const measureId = resolveActiveStructuralMeasureId({
    caret: input.caret,
    selection: input.selection,
    timeline: input.timeline,
  });
  const ctx = resolveStructuralMeasureContext({
    measureId,
    timeline: input.timeline,
  });
  const rangeCtx = resolveStructuralMeasureRangeContext({
    caret: input.caret,
    selection: input.selection,
    timeline: input.timeline,
  });

  if (!ctx) {
    const reason = "Select a measure or place the caret";
    return {
      insertBefore: disabled(insertBeforeTip, reason),
      insertAfter: disabled(insertAfterTip, reason),
      deleteMeasure: disabled(deleteTip, reason),
      splitAtCaret: disabled(splitTip, reason),
      joinWithNext: disabled(joinTip, reason),
      insertRange: disabled(insertRangeTip, reason),
      deleteRange: disabled(deleteRangeTip, reason),
      anyEnabled: false,
      shortcutsEnabled: false,
      activeMeasureId: null,
    };
  }

  const insertBefore = enabled(insertBeforeTip);
  const insertAfter = enabled(insertAfterTip);
  const insertRange = enabled(insertRangeTip);

  const hasContent = Boolean(input.activeMeasureHasContent);
  let deleteMeasure: FullScoreStructuralCommandState;
  if (ctx.orderedMeasureIds.length <= 1) {
    deleteMeasure = disabled(deleteTip, "Cannot delete the last measure");
  } else if (hasContent && !input.destructiveDeleteConfirmed) {
    deleteMeasure = disabled(
      deleteTip,
      "Confirm delete with contents",
      { requiresDestructiveConfirmation: true }
    );
  } else {
    deleteMeasure = enabled(deleteTip, {
      requiresDestructiveConfirmation: hasContent,
    });
  }

  const splitOk =
    input.caret &&
    String(input.caret.measureId) === String(ctx.measureId) &&
    isInteriorSplitPosition(input.caret.position);
  const splitAtCaret = splitOk
    ? enabled(splitTip)
    : disabled(splitTip, "Place caret at a valid interior Rational position");

  const joinWithNext = ctx.nextMeasureId
    ? enabled(joinTip)
    : disabled(joinTip, "No adjacent next measure");

  const rangeHasContent = Boolean(input.rangeHasContent);
  let deleteRange: FullScoreStructuralCommandState;
  if (!rangeCtx || rangeCtx.measureIds.length < 1) {
    deleteRange = disabled(deleteRangeTip, "Select a measure range");
  } else if (
    rangeCtx.measureIds.length >= ctx.orderedMeasureIds.length
  ) {
    deleteRange = disabled(deleteRangeTip, "Cannot delete all measures");
  } else if (rangeHasContent && !input.destructiveDeleteConfirmed) {
    deleteRange = disabled(deleteRangeTip, "Confirm delete with contents", {
      requiresDestructiveConfirmation: true,
    });
  } else {
    deleteRange = enabled(deleteRangeTip, {
      requiresDestructiveConfirmation: rangeHasContent,
    });
  }

  const anyEnabled =
    insertBefore.enabled ||
    insertAfter.enabled ||
    deleteMeasure.enabled ||
    splitAtCaret.enabled ||
    joinWithNext.enabled ||
    insertRange.enabled ||
    deleteRange.enabled;

  return {
    insertBefore,
    insertAfter,
    deleteMeasure,
    splitAtCaret,
    joinWithNext,
    insertRange,
    deleteRange,
    anyEnabled,
    shortcutsEnabled: anyEnabled && input.scoreEditorFocused,
    activeMeasureId: String(ctx.measureId),
  };
}
