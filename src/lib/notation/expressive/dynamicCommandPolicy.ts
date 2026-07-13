/**
 * Phase 2F.5C — Command availability for staff-positioned dynamics (Current Part).
 */

import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { ScoreLayoutMode } from "@/lib/scoreEditorViewStore";
import {
  SUPPORTED_DYNAMIC_KINDS,
  emptyExpressiveMarkState,
  type DynamicKind,
  type ExpressiveMarkState,
  type MarkPlacement,
} from "@/types/expressiveMarks";
import {
  findDynamicAtAnchor,
  resolveDynamicAnchorFromCaret,
  type DynamicCaretAnchorInput,
} from "@/lib/notation/expressive/dynamicCommands";

export type DynamicCommandState = {
  enabled: boolean;
  tooltip: string;
  disabledReason?: string;
};

export type DynamicCommandsAvailability = {
  add: Record<DynamicKind, DynamicCommandState>;
  replace: Record<DynamicKind, DynamicCommandState>;
  remove: DynamicCommandState;
  placement: Record<MarkPlacement, DynamicCommandState>;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
  caretValid: boolean;
  hasDynamicAtCaret: boolean;
};

const ADD_TOOLTIP = (kind: DynamicKind) => `Insert ${kind} at caret`;
const REPLACE_TOOLTIP = (kind: DynamicKind) => `Replace dynamic with ${kind}`;
const REMOVE_TOOLTIP = "Remove selected dynamic";
const PLACEMENT_TOOLTIPS: Record<MarkPlacement, string> = {
  auto: "Dynamic placement: Auto",
  above: "Dynamic placement: Above",
  below: "Dynamic placement: Below",
};

export type ResolveDynamicCommandsInput = {
  layoutMode: ScoreLayoutMode;
  caret: DynamicCaretAnchorInput;
  selectedDynamicMarkId?: string | null;
  scoreEditorFocused: boolean;
  orchestralDocument?: OrchestralScoreDocument | null;
  expressiveMarks?: ExpressiveMarkState | null;
};

function disabled(tooltip: string, reason: string): DynamicCommandState {
  return { enabled: false, tooltip, disabledReason: reason };
}

export function resolveDynamicCommands(
  input: ResolveDynamicCommandsInput
): DynamicCommandsAvailability {
  const marks =
    input.expressiveMarks ??
    input.orchestralDocument?.expressiveMarks ??
    emptyExpressiveMarkState();

  const makeAllDisabled = (
    reason: string,
    caretValid = false,
    hasDynamicAtCaret = false
  ): DynamicCommandsAvailability => {
    const add = {} as Record<DynamicKind, DynamicCommandState>;
    const replace = {} as Record<DynamicKind, DynamicCommandState>;
    for (const kind of SUPPORTED_DYNAMIC_KINDS) {
      add[kind] = disabled(ADD_TOOLTIP(kind), reason);
      replace[kind] = disabled(REPLACE_TOOLTIP(kind), reason);
    }
    return {
      add,
      replace,
      remove: disabled(REMOVE_TOOLTIP, reason),
      placement: {
        auto: disabled(PLACEMENT_TOOLTIPS.auto, reason),
        above: disabled(PLACEMENT_TOOLTIPS.above, reason),
        below: disabled(PLACEMENT_TOOLTIPS.below, reason),
      },
      anyEnabled: false,
      shortcutsEnabled: false,
      caretValid,
      hasDynamicAtCaret,
    };
  };

  if (input.layoutMode !== "part") {
    return makeAllDisabled("Not supported in read-only Full Score");
  }

  const { anchor, diagnostics } = resolveDynamicAnchorFromCaret(
    input.caret,
    input.orchestralDocument
  );
  const caretValid = anchor != null && diagnostics.length === 0;
  const atCaret = anchor ? findDynamicAtAnchor(marks, anchor) : null;
  const selected =
    input.selectedDynamicMarkId != null
      ? marks.dynamics[String(input.selectedDynamicMarkId)] ?? null
      : null;
  const target = selected ?? atCaret;
  const hasDynamic = target != null;

  if (!caretValid && !selected) {
    return makeAllDisabled(
      "Place the caret on a staff with a valid score position",
      false,
      false
    );
  }

  const add = {} as Record<DynamicKind, DynamicCommandState>;
  const replace = {} as Record<DynamicKind, DynamicCommandState>;
  for (const kind of SUPPORTED_DYNAMIC_KINDS) {
    if (!caretValid) {
      add[kind] = disabled(ADD_TOOLTIP(kind), "Caret position is invalid");
    } else if (atCaret) {
      add[kind] = disabled(
        ADD_TOOLTIP(kind),
        "A dynamic already exists here — use Replace"
      );
    } else {
      add[kind] = { enabled: true, tooltip: ADD_TOOLTIP(kind) };
    }

    replace[kind] = hasDynamic
      ? { enabled: true, tooltip: REPLACE_TOOLTIP(kind) }
      : caretValid
        ? { enabled: true, tooltip: REPLACE_TOOLTIP(kind) }
        : disabled(REPLACE_TOOLTIP(kind), "No dynamic to replace");
  }

  const remove: DynamicCommandState = hasDynamic
    ? { enabled: true, tooltip: REMOVE_TOOLTIP }
    : disabled(REMOVE_TOOLTIP, "No dynamic selected");

  const placementEnabled = hasDynamic;
  const placement: DynamicCommandsAvailability["placement"] = {
    auto: placementEnabled
      ? { enabled: true, tooltip: PLACEMENT_TOOLTIPS.auto }
      : disabled(PLACEMENT_TOOLTIPS.auto, "No dynamic selected"),
    above: placementEnabled
      ? { enabled: true, tooltip: PLACEMENT_TOOLTIPS.above }
      : disabled(PLACEMENT_TOOLTIPS.above, "No dynamic selected"),
    below: placementEnabled
      ? { enabled: true, tooltip: PLACEMENT_TOOLTIPS.below }
      : disabled(PLACEMENT_TOOLTIPS.below, "No dynamic selected"),
  };

  const anyEnabled =
    Object.values(add).some((s) => s.enabled) ||
    Object.values(replace).some((s) => s.enabled) ||
    remove.enabled ||
    Object.values(placement).some((s) => s.enabled);

  return {
    add,
    replace,
    remove,
    placement,
    anyEnabled,
    shortcutsEnabled: anyEnabled && input.scoreEditorFocused,
    caretValid,
    hasDynamicAtCaret: atCaret != null,
  };
}

export function listDynamicInsertCommands(): {
  kind: DynamicKind;
  label: string;
}[] {
  return SUPPORTED_DYNAMIC_KINDS.map((kind) => ({
    kind,
    label: kind,
  }));
}

export function listDynamicPlacementCommands(): {
  placement: MarkPlacement;
  label: string;
}[] {
  return [
    { placement: "auto", label: "Dynamic Placement: Auto" },
    { placement: "above", label: "Dynamic Placement: Above" },
    { placement: "below", label: "Dynamic Placement: Below" },
  ];
}
