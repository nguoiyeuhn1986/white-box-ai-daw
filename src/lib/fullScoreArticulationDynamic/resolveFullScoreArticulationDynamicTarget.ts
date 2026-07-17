/**
 * Phase 3G.4 — Resolve Full Score articulation/dynamic command targets.
 */

import { resolveFullScoreRelationTarget } from "@/lib/fullScoreRelation/resolveFullScoreRelationTarget";
import type { FullScoreInteractionSnapshot } from "@/lib/fullScoreInteraction/fullScoreInteractionStore";
import type { DynamicCaretAnchorInput } from "@/lib/notation/expressive/dynamicCommands";
import type { CanonicalNotationSelection } from "@/lib/notationSelection/types";
import type { ExpressiveMarkType } from "@/types/expressiveMarkHit";
import type { InstrumentId } from "@/types/orchestralScore";
import type { NoteId } from "@/types/orchestralScore";

export type FullScoreSelectedExpressiveMark = {
  markType: Extract<ExpressiveMarkType, "articulation" | "dynamic">;
  markId: string;
  instrumentId: InstrumentId;
};

export type FullScoreArticulationDynamicTarget = {
  noteIds: NoteId[];
  instrumentId: InstrumentId | null;
  mixedInstrument: boolean;
  selectedExpressiveMark: FullScoreSelectedExpressiveMark | null;
  dynamicCaret: DynamicCaretAnchorInput | null;
  caretValid: boolean;
};

function selectedExpressiveMarkFromNotation(
  notationSelection: CanonicalNotationSelection | null
): FullScoreSelectedExpressiveMark | null {
  if (!notationSelection || notationSelection.type !== "expressiveMark") {
    return null;
  }
  if (
    notationSelection.markType !== "articulation" &&
    notationSelection.markType !== "dynamic"
  ) {
    return null;
  }
  return {
    markType: notationSelection.markType,
    markId: notationSelection.markId,
    instrumentId: notationSelection.instrumentId,
  };
}

function dynamicCaretFromInteraction(
  interaction: Pick<FullScoreInteractionSnapshot, "caret">
): DynamicCaretAnchorInput | null {
  const caret = interaction.caret;
  if (!caret || !caret.visible) return null;
  return {
    instrumentId: caret.instrumentId,
    staffId: caret.staffId,
    measureId: caret.measureId,
    position: caret.position,
  };
}

export function resolveFullScoreArticulationDynamicTarget(
  interaction: Pick<
    FullScoreInteractionSnapshot,
    "selection" | "notationSelection" | "rangeUniverse" | "caret"
  >
): FullScoreArticulationDynamicTarget {
  const base = resolveFullScoreRelationTarget(interaction);
  const mixedInstrument =
    interaction.selection.selectedEntities.length > 0 &&
    new Set(
      interaction.selection.selectedEntities.map((e) =>
        String(e.instrumentId)
      )
    ).size > 1;
  const dynamicCaret = dynamicCaretFromInteraction(interaction);
  const caretValid =
    dynamicCaret != null &&
    Boolean(dynamicCaret.instrumentId) &&
    Boolean(dynamicCaret.staffId) &&
    Boolean(dynamicCaret.measureId) &&
    dynamicCaret.position != null;

  return {
    noteIds: base.noteIds,
    instrumentId:
      mixedInstrument
        ? null
        : base.instrumentId ??
          selectedExpressiveMarkFromNotation(interaction.notationSelection)
            ?.instrumentId ??
          null,
    mixedInstrument,
    selectedExpressiveMark: selectedExpressiveMarkFromNotation(
      interaction.notationSelection
    ),
    dynamicCaret,
    caretValid,
  };
}

export { tracksUnchanged } from "@/lib/fullScoreRelation/resolveFullScoreRelationTarget";
