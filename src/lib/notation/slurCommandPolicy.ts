/**
 * Phase 2F.4C — Command availability for explicit slurs (Current Part).
 */

import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { ScoreLayoutMode } from "@/lib/scoreEditorViewStore";
import type { RelationPlacement } from "@/types/notationTie";
import type { SlurRelationState } from "@/types/notationSlur";
import { emptySlurRelationState } from "@/types/notationSlur";

export type SlurCommandKind = "create" | "remove";

export type SlurCommandState = {
  enabled: boolean;
  tooltip: string;
  disabledReason?: string;
};

export type SlurCommandsAvailability = {
  create: SlurCommandState;
  remove: SlurCommandState;
  placement: Record<RelationPlacement, SlurCommandState>;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
};

export const CREATE_SLUR_TOOLTIP = "Add slur to selected range";
export const REMOVE_SLUR_TOOLTIP = "Remove slur";
export const SLUR_PLACEMENT_TOOLTIPS: Record<RelationPlacement, string> = {
  auto: "Slur placement: Auto",
  above: "Slur placement: Above",
  below: "Slur placement: Below",
};

export type ResolveSlurCommandsInput = {
  layoutMode: ScoreLayoutMode;
  activeInstrument: string;
  selectedNoteIds: readonly string[];
  scoreEditorFocused: boolean;
  orchestralDocument?: OrchestralScoreDocument | null;
  slurs?: SlurRelationState | null;
};

function disabled(tooltip: string, reason: string): SlurCommandState {
  return { enabled: false, tooltip, disabledReason: reason };
}

function selectionIntersectsSlur(
  slurs: SlurRelationState,
  selectedNoteIds: readonly string[]
): boolean {
  const selected = new Set(selectedNoteIds.map(String));
  return Object.values(slurs.slurs).some(
    (slur) =>
      selected.has(String(slur.startNoteId)) ||
      selected.has(String(slur.endNoteId))
  );
}

export function resolveSlurCommands(
  input: ResolveSlurCommandsInput
): SlurCommandsAvailability {
  const createTip = CREATE_SLUR_TOOLTIP;
  const removeTip = REMOVE_SLUR_TOOLTIP;
  const placementTips = SLUR_PLACEMENT_TOOLTIPS;

  if (input.layoutMode !== "part") {
    const reason = "Not supported in read-only Full Score";
    return {
      create: disabled(createTip, reason),
      remove: disabled(removeTip, reason),
      placement: {
        auto: disabled(placementTips.auto, reason),
        above: disabled(placementTips.above, reason),
        below: disabled(placementTips.below, reason),
      },
      anyEnabled: false,
      shortcutsEnabled: false,
    };
  }

  if (input.selectedNoteIds.length === 0) {
    const reason = "Select notes to create or edit a slur";
    return {
      create: disabled(createTip, reason),
      remove: disabled(removeTip, reason),
      placement: {
        auto: disabled(placementTips.auto, reason),
        above: disabled(placementTips.above, reason),
        below: disabled(placementTips.below, reason),
      },
      anyEnabled: false,
      shortcutsEnabled: false,
    };
  }

  const slurs =
    input.slurs ??
    input.orchestralDocument?.slurs ??
    emptySlurRelationState();
  const selectionInSlur = selectionIntersectsSlur(slurs, input.selectedNoteIds);

  const create: SlurCommandState =
    input.selectedNoteIds.length >= 2
      ? { enabled: true, tooltip: createTip }
      : disabled(createTip, "Select at least two notes to create a slur");

  const remove: SlurCommandState = selectionInSlur
    ? { enabled: true, tooltip: removeTip }
    : disabled(removeTip, "Selection is not part of an explicit slur");

  const placementEnabled = selectionInSlur;
  const placement: SlurCommandsAvailability["placement"] = {
    auto: placementEnabled
      ? { enabled: true, tooltip: placementTips.auto }
      : disabled(placementTips.auto, "Selection is not part of an explicit slur"),
    above: placementEnabled
      ? { enabled: true, tooltip: placementTips.above }
      : disabled(
          placementTips.above,
          "Selection is not part of an explicit slur"
        ),
    below: placementEnabled
      ? { enabled: true, tooltip: placementTips.below }
      : disabled(
          placementTips.below,
          "Selection is not part of an explicit slur"
        ),
  };

  const anyEnabled =
    create.enabled ||
    remove.enabled ||
    placement.auto.enabled ||
    placement.above.enabled ||
    placement.below.enabled;

  return {
    create,
    remove,
    placement,
    anyEnabled,
    shortcutsEnabled: anyEnabled && input.scoreEditorFocused,
  };
}

export function listSlurCommands(): {
  kind: SlurCommandKind;
  label: string;
  shortcut: string;
}[] {
  return [
    { kind: "create", label: "Add Slur", shortcut: "Ctrl+Alt+S" },
    { kind: "remove", label: "Remove Slur", shortcut: "Ctrl+Shift+Alt+S" },
  ];
}

export function listSlurPlacementCommands(): {
  placement: RelationPlacement;
  label: string;
}[] {
  return [
    { placement: "auto", label: "Slur Placement: Auto" },
    { placement: "above", label: "Slur Placement: Above" },
    { placement: "below", label: "Slur Placement: Below" },
  ];
}
