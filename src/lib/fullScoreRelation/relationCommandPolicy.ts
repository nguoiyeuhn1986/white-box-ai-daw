/**
 * Phase 3G.2 — Full Score tie/slur command availability.
 */

import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { RelationPlacement } from "@/types/notationTie";
import { emptySlurRelationState } from "@/types/notationSlur";
import { emptyTieRelationState } from "@/types/notationTie";
import type { FullScoreInteractionSnapshot } from "@/lib/fullScoreInteraction/fullScoreInteractionStore";
import {
  CREATE_SLUR_TOOLTIP,
  REMOVE_SLUR_TOOLTIP,
  SLUR_PLACEMENT_TOOLTIPS,
} from "@/lib/notation/slurCommandPolicy";
import {
  CREATE_TIE_TOOLTIP,
  REMOVE_TIE_TOOLTIP,
  TIE_PLACEMENT_TOOLTIPS,
} from "@/lib/notation/tieCommandPolicy";
import { resolveFullScoreRelationTarget } from "./resolveFullScoreRelationTarget";

export type FullScoreRelationCommandState = {
  enabled: boolean;
  tooltip: string;
  disabledReason?: string;
};

export type FullScoreTieCommandAvailability = {
  create: FullScoreRelationCommandState;
  remove: FullScoreRelationCommandState;
  placement: Record<RelationPlacement, FullScoreRelationCommandState>;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
};

export type FullScoreSlurCommandAvailability = {
  create: FullScoreRelationCommandState;
  remove: FullScoreRelationCommandState;
  placement: Record<RelationPlacement, FullScoreRelationCommandState>;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
};

function disabled(tooltip: string, reason: string): FullScoreRelationCommandState {
  return { enabled: false, tooltip, disabledReason: reason };
}

function enabled(tooltip: string): FullScoreRelationCommandState {
  return { enabled: true, tooltip };
}

function selectionIntersectsTie(
  ties: NonNullable<OrchestralScoreDocument["ties"]>,
  noteIds: readonly string[]
): boolean {
  const selected = new Set(noteIds.map(String));
  return Object.values(ties.ties).some(
    (tie) =>
      selected.has(String(tie.fromNoteId)) ||
      selected.has(String(tie.toNoteId))
  );
}

function selectionIntersectsSlur(
  slurs: NonNullable<OrchestralScoreDocument["slurs"]>,
  noteIds: readonly string[]
): boolean {
  const selected = new Set(noteIds.map(String));
  return Object.values(slurs.slurs).some(
    (slur) =>
      selected.has(String(slur.startNoteId)) ||
      selected.has(String(slur.endNoteId))
  );
}

export function resolveFullScoreTieCommands(input: {
  layoutMode: "part" | "full" | string | undefined;
  interaction: Pick<
    FullScoreInteractionSnapshot,
    "selection" | "notationSelection" | "rangeUniverse"
  >;
  orchestralDocument?: OrchestralScoreDocument | null;
  scoreEditorFocused: boolean;
  textOrInspectorFocused?: boolean;
}): FullScoreTieCommandAvailability {
  const createTip = CREATE_TIE_TOOLTIP;
  const removeTip = REMOVE_TIE_TOOLTIP;
  const placementTips = TIE_PLACEMENT_TOOLTIPS;

  if (input.layoutMode !== "full") {
    const reason = "Full Score only";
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

  if (input.textOrInspectorFocused) {
    const reason = "Text focus blocks relation shortcuts";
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

  const target = resolveFullScoreRelationTarget(input.interaction);
  const ties = input.orchestralDocument?.ties ?? emptyTieRelationState();
  const noteIds = target.noteIds.map(String);
  const hasRelationSelection =
    target.selectedRelation?.relationType === "tie";
  const inTie =
    hasRelationSelection ||
    (noteIds.length > 0 && selectionIntersectsTie(ties, noteIds));

  const mixedInstrument =
    input.interaction.selection.selectedEntities.length > 0 &&
    new Set(
      input.interaction.selection.selectedEntities.map((e) =>
        String(e.instrumentId)
      )
    ).size > 1;

  const create =
    !mixedInstrument &&
    noteIds.length === 2 &&
    target.instrumentId != null
      ? enabled(createTip)
      : disabled(
          createTip,
          mixedInstrument
            ? "Tie requires notes on one instrument"
            : "Select exactly two notes to create a tie"
        );

  const remove =
    inTie || hasRelationSelection
      ? enabled(removeTip)
      : disabled(removeTip, "Selection is not part of an explicit tie");

  const placementEnabled = inTie || hasRelationSelection;
  const placement: FullScoreTieCommandAvailability["placement"] = {
    auto: placementEnabled
      ? enabled(placementTips.auto)
      : disabled(placementTips.auto, "Selection is not part of an explicit tie"),
    above: placementEnabled
      ? enabled(placementTips.above)
      : disabled(placementTips.above, "Selection is not part of an explicit tie"),
    below: placementEnabled
      ? enabled(placementTips.below)
      : disabled(placementTips.below, "Selection is not part of an explicit tie"),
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
    shortcutsEnabled:
      anyEnabled && input.scoreEditorFocused && !input.textOrInspectorFocused,
  };
}

export function resolveFullScoreSlurCommands(input: {
  layoutMode: "part" | "full" | string | undefined;
  interaction: Pick<
    FullScoreInteractionSnapshot,
    "selection" | "notationSelection" | "rangeUniverse"
  >;
  orchestralDocument?: OrchestralScoreDocument | null;
  scoreEditorFocused: boolean;
  textOrInspectorFocused?: boolean;
}): FullScoreSlurCommandAvailability {
  const createTip = CREATE_SLUR_TOOLTIP;
  const removeTip = REMOVE_SLUR_TOOLTIP;
  const placementTips = SLUR_PLACEMENT_TOOLTIPS;

  if (input.layoutMode !== "full") {
    const reason = "Full Score only";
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

  if (input.textOrInspectorFocused) {
    const reason = "Text focus blocks relation shortcuts";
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

  const target = resolveFullScoreRelationTarget(input.interaction);
  const slurs = input.orchestralDocument?.slurs ?? emptySlurRelationState();
  const noteIds = target.noteIds.map(String);
  const hasRelationSelection =
    target.selectedRelation?.relationType === "slur";
  const inSlur =
    hasRelationSelection ||
    (noteIds.length > 0 && selectionIntersectsSlur(slurs, noteIds));

  const mixedInstrument =
    input.interaction.selection.selectedEntities.length > 0 &&
    new Set(
      input.interaction.selection.selectedEntities.map((e) =>
        String(e.instrumentId)
      )
    ).size > 1;

  const create =
    !mixedInstrument &&
    noteIds.length >= 2 &&
    target.instrumentId != null
      ? enabled(createTip)
      : disabled(
          createTip,
          mixedInstrument
            ? "Slur requires notes on one instrument"
            : "Select at least two notes to create a slur"
        );

  const remove =
    inSlur || hasRelationSelection
      ? enabled(removeTip)
      : disabled(removeTip, "Selection is not part of an explicit slur");

  const placementEnabled = inSlur || hasRelationSelection;
  const placement: FullScoreSlurCommandAvailability["placement"] = {
    auto: placementEnabled
      ? enabled(placementTips.auto)
      : disabled(placementTips.auto, "Selection is not part of an explicit slur"),
    above: placementEnabled
      ? enabled(placementTips.above)
      : disabled(placementTips.above, "Selection is not part of an explicit slur"),
    below: placementEnabled
      ? enabled(placementTips.below)
      : disabled(placementTips.below, "Selection is not part of an explicit slur"),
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
    shortcutsEnabled:
      anyEnabled && input.scoreEditorFocused && !input.textOrInspectorFocused,
  };
}

export function listFullScoreTieCommands(): {
  kind: "create" | "remove";
  label: string;
  shortcut: string;
}[] {
  return [
    { kind: "create", label: "Tie Notes", shortcut: "Ctrl+Alt+T" },
    { kind: "remove", label: "Remove Tie", shortcut: "Ctrl+Shift+Alt+T" },
  ];
}

export function listFullScoreSlurCommands(): {
  kind: "create" | "remove";
  label: string;
  shortcut: string;
}[] {
  return [
    { kind: "create", label: "Add Slur", shortcut: "Ctrl+Alt+S" },
    { kind: "remove", label: "Remove Slur", shortcut: "Ctrl+Shift+Alt+S" },
  ];
}
