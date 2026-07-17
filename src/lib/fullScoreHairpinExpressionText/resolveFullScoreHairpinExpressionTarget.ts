/**
 * Phase 3G.5 — Resolve Full Score hairpin / expression-text command targets.
 */

import { resolveFullScoreRelationTarget } from "@/lib/fullScoreRelation/resolveFullScoreRelationTarget";
import type { FullScoreInteractionSnapshot } from "@/lib/fullScoreInteraction/fullScoreInteractionStore";
import {
  resolveHairpinRangeFromNotes,
  type HairpinAnchorInput,
} from "@/lib/notation/expressive/hairpinCommands";
import { resolveHairpinRangeValidity } from "@/lib/notation/expressive/hairpinCommandPolicy";
import type { ExpressionTextCaretAnchorInput } from "@/lib/notation/expressive/expressionTextCommands";
import type { CanonicalNotationSelection } from "@/lib/notationSelection/types";
import type { ExpressiveMarkType } from "@/types/expressiveMarkHit";
import type { InstrumentId, NoteId } from "@/types/orchestralScore";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { Tracks } from "@/types/music";

export type FullScoreSelectedHairpinExpressionMark = {
  markType: Extract<ExpressiveMarkType, "hairpin" | "expressionText">;
  markId: string;
  instrumentId: InstrumentId;
};

export type FullScoreHairpinExpressionTarget = {
  noteIds: NoteId[];
  instrumentId: InstrumentId | null;
  mixedInstrument: boolean;
  mixedStaff: boolean;
  selectedExpressiveMark: FullScoreSelectedHairpinExpressionMark | null;
  expressionTextCaret: ExpressionTextCaretAnchorInput | null;
  hairpinCaretEnd: HairpinAnchorInput | null;
  hairpinStart: HairpinAnchorInput | null;
  hairpinEnd: HairpinAnchorInput | null;
  caretValid: boolean;
  rangeValid: boolean;
};

function selectedExpressiveMarkFromNotation(
  notationSelection: CanonicalNotationSelection | null
): FullScoreSelectedHairpinExpressionMark | null {
  if (!notationSelection || notationSelection.type !== "expressiveMark") {
    return null;
  }
  if (
    notationSelection.markType !== "hairpin" &&
    notationSelection.markType !== "expressionText"
  ) {
    return null;
  }
  return {
    markType: notationSelection.markType,
    markId: notationSelection.markId,
    instrumentId: notationSelection.instrumentId,
  };
}

function caretFromInteraction(
  interaction: Pick<FullScoreInteractionSnapshot, "caret">
): ExpressionTextCaretAnchorInput | null {
  const caret = interaction.caret;
  if (!caret || !caret.visible) return null;
  return {
    instrumentId: caret.instrumentId,
    staffId: caret.staffId,
    measureId: caret.measureId,
    position: caret.position,
  };
}

function hairpinRangeFromSelection(
  interaction: Pick<FullScoreInteractionSnapshot, "selection">
): {
  start: HairpinAnchorInput | null;
  end: HairpinAnchorInput | null;
  mixedStaff: boolean;
  mixedInstrument: boolean;
} {
  if (interaction.selection.mode !== "range" || !interaction.selection.range) {
    return {
      start: null,
      end: null,
      mixedStaff: false,
      mixedInstrument: false,
    };
  }
  const range = interaction.selection.range;
  const startStaff = String(range.start.staffId);
  const endStaff = String(range.end.staffId);
  const startInst = String(range.start.instrumentId);
  const endInst = String(range.end.instrumentId);
  return {
    start: {
      instrumentId: range.start.instrumentId,
      staffId: range.start.staffId,
      measureId: range.start.measureId,
      position: range.start.position,
    },
    end: {
      instrumentId: range.end.instrumentId,
      staffId: range.end.staffId,
      measureId: range.end.measureId,
      position: range.end.position,
    },
    mixedStaff: startStaff !== endStaff || range.staffIds.length > 1,
    mixedInstrument:
      startInst !== endInst || range.instrumentIds.length > 1,
  };
}

export function resolveFullScoreHairpinExpressionTarget(input: {
  interaction: Pick<
    FullScoreInteractionSnapshot,
    "selection" | "notationSelection" | "rangeUniverse" | "caret"
  >;
  tracks?: Tracks | null;
  document?: OrchestralScoreDocument | null;
  hairpinRangeStart?: HairpinAnchorInput | null;
}): FullScoreHairpinExpressionTarget {
  const base = resolveFullScoreRelationTarget(input.interaction);
  const mixedInstrument =
    input.interaction.selection.selectedEntities.length > 0 &&
    new Set(
      input.interaction.selection.selectedEntities.map((e) =>
        String(e.instrumentId)
      )
    ).size > 1;

  const rangeSelection = hairpinRangeFromSelection(input.interaction);
  const mixedStaff = rangeSelection.mixedStaff;

  const expressionTextCaret = caretFromInteraction(input.interaction);
  const hairpinCaretEnd = expressionTextCaret;
  const caretValid =
    expressionTextCaret != null &&
    Boolean(expressionTextCaret.instrumentId) &&
    Boolean(expressionTextCaret.staffId) &&
    Boolean(expressionTextCaret.measureId) &&
    expressionTextCaret.position != null;

  let hairpinStart = rangeSelection.start;
  let hairpinEnd = rangeSelection.end;

  if (
    (!hairpinStart || !hairpinEnd) &&
    input.hairpinRangeStart &&
    hairpinCaretEnd
  ) {
    hairpinStart = input.hairpinRangeStart;
    hairpinEnd = hairpinCaretEnd;
  }

  if (
    (!hairpinStart || !hairpinEnd) &&
    base.noteIds.length >= 2 &&
    base.instrumentId &&
    input.tracks &&
    input.document
  ) {
    const fromNotes = resolveHairpinRangeFromNotes({
      noteIds: base.noteIds.map(String),
      tracks: input.tracks,
      instrumentId: String(base.instrumentId),
      document: input.document,
      noteRouting: input.document.noteRouting,
    });
    hairpinStart = fromNotes.start;
    hairpinEnd = fromNotes.end;
  }

  const rangeValid =
    hairpinStart != null &&
    hairpinEnd != null &&
    !mixedStaff &&
    !mixedInstrument &&
    !rangeSelection.mixedInstrument &&
    resolveHairpinRangeValidity({
      start: hairpinStart,
      end: hairpinEnd,
      document: input.document ?? undefined,
    }).valid;

  return {
    noteIds: base.noteIds,
    instrumentId:
      mixedInstrument || rangeSelection.mixedInstrument
        ? null
        : base.instrumentId ??
          selectedExpressiveMarkFromNotation(input.interaction.notationSelection)
            ?.instrumentId ??
          null,
    mixedInstrument: mixedInstrument || rangeSelection.mixedInstrument,
    mixedStaff,
    selectedExpressiveMark: selectedExpressiveMarkFromNotation(
      input.interaction.notationSelection
    ),
    expressionTextCaret,
    hairpinCaretEnd,
    caretValid,
    hairpinStart,
    hairpinEnd,
    rangeValid,
  };
}

export { tracksUnchanged } from "@/lib/fullScoreRelation/resolveFullScoreRelationTarget";
