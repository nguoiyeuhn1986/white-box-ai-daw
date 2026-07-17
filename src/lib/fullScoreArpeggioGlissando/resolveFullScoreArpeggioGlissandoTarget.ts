/**
 * Phase 3G.7 — Resolve Full Score arpeggio / glissando command targets.
 */

import { resolveFullScoreRelationTarget } from "@/lib/fullScoreRelation/resolveFullScoreRelationTarget";
import type { FullScoreInteractionSnapshot } from "@/lib/fullScoreInteraction/fullScoreInteractionStore";
import type { CanonicalNotationSelection } from "@/lib/notationSelection/types";
import type { PerformanceMarkType } from "@/types/performanceMarkHit";
import type {
  InstrumentId,
  NoteId,
  OrchestralScoreDocument,
} from "@/types/orchestralScore";
import type { Tracks } from "@/types/music";

export type FullScoreSelectedArpeggioGlissandoMark = {
  markType: Extract<PerformanceMarkType, "arpeggio" | "glissando">;
  markId: string;
  instrumentId: InstrumentId;
};

export type FullScoreArpeggioGlissandoTarget = {
  noteIds: NoteId[];
  instrumentId: InstrumentId | null;
  mixedInstrument: boolean;
  selectedPerformanceMark: FullScoreSelectedArpeggioGlissandoMark | null;
  arpeggioAvailable: boolean;
  glissandoAvailable: boolean;
};

function selectedMarkFromNotation(
  notationSelection: CanonicalNotationSelection | null
): FullScoreSelectedArpeggioGlissandoMark | null {
  if (!notationSelection || notationSelection.type !== "performanceMark") {
    return null;
  }
  if (
    notationSelection.markType !== "arpeggio" &&
    notationSelection.markType !== "glissando"
  ) {
    return null;
  }
  return {
    markType: notationSelection.markType,
    markId: notationSelection.markId,
    instrumentId: notationSelection.instrumentId,
  };
}

export function resolveFullScoreArpeggioGlissandoTarget(input: {
  interaction: Pick<
    FullScoreInteractionSnapshot,
    "selection" | "notationSelection" | "rangeUniverse" | "caret"
  >;
  tracks?: Tracks | null;
  document?: OrchestralScoreDocument | null;
}): FullScoreArpeggioGlissandoTarget {
  void input.tracks;
  void input.document;
  const base = resolveFullScoreRelationTarget(input.interaction);
  const mixedInstrument =
    input.interaction.selection.selectedEntities.length > 0 &&
    new Set(
      input.interaction.selection.selectedEntities.map((e) =>
        String(e.instrumentId)
      )
    ).size > 1;

  const uniqueNoteCount = base.noteIds.length;
  const instrumentId =
    mixedInstrument
      ? null
      : base.instrumentId ??
        selectedMarkFromNotation(input.interaction.notationSelection)
          ?.instrumentId ??
        null;

  return {
    noteIds: base.noteIds,
    instrumentId,
    mixedInstrument,
    selectedPerformanceMark: selectedMarkFromNotation(
      input.interaction.notationSelection
    ),
    arpeggioAvailable:
      uniqueNoteCount >= 2 && !mixedInstrument && Boolean(instrumentId),
    glissandoAvailable:
      uniqueNoteCount === 2 && !mixedInstrument && Boolean(instrumentId),
  };
}

export { tracksUnchanged } from "@/lib/fullScoreRelation/resolveFullScoreRelationTarget";
