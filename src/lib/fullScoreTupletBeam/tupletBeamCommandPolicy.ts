/**
 * Phase 3G.3 — Full Score tuplet/beam/cross-staff command availability.
 */

import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import { resolveLegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";
import type { FullScoreInteractionSnapshot } from "@/lib/fullScoreInteraction/fullScoreInteractionStore";
import {
  BEAM_BREAK_TOOLTIP,
  BEAM_JOIN_TOOLTIP,
  BEAM_REMOVE_TOOLTIP,
  BEAM_RESTORE_AUTO_TOOLTIP,
} from "@/lib/notation/beamOverrideCommandPolicy";
import {
  CREATE_CROSS_STAFF_BEAM_TOOLTIP,
  REMOVE_CROSS_STAFF_BEAM_TOOLTIP,
} from "@/lib/notation/crossStaffBeamCommandPolicy";
import {
  CREATE_TRIPLET_TOOLTIP,
  CREATE_TUPLET_RATIO_TOOLTIP,
  REMOVE_TUPLET_TOOLTIP,
  TUPLET_BRACKET_TOOLTIPS,
  TUPLET_NUMBER_TOOLTIPS,
} from "@/lib/notation/tupletCommandPolicy";
import { INITIAL_TUPLET_RATIO_PRESETS } from "@/lib/notation/tupletRatios";
import type {
  TupletBracketDisplay,
  TupletNumberDisplay,
} from "@/types/notationTuplet";
import { emptyTupletGroupState } from "@/types/notationTuplet";
import { emptyBeamOverrideState } from "@/types/beamOverride";
import { emptyCrossStaffBeamState } from "@/types/crossStaffBeam";
import type { TupletRatio } from "@/lib/notation/tupletRatios";
import { resolveFullScoreTupletBeamTarget } from "./resolveFullScoreTupletBeamTarget";

export type FullScoreTupletBeamCommandState = {
  enabled: boolean;
  tooltip: string;
  disabledReason?: string;
};

export type FullScoreTupletCommandAvailability = {
  createTriplet: FullScoreTupletBeamCommandState;
  createRatio: FullScoreTupletBeamCommandState;
  remove: FullScoreTupletBeamCommandState;
  bracket: Record<TupletBracketDisplay, FullScoreTupletBeamCommandState>;
  numberDisplay: Record<TupletNumberDisplay, FullScoreTupletBeamCommandState>;
  ratioPresets: readonly TupletRatio[];
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
};

export type FullScoreBeamOverrideCommandAvailability = {
  join: FullScoreTupletBeamCommandState;
  break: FullScoreTupletBeamCommandState;
  remove: FullScoreTupletBeamCommandState;
  restoreAuto: FullScoreTupletBeamCommandState;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
};

export type FullScoreCrossStaffBeamCommandAvailability = {
  create: FullScoreTupletBeamCommandState;
  remove: FullScoreTupletBeamCommandState;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
};

function disabled(
  tooltip: string,
  reason: string
): FullScoreTupletBeamCommandState {
  return { enabled: false, tooltip, disabledReason: reason };
}

function enabled(tooltip: string): FullScoreTupletBeamCommandState {
  return { enabled: true, tooltip };
}

function mixedInstrument(
  interaction: Pick<FullScoreInteractionSnapshot, "selection">
): boolean {
  return (
    interaction.selection.selectedEntities.length > 0 &&
    new Set(
      interaction.selection.selectedEntities.map((e) =>
        String(e.instrumentId)
      )
    ).size > 1
  );
}

function selectionIntersectsTuplet(
  tuplets: NonNullable<OrchestralScoreDocument["tuplets"]>,
  noteIds: readonly string[]
): boolean {
  const selected = new Set(noteIds.map(String));
  return Object.values(tuplets.tuplets).some((tuplet) =>
    tuplet.noteIds.some((noteId) => selected.has(String(noteId)))
  );
}

function selectionIntersectsBeamOverride(
  beamOverrides: NonNullable<OrchestralScoreDocument["beamOverrides"]>,
  noteIds: readonly string[]
): boolean {
  const selected = new Set(noteIds.map(String));
  return Object.values(beamOverrides.overrides).some((override) =>
    override.noteIds.some((noteId) => selected.has(String(noteId)))
  );
}

function selectionIntersectsCrossStaffBeam(
  crossStaffBeams: NonNullable<OrchestralScoreDocument["crossStaffBeams"]>,
  noteIds: readonly string[]
): boolean {
  const selected = new Set(noteIds.map(String));
  return Object.values(crossStaffBeams.groups).some((group) =>
    group.noteIds.some((noteId) => selected.has(String(noteId)))
  );
}

function fullScoreOnlyDisabled<T extends { anyEnabled: boolean; shortcutsEnabled: boolean }>(
  reason: string,
  base: Omit<T, "anyEnabled" | "shortcutsEnabled">
): T {
  return {
    ...base,
    anyEnabled: false,
    shortcutsEnabled: false,
  } as T;
}

export function resolveFullScoreTupletCommands(input: {
  layoutMode: "part" | "full" | string | undefined;
  interaction: Pick<
    FullScoreInteractionSnapshot,
    "selection" | "notationSelection" | "rangeUniverse"
  >;
  orchestralDocument?: OrchestralScoreDocument | null;
  scoreEditorFocused: boolean;
  textOrInspectorFocused?: boolean;
}): FullScoreTupletCommandAvailability {
  const createTripletTip = CREATE_TRIPLET_TOOLTIP;
  const createRatioTip = CREATE_TUPLET_RATIO_TOOLTIP;
  const removeTip = REMOVE_TUPLET_TOOLTIP;
  const bracketTips = TUPLET_BRACKET_TOOLTIPS;
  const numberTips = TUPLET_NUMBER_TOOLTIPS;
  const ratioPresets = INITIAL_TUPLET_RATIO_PRESETS;

  if (input.layoutMode !== "full") {
    const reason = "Full Score only";
    return fullScoreOnlyDisabled(reason, {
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
    });
  }

  if (input.textOrInspectorFocused) {
    const reason = "Text focus blocks tuplet shortcuts";
    return fullScoreOnlyDisabled(reason, {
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
    });
  }

  const target = resolveFullScoreTupletBeamTarget(input.interaction);
  const noteIds = target.noteIds.map(String);
  const tuplets =
    input.orchestralDocument?.tuplets ?? emptyTupletGroupState();
  const hasRelationSelection =
    target.selectedRelation?.relationType === "tuplet";
  const inTuplet =
    hasRelationSelection ||
    (noteIds.length > 0 && selectionIntersectsTuplet(tuplets, noteIds));
  const mixed = mixedInstrument(input.interaction);

  const canCreate =
    !mixed && noteIds.length >= 2 && target.instrumentId != null;
  const createTriplet = canCreate
    ? enabled(createTripletTip)
    : disabled(
        createTripletTip,
        mixed
          ? "Tuplet requires notes on one instrument"
          : "Select at least two events to create a triplet"
      );
  const createRatio = canCreate
    ? enabled(createRatioTip)
    : disabled(
        createRatioTip,
        mixed
          ? "Tuplet requires notes on one instrument"
          : "Select at least two events to create a tuplet"
      );
  const remove =
    inTuplet || hasRelationSelection
      ? enabled(removeTip)
      : disabled(removeTip, "Selection is not part of an explicit tuplet");

  const displayEnabled = inTuplet || hasRelationSelection;
  const bracket: FullScoreTupletCommandAvailability["bracket"] = {
    auto: displayEnabled
      ? enabled(bracketTips.auto)
      : disabled(
          bracketTips.auto,
          "Selection is not part of an explicit tuplet"
        ),
    show: displayEnabled
      ? enabled(bracketTips.show)
      : disabled(
          bracketTips.show,
          "Selection is not part of an explicit tuplet"
        ),
    hide: displayEnabled
      ? enabled(bracketTips.hide)
      : disabled(
          bracketTips.hide,
          "Selection is not part of an explicit tuplet"
        ),
  };
  const numberDisplay: FullScoreTupletCommandAvailability["numberDisplay"] = {
    number: displayEnabled
      ? enabled(numberTips.number)
      : disabled(
          numberTips.number,
          "Selection is not part of an explicit tuplet"
        ),
    ratio: displayEnabled
      ? enabled(numberTips.ratio)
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
    numberDisplay.ratio.enabled;

  return {
    createTriplet,
    createRatio,
    remove,
    bracket,
    numberDisplay,
    ratioPresets,
    anyEnabled,
    shortcutsEnabled:
      anyEnabled && input.scoreEditorFocused && !input.textOrInspectorFocused,
  };
}

export function resolveFullScoreBeamOverrideCommands(input: {
  layoutMode: "part" | "full" | string | undefined;
  interaction: Pick<
    FullScoreInteractionSnapshot,
    "selection" | "notationSelection" | "rangeUniverse"
  >;
  orchestralDocument?: OrchestralScoreDocument | null;
  scoreEditorFocused: boolean;
  textOrInspectorFocused?: boolean;
}): FullScoreBeamOverrideCommandAvailability {
  const joinTip = BEAM_JOIN_TOOLTIP;
  const breakTip = BEAM_BREAK_TOOLTIP;
  const removeTip = BEAM_REMOVE_TOOLTIP;
  const restoreTip = BEAM_RESTORE_AUTO_TOOLTIP;

  if (input.layoutMode !== "full") {
    const reason = "Full Score only";
    return fullScoreOnlyDisabled(reason, {
      join: disabled(joinTip, reason),
      break: disabled(breakTip, reason),
      remove: disabled(removeTip, reason),
      restoreAuto: disabled(restoreTip, reason),
    });
  }

  if (input.textOrInspectorFocused) {
    const reason = "Text focus blocks beam shortcuts";
    return fullScoreOnlyDisabled(reason, {
      join: disabled(joinTip, reason),
      break: disabled(breakTip, reason),
      remove: disabled(removeTip, reason),
      restoreAuto: disabled(restoreTip, reason),
    });
  }

  const target = resolveFullScoreTupletBeamTarget(input.interaction);
  const noteIds = target.noteIds.map(String);
  const beamOverrides =
    input.orchestralDocument?.beamOverrides ?? emptyBeamOverrideState();
  const hasRelationSelection =
    target.selectedRelation?.relationType === "beam";
  const inOverride =
    hasRelationSelection ||
    (noteIds.length > 0 &&
      selectionIntersectsBeamOverride(beamOverrides, noteIds));
  const mixed = mixedInstrument(input.interaction);

  const join =
    !mixed && noteIds.length >= 2 && target.instrumentId != null
      ? enabled(joinTip)
      : disabled(
          joinTip,
          mixed
            ? "Beam join requires notes on one instrument"
            : "Select at least two notes to beam together"
        );
  const beamBreak =
    !mixed && noteIds.length >= 1 && target.instrumentId != null
      ? enabled(breakTip)
      : disabled(breakTip, "Select a note to break the beam");
  const remove =
    inOverride || hasRelationSelection
      ? enabled(removeTip)
      : disabled(removeTip, "Selection is not part of an explicit beam override");
  const restoreAuto =
    inOverride || hasRelationSelection
      ? enabled(restoreTip)
      : disabled(
          restoreTip,
          "Selection is not part of an explicit beam override"
        );

  const anyEnabled =
    join.enabled ||
    beamBreak.enabled ||
    remove.enabled ||
    restoreAuto.enabled;

  return {
    join,
    break: beamBreak,
    remove,
    restoreAuto,
    anyEnabled,
    shortcutsEnabled:
      anyEnabled && input.scoreEditorFocused && !input.textOrInspectorFocused,
  };
}

export function resolveFullScoreCrossStaffBeamCommands(input: {
  layoutMode: "part" | "full" | string | undefined;
  interaction: Pick<
    FullScoreInteractionSnapshot,
    "selection" | "notationSelection" | "rangeUniverse"
  >;
  orchestralDocument?: OrchestralScoreDocument | null;
  scoreEditorFocused: boolean;
  textOrInspectorFocused?: boolean;
}): FullScoreCrossStaffBeamCommandAvailability {
  const createTip = CREATE_CROSS_STAFF_BEAM_TOOLTIP;
  const removeTip = REMOVE_CROSS_STAFF_BEAM_TOOLTIP;

  if (input.layoutMode !== "full") {
    const reason = "Full Score only";
    return fullScoreOnlyDisabled(reason, {
      create: disabled(createTip, reason),
      remove: disabled(removeTip, reason),
    });
  }

  if (input.textOrInspectorFocused) {
    const reason = "Text focus blocks cross-staff beam shortcuts";
    return fullScoreOnlyDisabled(reason, {
      create: disabled(createTip, reason),
      remove: disabled(removeTip, reason),
    });
  }

  const target = resolveFullScoreTupletBeamTarget(input.interaction);
  const noteIds = target.noteIds.map(String);
  const instrumentId = target.instrumentId;
  const layout =
    instrumentId != null
      ? resolveLegacyPartStaffLayout({
          activeInstrument: String(instrumentId),
          orchestralDocument: input.orchestralDocument,
        })
      : null;

  if (!layout?.isPaired) {
    const reason = "Cross-staff beams require a paired-staff instrument";
    return fullScoreOnlyDisabled(reason, {
      create: disabled(createTip, reason),
      remove: disabled(removeTip, reason),
    });
  }

  const crossStaffBeams =
    input.orchestralDocument?.crossStaffBeams ?? emptyCrossStaffBeamState();
  const hasRelationSelection =
    target.selectedRelation?.relationType === "crossStaffBeam";
  const inBeam =
    hasRelationSelection ||
    (noteIds.length > 0 &&
      selectionIntersectsCrossStaffBeam(crossStaffBeams, noteIds));
  const mixed = mixedInstrument(input.interaction);

  const create =
    !mixed && noteIds.length >= 2 && instrumentId != null
      ? enabled(createTip)
      : disabled(
          createTip,
          mixed
            ? "Cross-staff beam requires notes on one instrument"
            : "Select at least two notes to create a cross-staff beam"
        );
  const remove =
    inBeam || hasRelationSelection
      ? enabled(removeTip)
      : disabled(removeTip, "Selection is not part of a cross-staff beam");

  const anyEnabled = create.enabled || remove.enabled;

  return {
    create,
    remove,
    anyEnabled,
    shortcutsEnabled:
      anyEnabled && input.scoreEditorFocused && !input.textOrInspectorFocused,
  };
}
