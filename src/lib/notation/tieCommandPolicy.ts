/**
 * Phase 2F.4B — Command availability for explicit ties (Current Part).
 */

import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { ScoreLayoutMode } from "@/lib/scoreEditorViewStore";
import type { RelationPlacement, TieRelationState } from "@/types/notationTie";
import { emptyTieRelationState } from "@/types/notationTie";

export type TieCommandKind = "create" | "remove";

export type TieCommandState = {
  enabled: boolean;
  tooltip: string;
  disabledReason?: string;
};

export type TieCommandsAvailability = {
  create: TieCommandState;
  remove: TieCommandState;
  placement: Record<RelationPlacement, TieCommandState>;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
};

export const CREATE_TIE_TOOLTIP = "Tie selected notes";
export const REMOVE_TIE_TOOLTIP = "Remove tie";
export const TIE_PLACEMENT_TOOLTIPS: Record<RelationPlacement, string> = {
  auto: "Tie placement: Auto",
  above: "Tie placement: Above",
  below: "Tie placement: Below",
};

export type ResolveTieCommandsInput = {
  layoutMode: ScoreLayoutMode;
  activeInstrument: string;
  selectedNoteIds: readonly string[];
  scoreEditorFocused: boolean;
  orchestralDocument?: OrchestralScoreDocument | null;
  ties?: TieRelationState | null;
};

function disabled(tooltip: string, reason: string): TieCommandState {
  return { enabled: false, tooltip, disabledReason: reason };
}

function selectionIntersectsTie(
  ties: TieRelationState,
  selectedNoteIds: readonly string[]
): boolean {
  const selected = new Set(selectedNoteIds.map(String));
  return Object.values(ties.ties).some(
    (tie) =>
      selected.has(String(tie.fromNoteId)) ||
      selected.has(String(tie.toNoteId))
  );
}

export function resolveTieCommands(
  input: ResolveTieCommandsInput
): TieCommandsAvailability {
  const createTip = CREATE_TIE_TOOLTIP;
  const removeTip = REMOVE_TIE_TOOLTIP;
  const placementTips = TIE_PLACEMENT_TOOLTIPS;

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
    const reason = "Select notes to create or edit a tie";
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

  const ties =
    input.ties ??
    input.orchestralDocument?.ties ??
    emptyTieRelationState();
  const selectionInTie = selectionIntersectsTie(ties, input.selectedNoteIds);

  const create: TieCommandState =
    input.selectedNoteIds.length === 2
      ? { enabled: true, tooltip: createTip }
      : disabled(createTip, "Select exactly two notes to create a tie");

  const remove: TieCommandState = selectionInTie
    ? { enabled: true, tooltip: removeTip }
    : disabled(removeTip, "Selection is not part of an explicit tie");

  const placementEnabled = selectionInTie;
  const placement: TieCommandsAvailability["placement"] = {
    auto: placementEnabled
      ? { enabled: true, tooltip: placementTips.auto }
      : disabled(placementTips.auto, "Selection is not part of an explicit tie"),
    above: placementEnabled
      ? { enabled: true, tooltip: placementTips.above }
      : disabled(
          placementTips.above,
          "Selection is not part of an explicit tie"
        ),
    below: placementEnabled
      ? { enabled: true, tooltip: placementTips.below }
      : disabled(
          placementTips.below,
          "Selection is not part of an explicit tie"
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

export function listTieCommands(): {
  kind: TieCommandKind;
  label: string;
  shortcut: string;
}[] {
  return [
    { kind: "create", label: "Tie Notes", shortcut: "Ctrl+Alt+T" },
    { kind: "remove", label: "Remove Tie", shortcut: "Ctrl+Shift+Alt+T" },
  ];
}

export function listTiePlacementCommands(): {
  placement: RelationPlacement;
  label: string;
}[] {
  return [
    { placement: "auto", label: "Tie Placement: Auto" },
    { placement: "above", label: "Tie Placement: Above" },
    { placement: "below", label: "Tie Placement: Below" },
  ];
}
