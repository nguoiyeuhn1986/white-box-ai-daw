/**
 * Phase 3G.6 — Resolve Full Score pedal / ottava / tremolo command targets.
 */

import { resolveFullScoreRelationTarget } from "@/lib/fullScoreRelation/resolveFullScoreRelationTarget";
import type { FullScoreInteractionSnapshot } from "@/lib/fullScoreInteraction/fullScoreInteractionStore";
import {
  resolveHairpinRangeFromNotes,
  type HairpinAnchorInput,
} from "@/lib/notation/expressive/hairpinCommands";
import { resolvePedalRangeValidity } from "@/lib/notation/performance/pedalCommandPolicy";
import { resolveOttavaRangeValidity } from "@/lib/notation/performance/ottavaCommandPolicy";
import type { CanonicalNotationSelection } from "@/lib/notationSelection/types";
import type { PerformanceMarkType } from "@/types/performanceMarkHit";
import type { InstrumentId, NoteId, OrchestralScoreDocument } from "@/types/orchestralScore";
import type { Tracks } from "@/types/music";

export type SpanAnchorInput = HairpinAnchorInput;

export type FullScoreSelectedPerformanceMark = {
  markType: Extract<PerformanceMarkType, "pedal" | "ottava" | "tremolo">;
  markId: string;
  instrumentId: InstrumentId;
};

export type FullScorePedalOttavaTremoloTarget = {
  noteIds: NoteId[];
  instrumentId: InstrumentId | null;
  mixedInstrument: boolean;
  mixedStaff: boolean;
  selectedPerformanceMark: FullScoreSelectedPerformanceMark | null;
  spanCaretEnd: SpanAnchorInput | null;
  spanStart: SpanAnchorInput | null;
  spanEnd: SpanAnchorInput | null;
  caretValid: boolean;
  pedalRangeValid: boolean;
  ottavaRangeValid: boolean;
};

function selectedPerformanceMarkFromNotation(
  notationSelection: CanonicalNotationSelection | null
): FullScoreSelectedPerformanceMark | null {
  if (!notationSelection || notationSelection.type !== "performanceMark") {
    return null;
  }
  if (
    notationSelection.markType !== "pedal" &&
    notationSelection.markType !== "ottava" &&
    notationSelection.markType !== "tremolo"
  ) {
    return null;
  }
  return {
    markType: notationSelection.markType,
    markId: notationSelection.markId,
    instrumentId: notationSelection.instrumentId,
  };
}

function spanCaretFromInteraction(
  interaction: Pick<FullScoreInteractionSnapshot, "caret">
): SpanAnchorInput | null {
  const caret = interaction.caret;
  if (!caret || !caret.visible) return null;
  return {
    instrumentId: caret.instrumentId,
    staffId: caret.staffId,
    measureId: caret.measureId,
    position: caret.position,
  };
}

function spanRangeFromSelection(
  interaction: Pick<FullScoreInteractionSnapshot, "selection">
): {
  start: SpanAnchorInput | null;
  end: SpanAnchorInput | null;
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

export function resolveFullScorePedalOttavaTremoloTarget(input: {
  interaction: Pick<
    FullScoreInteractionSnapshot,
    "selection" | "notationSelection" | "rangeUniverse" | "caret"
  >;
  tracks?: Tracks | null;
  document?: OrchestralScoreDocument | null;
  pedalRangeStart?: SpanAnchorInput | null;
  ottavaRangeStart?: SpanAnchorInput | null;
}): FullScorePedalOttavaTremoloTarget {
  const base = resolveFullScoreRelationTarget(input.interaction);
  const mixedInstrument =
    input.interaction.selection.selectedEntities.length > 0 &&
    new Set(
      input.interaction.selection.selectedEntities.map((e) =>
        String(e.instrumentId)
      )
    ).size > 1;

  const rangeSelection = spanRangeFromSelection(input.interaction);
  const mixedStaff = rangeSelection.mixedStaff;

  const spanCaretEnd = spanCaretFromInteraction(input.interaction);
  const caretValid =
    spanCaretEnd != null &&
    Boolean(spanCaretEnd.instrumentId) &&
    Boolean(spanCaretEnd.staffId) &&
    Boolean(spanCaretEnd.measureId) &&
    spanCaretEnd.position != null;

  let spanStart = rangeSelection.start;
  let spanEnd = rangeSelection.end;

  if ((!spanStart || !spanEnd) && input.pedalRangeStart && spanCaretEnd) {
    spanStart = input.pedalRangeStart;
    spanEnd = spanCaretEnd;
  }

  if (
    (!spanStart || !spanEnd) &&
    input.ottavaRangeStart &&
    spanCaretEnd &&
    !input.pedalRangeStart
  ) {
    spanStart = input.ottavaRangeStart;
    spanEnd = spanCaretEnd;
  }

  if (
    (!spanStart || !spanEnd) &&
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
    spanStart = fromNotes.start;
    spanEnd = fromNotes.end;
  }

  const pedalRangeValid =
    spanStart != null &&
    spanEnd != null &&
    !mixedStaff &&
    !mixedInstrument &&
    !rangeSelection.mixedInstrument &&
    resolvePedalRangeValidity({
      start: spanStart,
      end: spanEnd,
      document: input.document ?? undefined,
    }).valid;

  const ottavaRangeValid =
    spanStart != null &&
    spanEnd != null &&
    !mixedStaff &&
    !mixedInstrument &&
    !rangeSelection.mixedInstrument &&
    resolveOttavaRangeValidity({
      start: spanStart,
      end: spanEnd,
      document: input.document ?? undefined,
    }).valid;

  return {
    noteIds: base.noteIds,
    instrumentId:
      mixedInstrument || rangeSelection.mixedInstrument
        ? null
        : base.instrumentId ??
          selectedPerformanceMarkFromNotation(input.interaction.notationSelection)
            ?.instrumentId ??
          null,
    mixedInstrument: mixedInstrument || rangeSelection.mixedInstrument,
    mixedStaff,
    selectedPerformanceMark: selectedPerformanceMarkFromNotation(
      input.interaction.notationSelection
    ),
    spanCaretEnd,
    caretValid,
    spanStart,
    spanEnd,
    pedalRangeValid,
    ottavaRangeValid,
  };
}

export { tracksUnchanged } from "@/lib/fullScoreRelation/resolveFullScoreRelationTarget";
