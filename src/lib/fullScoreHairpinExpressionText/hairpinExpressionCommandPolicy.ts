/**
 * Phase 3G.5 — Full Score hairpin / expression-text command availability.
 */

import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { FullScoreInteractionSnapshot } from "@/lib/fullScoreInteraction/fullScoreInteractionStore";
import {
  SUPPORTED_EXPRESSION_TEXT_CATEGORIES,
  SUPPORTED_EXPRESSION_TEXT_STYLES,
  SUPPORTED_HAIRPIN_KINDS,
  emptyExpressiveMarkState,
  type ExpressionTextCategory,
  type ExpressionTextStyle,
  type HairpinKind,
  type MarkPlacement,
} from "@/types/expressiveMarks";
import { resolveHairpinRangeValidity } from "@/lib/notation/expressive/hairpinCommandPolicy";
import { resolveFullScoreHairpinExpressionTarget } from "./resolveFullScoreHairpinExpressionTarget";
import type { Tracks } from "@/types/music";
import type { HairpinAnchorInput } from "@/lib/notation/expressive/hairpinCommands";

export type FullScoreHairpinExpressionCommandState = {
  enabled: boolean;
  tooltip: string;
  disabledReason?: string;
};

export type FullScoreHairpinCommandAvailability = {
  add: Record<HairpinKind, FullScoreHairpinExpressionCommandState>;
  remove: FullScoreHairpinExpressionCommandState;
  placement: Record<MarkPlacement, FullScoreHairpinExpressionCommandState>;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
  rangeValid: boolean;
  hasSelectedHairpin: boolean;
};

export type FullScoreExpressionTextCommandAvailability = {
  add: Record<ExpressionTextCategory, FullScoreHairpinExpressionCommandState>;
  update: FullScoreHairpinExpressionCommandState;
  remove: FullScoreHairpinExpressionCommandState;
  placement: Record<MarkPlacement, FullScoreHairpinExpressionCommandState>;
  style: Record<ExpressionTextStyle, FullScoreHairpinExpressionCommandState>;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
  caretValid: boolean;
  hasSelectedExpressionText: boolean;
};

function disabled(
  tooltip: string,
  reason: string
): FullScoreHairpinExpressionCommandState {
  return { enabled: false, tooltip, disabledReason: reason };
}

function enabled(tooltip: string): FullScoreHairpinExpressionCommandState {
  return { enabled: true, tooltip };
}

export function resolveFullScoreHairpinCommands(input: {
  layoutMode: "part" | "full" | string | undefined;
  interaction: Pick<
    FullScoreInteractionSnapshot,
    "selection" | "notationSelection" | "rangeUniverse" | "caret"
  >;
  tracks?: Tracks | null;
  selectedHairpinId?: string | null;
  hairpinRangeStart?: HairpinAnchorInput | null;
  orchestralDocument?: OrchestralScoreDocument | null;
  scoreEditorFocused: boolean;
  textOrInspectorFocused?: boolean;
}): FullScoreHairpinCommandAvailability {
  const marks =
    input.orchestralDocument?.expressiveMarks ?? emptyExpressiveMarkState();
  const addTooltips: Record<HairpinKind, string> = {
    crescendo: "Add crescendo hairpin",
    diminuendo: "Add diminuendo hairpin",
  };

  if (input.layoutMode !== "full") {
    const reason = "Full Score only";
    const add = {} as Record<HairpinKind, FullScoreHairpinExpressionCommandState>;
    for (const kind of SUPPORTED_HAIRPIN_KINDS) {
      add[kind] = disabled(addTooltips[kind], reason);
    }
    return {
      add,
      remove: disabled("Remove hairpin", reason),
      placement: {
        auto: disabled("Hairpin placement: Auto", reason),
        above: disabled("Hairpin placement: Above", reason),
        below: disabled("Hairpin placement: Below", reason),
      },
      anyEnabled: false,
      shortcutsEnabled: false,
      rangeValid: false,
      hasSelectedHairpin: false,
    };
  }

  if (input.textOrInspectorFocused) {
    const reason = "Text focus blocks hairpin commands";
    const add = {} as Record<HairpinKind, FullScoreHairpinExpressionCommandState>;
    for (const kind of SUPPORTED_HAIRPIN_KINDS) {
      add[kind] = disabled(addTooltips[kind], reason);
    }
    return {
      add,
      remove: disabled("Remove hairpin", reason),
      placement: {
        auto: disabled("Hairpin placement: Auto", reason),
        above: disabled("Hairpin placement: Above", reason),
        below: disabled("Hairpin placement: Below", reason),
      },
      anyEnabled: false,
      shortcutsEnabled: false,
      rangeValid: false,
      hasSelectedHairpin: false,
    };
  }

  const target = resolveFullScoreHairpinExpressionTarget({
    interaction: input.interaction,
    tracks: input.tracks,
    document: input.orchestralDocument,
    hairpinRangeStart: input.hairpinRangeStart,
  });

  const hasHairpinSelection =
    target.selectedExpressiveMark?.markType === "hairpin" ||
    (input.selectedHairpinId != null &&
      Boolean(marks.hairpins[String(input.selectedHairpinId)]));

  const mixedReason = "Hairpin requires one staff on one instrument";
  const canCreate =
    target.rangeValid && !target.mixedStaff && !target.mixedInstrument;

  const add = {} as Record<HairpinKind, FullScoreHairpinExpressionCommandState>;
  for (const kind of SUPPORTED_HAIRPIN_KINDS) {
    add[kind] = canCreate
      ? enabled(addTooltips[kind])
      : disabled(
          addTooltips[kind],
          target.mixedStaff || target.mixedInstrument
            ? mixedReason
            : "Select a valid hairpin range on one staff"
        );
  }

  const remove = hasHairpinSelection
    ? enabled("Remove selected hairpin")
    : disabled("Remove hairpin", "No hairpin selected");

  const placementEnabled = hasHairpinSelection;
  const placement: FullScoreHairpinCommandAvailability["placement"] = {
    auto: placementEnabled
      ? enabled("Hairpin placement: Auto")
      : disabled("Hairpin placement: Auto", "No hairpin selected"),
    above: placementEnabled
      ? enabled("Hairpin placement: Above")
      : disabled("Hairpin placement: Above", "No hairpin selected"),
    below: placementEnabled
      ? enabled("Hairpin placement: Below")
      : disabled("Hairpin placement: Below", "No hairpin selected"),
  };

  const anyEnabled =
    Object.values(add).some((c) => c.enabled) ||
    remove.enabled ||
    placement.auto.enabled;

  return {
    add,
    remove,
    placement,
    anyEnabled,
    shortcutsEnabled:
      anyEnabled && input.scoreEditorFocused && !input.textOrInspectorFocused,
    rangeValid: target.rangeValid,
    hasSelectedHairpin: hasHairpinSelection,
  };
}

export function resolveFullScoreExpressionTextCommands(input: {
  layoutMode: "part" | "full" | string | undefined;
  interaction: Pick<
    FullScoreInteractionSnapshot,
    "selection" | "notationSelection" | "rangeUniverse" | "caret"
  >;
  selectedExpressionTextId?: string | null;
  orchestralDocument?: OrchestralScoreDocument | null;
  scoreEditorFocused: boolean;
  textOrInspectorFocused?: boolean;
}): FullScoreExpressionTextCommandAvailability {
  const marks =
    input.orchestralDocument?.expressiveMarks ?? emptyExpressiveMarkState();

  if (input.layoutMode !== "full") {
    const reason = "Full Score only";
    const add = {} as Record<
      ExpressionTextCategory,
      FullScoreHairpinExpressionCommandState
    >;
    const style = {} as Record<
      ExpressionTextStyle,
      FullScoreHairpinExpressionCommandState
    >;
    for (const category of SUPPORTED_EXPRESSION_TEXT_CATEGORIES) {
      add[category] = disabled(`Add ${category} text`, reason);
    }
    for (const textStyle of SUPPORTED_EXPRESSION_TEXT_STYLES) {
      style[textStyle] = disabled(`Text style: ${textStyle}`, reason);
    }
    return {
      add,
      update: disabled("Update expression text", reason),
      remove: disabled("Remove expression text", reason),
      placement: {
        auto: disabled("Text placement: Auto", reason),
        above: disabled("Text placement: Above", reason),
        below: disabled("Text placement: Below", reason),
      },
      style,
      anyEnabled: false,
      shortcutsEnabled: false,
      caretValid: false,
      hasSelectedExpressionText: false,
    };
  }

  if (input.textOrInspectorFocused) {
    const reason = "Text focus blocks expression text commands";
    const add = {} as Record<
      ExpressionTextCategory,
      FullScoreHairpinExpressionCommandState
    >;
    const style = {} as Record<
      ExpressionTextStyle,
      FullScoreHairpinExpressionCommandState
    >;
    for (const category of SUPPORTED_EXPRESSION_TEXT_CATEGORIES) {
      add[category] = disabled(`Add ${category} text`, reason);
    }
    for (const textStyle of SUPPORTED_EXPRESSION_TEXT_STYLES) {
      style[textStyle] = disabled(`Text style: ${textStyle}`, reason);
    }
    return {
      add,
      update: disabled("Update expression text", reason),
      remove: disabled("Remove expression text", reason),
      placement: {
        auto: disabled("Text placement: Auto", reason),
        above: disabled("Text placement: Above", reason),
        below: disabled("Text placement: Below", reason),
      },
      style,
      anyEnabled: false,
      shortcutsEnabled: false,
      caretValid: false,
      hasSelectedExpressionText: false,
    };
  }

  const target = resolveFullScoreHairpinExpressionTarget({
    interaction: input.interaction,
    document: input.orchestralDocument,
  });

  const hasTextSelection =
    target.selectedExpressiveMark?.markType === "expressionText" ||
    (input.selectedExpressionTextId != null &&
      Boolean(marks.expressionTexts[String(input.selectedExpressionTextId)]));

  const add = {} as Record<
    ExpressionTextCategory,
    FullScoreHairpinExpressionCommandState
  >;
  for (const category of SUPPORTED_EXPRESSION_TEXT_CATEGORIES) {
    add[category] = target.caretValid
      ? enabled(`Add ${category} text at caret`)
      : disabled(
          `Add ${category} text`,
          "Place the caret on a valid staff position"
        );
  }

  const update = hasTextSelection
    ? enabled("Update selected expression text")
    : disabled("Update expression text", "No expression text selected");

  const remove = hasTextSelection
    ? enabled("Remove selected expression text")
    : disabled("Remove expression text", "No expression text selected");

  const placementEnabled = hasTextSelection;
  const placement: FullScoreExpressionTextCommandAvailability["placement"] = {
    auto: placementEnabled
      ? enabled("Text placement: Auto")
      : disabled("Text placement: Auto", "No expression text selected"),
    above: placementEnabled
      ? enabled("Text placement: Above")
      : disabled("Text placement: Above", "No expression text selected"),
    below: placementEnabled
      ? enabled("Text placement: Below")
      : disabled("Text placement: Below", "No expression text selected"),
  };

  const style = {} as Record<
    ExpressionTextStyle,
    FullScoreHairpinExpressionCommandState
  >;
  for (const textStyle of SUPPORTED_EXPRESSION_TEXT_STYLES) {
    style[textStyle] = hasTextSelection
      ? enabled(`Text style: ${textStyle}`)
      : disabled(`Text style: ${textStyle}`, "No expression text selected");
  }

  const anyEnabled =
    Object.values(add).some((c) => c.enabled) ||
    update.enabled ||
    remove.enabled ||
    placement.auto.enabled ||
    Object.values(style).some((c) => c.enabled);

  return {
    add,
    update,
    remove,
    placement,
    style,
    anyEnabled,
    shortcutsEnabled:
      anyEnabled && input.scoreEditorFocused && !input.textOrInspectorFocused,
    caretValid: target.caretValid,
    hasSelectedExpressionText: hasTextSelection,
  };
}
