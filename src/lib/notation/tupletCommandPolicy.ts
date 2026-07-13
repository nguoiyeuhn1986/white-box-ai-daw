/**
 * Phase 2F.4D — Command availability for explicit tuplets (Current Part).
 */

import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { ScoreLayoutMode } from "@/lib/scoreEditorViewStore";
import type {
  TupletBracketDisplay,
  TupletGroupState,
  TupletNumberDisplay,
} from "@/types/notationTuplet";
import { emptyTupletGroupState } from "@/types/notationTuplet";
import {
  formatTupletRatio,
  INITIAL_TUPLET_RATIO_PRESETS,
  type TupletRatio,
} from "@/lib/notation/tupletRatios";

export type TupletCommandKind =
  | "createTriplet"
  | "createRatio"
  | "remove";

export type TupletCommandState = {
  enabled: boolean;
  tooltip: string;
  disabledReason?: string;
};

export type TupletCommandsAvailability = {
  createTriplet: TupletCommandState;
  createRatio: TupletCommandState;
  remove: TupletCommandState;
  bracket: Record<TupletBracketDisplay, TupletCommandState>;
  numberDisplay: Record<TupletNumberDisplay, TupletCommandState>;
  ratioPresets: readonly TupletRatio[];
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
};

export const CREATE_TRIPLET_TOOLTIP = "Create triplet (3:2)";
export const CREATE_TUPLET_RATIO_TOOLTIP = "Create tuplet with ratio";
export const REMOVE_TUPLET_TOOLTIP = "Remove tuplet";
export const TUPLET_BRACKET_TOOLTIPS: Record<TupletBracketDisplay, string> = {
  auto: "Tuplet bracket: Auto",
  show: "Tuplet bracket: Show",
  hide: "Tuplet bracket: Hide",
};
export const TUPLET_NUMBER_TOOLTIPS: Record<TupletNumberDisplay, string> = {
  number: "Tuplet number display: Number",
  ratio: "Tuplet number display: Ratio",
};

export type ResolveTupletCommandsInput = {
  layoutMode: ScoreLayoutMode;
  activeInstrument: string;
  selectedNoteIds: readonly string[];
  scoreEditorFocused: boolean;
  orchestralDocument?: OrchestralScoreDocument | null;
  tuplets?: TupletGroupState | null;
};

function disabled(tooltip: string, reason: string): TupletCommandState {
  return { enabled: false, tooltip, disabledReason: reason };
}

function selectionIntersectsTuplet(
  tuplets: TupletGroupState,
  selectedNoteIds: readonly string[]
): boolean {
  const selected = new Set(selectedNoteIds.map(String));
  return Object.values(tuplets.tuplets).some((tuplet) =>
    tuplet.noteIds.some((noteId) => selected.has(String(noteId)))
  );
}

export function resolveTupletCommands(
  input: ResolveTupletCommandsInput
): TupletCommandsAvailability {
  const createTripletTip = CREATE_TRIPLET_TOOLTIP;
  const createRatioTip = CREATE_TUPLET_RATIO_TOOLTIP;
  const removeTip = REMOVE_TUPLET_TOOLTIP;
  const bracketTips = TUPLET_BRACKET_TOOLTIPS;
  const numberTips = TUPLET_NUMBER_TOOLTIPS;
  const ratioPresets = INITIAL_TUPLET_RATIO_PRESETS;

  if (input.layoutMode !== "part") {
    const reason = "Not supported in read-only Full Score";
    return {
      createTriplet: disabled(createTripletTip, reason),
      createRatio: disabled(createRatioTip, reason),
      remove: disabled(removeTip, reason),
      bracket: {
        auto: disabled(bracketTips.auto, reason),
        show: disabled(bracketTips.show, reason),
        hide: disabled(bracketTips.hide, reason),
      },
      numberDisplay: {
        number: disabled(numberTips.number, reason),
        ratio: disabled(numberTips.ratio, reason),
      },
      ratioPresets,
      anyEnabled: false,
      shortcutsEnabled: false,
    };
  }

  if (input.selectedNoteIds.length === 0) {
    const reason = "Select notes or rests to create or edit a tuplet";
    return {
      createTriplet: disabled(createTripletTip, reason),
      createRatio: disabled(createRatioTip, reason),
      remove: disabled(removeTip, reason),
      bracket: {
        auto: disabled(bracketTips.auto, reason),
        show: disabled(bracketTips.show, reason),
        hide: disabled(bracketTips.hide, reason),
      },
      numberDisplay: {
        number: disabled(numberTips.number, reason),
        ratio: disabled(numberTips.ratio, reason),
      },
      ratioPresets,
      anyEnabled: false,
      shortcutsEnabled: false,
    };
  }

  const tuplets =
    input.tuplets ??
    input.orchestralDocument?.tuplets ??
    emptyTupletGroupState();
  const selectionInTuplet = selectionIntersectsTuplet(
    tuplets,
    input.selectedNoteIds
  );

  const canCreate = input.selectedNoteIds.length >= 2;
  const createTriplet: TupletCommandState = canCreate
    ? { enabled: true, tooltip: createTripletTip }
    : disabled(createTripletTip, "Select at least two events to create a triplet");
  const createRatio: TupletCommandState = canCreate
    ? { enabled: true, tooltip: createRatioTip }
    : disabled(
        createRatioTip,
        "Select at least two events to create a tuplet"
      );

  const remove: TupletCommandState = selectionInTuplet
    ? { enabled: true, tooltip: removeTip }
    : disabled(removeTip, "Selection is not part of an explicit tuplet");

  const displayEnabled = selectionInTuplet;
  const bracket: TupletCommandsAvailability["bracket"] = {
    auto: displayEnabled
      ? { enabled: true, tooltip: bracketTips.auto }
      : disabled(bracketTips.auto, "Selection is not part of an explicit tuplet"),
    show: displayEnabled
      ? { enabled: true, tooltip: bracketTips.show }
      : disabled(bracketTips.show, "Selection is not part of an explicit tuplet"),
    hide: displayEnabled
      ? { enabled: true, tooltip: bracketTips.hide }
      : disabled(bracketTips.hide, "Selection is not part of an explicit tuplet"),
  };
  const numberDisplay: TupletCommandsAvailability["numberDisplay"] = {
    number: displayEnabled
      ? { enabled: true, tooltip: numberTips.number }
      : disabled(
          numberTips.number,
          "Selection is not part of an explicit tuplet"
        ),
    ratio: displayEnabled
      ? { enabled: true, tooltip: numberTips.ratio }
      : disabled(
          numberTips.ratio,
          "Selection is not part of an explicit tuplet"
        ),
  };

  const anyEnabled =
    createTriplet.enabled ||
    createRatio.enabled ||
    remove.enabled ||
    bracket.auto.enabled ||
    bracket.show.enabled ||
    bracket.hide.enabled ||
    numberDisplay.number.enabled ||
    numberDisplay.ratio.enabled;

  return {
    createTriplet,
    createRatio,
    remove,
    bracket,
    numberDisplay,
    ratioPresets,
    anyEnabled,
    shortcutsEnabled: anyEnabled && input.scoreEditorFocused,
  };
}

export function listTupletCommands(): {
  kind: TupletCommandKind;
  label: string;
  shortcut: string;
  ratio?: TupletRatio;
}[] {
  return [
    {
      kind: "createTriplet",
      label: "Create Triplet (3:2)",
      shortcut: "Ctrl+Alt+U",
      ratio: { actualNotes: 3, normalNotes: 2 },
    },
    {
      kind: "remove",
      label: "Remove Tuplet",
      shortcut: "Ctrl+Shift+Alt+U",
    },
  ];
}

export function listTupletRatioCommands(): {
  label: string;
  ratio: TupletRatio;
}[] {
  return INITIAL_TUPLET_RATIO_PRESETS.map((ratio) => ({
    label: `Create Tuplet ${formatTupletRatio(ratio)}`,
    ratio,
  }));
}

export function listTupletBracketCommands(): {
  bracket: TupletBracketDisplay;
  label: string;
}[] {
  return [
    { bracket: "auto", label: "Tuplet Bracket: Auto" },
    { bracket: "show", label: "Tuplet Bracket: Show" },
    { bracket: "hide", label: "Tuplet Bracket: Hide" },
  ];
}

export function listTupletNumberDisplayCommands(): {
  numberDisplay: TupletNumberDisplay;
  label: string;
}[] {
  return [
    { numberDisplay: "number", label: "Tuplet Number: Number" },
    { numberDisplay: "ratio", label: "Tuplet Number: Ratio" },
  ];
}
