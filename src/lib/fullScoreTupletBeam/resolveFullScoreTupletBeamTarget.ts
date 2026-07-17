/**
 * Phase 3G.3 — Resolve Full Score tuplet/beam command targets from interaction state.
 */

import { resolveFullScoreRelationTarget } from "@/lib/fullScoreRelation/resolveFullScoreRelationTarget";
import type { FullScoreInteractionSnapshot } from "@/lib/fullScoreInteraction/fullScoreInteractionStore";
import type { CanonicalNotationSelection } from "@/lib/notationSelection/types";
import type { InstrumentId } from "@/types/orchestralScore";
import type { NoteId } from "@/types/orchestralScore";

export type FullScoreRhythmicRelationType = "tuplet" | "beam" | "crossStaffBeam";

export type FullScoreTupletBeamTarget = {
  noteIds: NoteId[];
  instrumentId: InstrumentId | null;
  selectedRelation: {
    relationType: FullScoreRhythmicRelationType;
    relationId: string;
    instrumentId: InstrumentId;
  } | null;
};

function selectedRhythmicRelationFromNotation(
  notationSelection: CanonicalNotationSelection | null
): FullScoreTupletBeamTarget["selectedRelation"] {
  if (!notationSelection || notationSelection.type !== "relation") return null;
  if (
    notationSelection.relationType !== "tuplet" &&
    notationSelection.relationType !== "beam" &&
    notationSelection.relationType !== "crossStaffBeam"
  ) {
    return null;
  }
  return {
    relationType: notationSelection.relationType,
    relationId: notationSelection.relationId,
    instrumentId: notationSelection.instrumentId,
  };
}

export function resolveFullScoreTupletBeamTarget(
  interaction: Pick<
    FullScoreInteractionSnapshot,
    "selection" | "notationSelection" | "rangeUniverse"
  >
): FullScoreTupletBeamTarget {
  const base = resolveFullScoreRelationTarget(interaction);
  const selectedRelation = selectedRhythmicRelationFromNotation(
    interaction.notationSelection
  );
  return {
    noteIds: base.noteIds,
    instrumentId:
      base.instrumentId ?? selectedRelation?.instrumentId ?? null,
    selectedRelation,
  };
}

export { tracksUnchanged } from "@/lib/fullScoreRelation/resolveFullScoreRelationTarget";
