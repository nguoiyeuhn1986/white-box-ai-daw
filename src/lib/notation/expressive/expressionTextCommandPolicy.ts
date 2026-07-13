/**
 * Phase 2F.5E — Command availability for expression / technique text (Current Part).
 */

import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { ScoreLayoutMode } from "@/lib/scoreEditorViewStore";
import {
  SUPPORTED_EXPRESSION_TEXT_CATEGORIES,
  SUPPORTED_EXPRESSION_TEXT_STYLES,
  emptyExpressiveMarkState,
  type ExpressionTextCategory,
  type ExpressionTextStyle,
  type ExpressiveMarkState,
  type MarkPlacement,
} from "@/types/expressiveMarks";
import {
  findExpressionTextAtAnchor,
  resolveExpressionTextAnchorFromCaret,
  type ExpressionTextCaretAnchorInput,
} from "@/lib/notation/expressive/expressionTextCommands";

export type ExpressionTextCommandState = {
  enabled: boolean;
  tooltip: string;
  disabledReason?: string;
};

export type ExpressionTextCommandsAvailability = {
  add: Record<ExpressionTextCategory, ExpressionTextCommandState>;
  update: ExpressionTextCommandState;
  remove: ExpressionTextCommandState;
  placement: Record<MarkPlacement, ExpressionTextCommandState>;
  style: Record<ExpressionTextStyle, ExpressionTextCommandState>;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
  caretValid: boolean;
  hasExpressionTextAtCaret: boolean;
};

const ADD_TOOLTIP: Record<ExpressionTextCategory, string> = {
  expression: "Add expression text at caret",
  technique: "Add technique text at caret",
};
const UPDATE_TOOLTIP = "Edit selected expression text";
const REMOVE_TOOLTIP = "Remove selected expression text";
const PLACEMENT_TOOLTIPS: Record<MarkPlacement, string> = {
  auto: "Text placement: Auto",
  above: "Text placement: Above",
  below: "Text placement: Below",
};
const STYLE_TOOLTIPS: Record<ExpressionTextStyle, string> = {
  italic: "Text style: Italic",
  roman: "Text style: Roman",
  bold: "Text style: Bold",
};

export type ResolveExpressionTextCommandsInput = {
  layoutMode: ScoreLayoutMode;
  caret: ExpressionTextCaretAnchorInput;
  selectedExpressionTextId?: string | null;
  scoreEditorFocused: boolean;
  orchestralDocument?: OrchestralScoreDocument | null;
  expressiveMarks?: ExpressiveMarkState | null;
};

function disabled(tooltip: string, reason: string): ExpressionTextCommandState {
  return { enabled: false, tooltip, disabledReason: reason };
}

export function resolveExpressionTextCommands(
  input: ResolveExpressionTextCommandsInput
): ExpressionTextCommandsAvailability {
  const marks =
    input.expressiveMarks ??
    input.orchestralDocument?.expressiveMarks ??
    emptyExpressiveMarkState();

  const makeAllDisabled = (
    reason: string,
    caretValid = false,
    hasExpressionTextAtCaret = false
  ): ExpressionTextCommandsAvailability => {
    const add = {} as Record<ExpressionTextCategory, ExpressionTextCommandState>;
    for (const category of SUPPORTED_EXPRESSION_TEXT_CATEGORIES) {
      add[category] = disabled(ADD_TOOLTIP[category], reason);
    }
    const style = {} as Record<ExpressionTextStyle, ExpressionTextCommandState>;
    for (const s of SUPPORTED_EXPRESSION_TEXT_STYLES) {
      style[s] = disabled(STYLE_TOOLTIPS[s], reason);
    }
    return {
      add,
      update: disabled(UPDATE_TOOLTIP, reason),
      remove: disabled(REMOVE_TOOLTIP, reason),
      placement: {
        auto: disabled(PLACEMENT_TOOLTIPS.auto, reason),
        above: disabled(PLACEMENT_TOOLTIPS.above, reason),
        below: disabled(PLACEMENT_TOOLTIPS.below, reason),
      },
      style,
      anyEnabled: false,
      shortcutsEnabled: false,
      caretValid,
      hasExpressionTextAtCaret,
    };
  };

  if (input.layoutMode !== "part") {
    return makeAllDisabled("Not supported in read-only Full Score");
  }

  const { anchor, diagnostics } = resolveExpressionTextAnchorFromCaret(
    input.caret,
    input.orchestralDocument
  );
  const caretValid = anchor != null && diagnostics.length === 0;
  const atCaret = anchor ? findExpressionTextAtAnchor(marks, anchor) : null;
  const selected =
    input.selectedExpressionTextId != null
      ? marks.expressionTexts[String(input.selectedExpressionTextId)] ?? null
      : null;
  const target = selected ?? atCaret;
  const hasMark = target != null;

  if (!caretValid && !selected) {
    return makeAllDisabled(
      "Place the caret on a staff with a valid score position",
      false,
      false
    );
  }

  const add = {} as Record<ExpressionTextCategory, ExpressionTextCommandState>;
  for (const category of SUPPORTED_EXPRESSION_TEXT_CATEGORIES) {
    add[category] = caretValid
      ? { enabled: true, tooltip: ADD_TOOLTIP[category] }
      : disabled(ADD_TOOLTIP[category], "Caret position is invalid");
  }

  const update: ExpressionTextCommandState = hasMark
    ? { enabled: true, tooltip: UPDATE_TOOLTIP }
    : disabled(UPDATE_TOOLTIP, "No expression text selected");

  const remove: ExpressionTextCommandState = hasMark
    ? { enabled: true, tooltip: REMOVE_TOOLTIP }
    : disabled(REMOVE_TOOLTIP, "No expression text selected");

  const placementEnabled = hasMark;
  const placement: ExpressionTextCommandsAvailability["placement"] = {
    auto: placementEnabled
      ? { enabled: true, tooltip: PLACEMENT_TOOLTIPS.auto }
      : disabled(PLACEMENT_TOOLTIPS.auto, "No expression text selected"),
    above: placementEnabled
      ? { enabled: true, tooltip: PLACEMENT_TOOLTIPS.above }
      : disabled(PLACEMENT_TOOLTIPS.above, "No expression text selected"),
    below: placementEnabled
      ? { enabled: true, tooltip: PLACEMENT_TOOLTIPS.below }
      : disabled(PLACEMENT_TOOLTIPS.below, "No expression text selected"),
  };

  const style = {} as Record<ExpressionTextStyle, ExpressionTextCommandState>;
  for (const s of SUPPORTED_EXPRESSION_TEXT_STYLES) {
    style[s] = hasMark
      ? { enabled: true, tooltip: STYLE_TOOLTIPS[s] }
      : disabled(STYLE_TOOLTIPS[s], "No expression text selected");
  }

  const anyEnabled =
    Object.values(add).some((s) => s.enabled) ||
    update.enabled ||
    remove.enabled ||
    Object.values(placement).some((s) => s.enabled) ||
    Object.values(style).some((s) => s.enabled);

  return {
    add,
    update,
    remove,
    placement,
    style,
    anyEnabled,
    shortcutsEnabled: anyEnabled && input.scoreEditorFocused,
    caretValid,
    hasExpressionTextAtCaret: atCaret != null,
  };
}

export function listExpressionTextAddCommands(): {
  category: ExpressionTextCategory;
  label: string;
}[] {
  return [
    { category: "expression", label: "Add Expression Text…" },
    { category: "technique", label: "Add Technique Text…" },
  ];
}

export function listExpressionTextPlacementCommands(): {
  placement: MarkPlacement;
  label: string;
}[] {
  return [
    { placement: "auto", label: "Text Placement: Auto" },
    { placement: "above", label: "Text Placement: Above" },
    { placement: "below", label: "Text Placement: Below" },
  ];
}

export function listExpressionTextStyleCommands(): {
  style: ExpressionTextStyle;
  label: string;
}[] {
  return [
    { style: "italic", label: "Text Style: Italic" },
    { style: "roman", label: "Text Style: Roman" },
    { style: "bold", label: "Text Style: Bold" },
  ];
}
