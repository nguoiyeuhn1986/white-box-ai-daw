/**
 * Phase 6.3 — Tie, slur, and tuplet relation interpretation.
 */

import type { NoteId } from "@/types/orchestralScore";
import type { SlurRelationState } from "@/types/notationSlur";
import type { TieRelationState } from "@/types/notationTie";
import type { TupletGroupState } from "@/types/notationTuplet";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  type PlaybackDiagnostic,
} from "./diagnostics";
import type { InterpretedTupletParams } from "./interpretationTypes";

export type NoteRelationState = {
  tiedFromPrevious: boolean;
  tiedToNext: boolean;
  legatoFromPrevious: boolean;
  legatoToNext: boolean;
  tuplet?: InterpretedTupletParams;
};

export function buildNoteRelationIndex(input: {
  noteIds: readonly NoteId[];
  tieState?: TieRelationState;
  slurState?: SlurRelationState;
  tupletState?: TupletGroupState;
  diagnostics: PlaybackDiagnostic[];
}): ReadonlyMap<string, NoteRelationState> {
  const index = new Map<string, NoteRelationState>();
  const noteSet = new Set(input.noteIds.map(String));

  for (const noteId of input.noteIds) {
    index.set(String(noteId), {
      tiedFromPrevious: false,
      tiedToNext: false,
      legatoFromPrevious: false,
      legatoToNext: false,
    });
  }

  if (input.tieState) {
    for (const tie of Object.values(input.tieState.ties)) {
      const from = String(tie.fromNoteId);
      const to = String(tie.toNoteId);
      if (!noteSet.has(from) || !noteSet.has(to)) continue;
      const fromState = index.get(from);
      const toState = index.get(to);
      if (!fromState || !toState) continue;
      fromState.tiedToNext = true;
      toState.tiedFromPrevious = true;
    }
  }

  if (input.slurState) {
    for (const slur of Object.values(input.slurState.slurs)) {
      const from = String(slur.startNoteId);
      const to = String(slur.endNoteId);
      if (!noteSet.has(from) || !noteSet.has(to)) continue;
      const fromState = index.get(from);
      const toState = index.get(to);
      if (!fromState || !toState) continue;
      fromState.legatoToNext = true;
      toState.legatoFromPrevious = true;
    }
  }

  if (input.tupletState) {
    for (const tuplet of Object.values(input.tupletState.tuplets)) {
      if (tuplet.actualNotes <= 0 || tuplet.normalNotes <= 0) {
        input.diagnostics.push(
          playbackDiagnostic(
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_INTERPRETATION_RELATION_INVALID,
            "warning",
            `Tuplet "${String(tuplet.id)}" has invalid ratio`,
            [String(tuplet.id)]
          )
        );
        continue;
      }
      const params: InterpretedTupletParams = Object.freeze({
        tupletId: String(tuplet.id),
        actualNotes: tuplet.actualNotes,
        normalNotes: tuplet.normalNotes,
      });
      for (const noteId of tuplet.noteIds) {
        const state = index.get(String(noteId));
        if (state) state.tuplet = params;
      }
    }
  }

  return index;
}

export function scaleDurationByArticulation(
  duration: import("@/types/scorePosition").Rational,
  durationScale: number
): import("@/types/scorePosition").Rational {
  const scale = Math.max(0.05, Math.min(2, durationScale));
  return Object.freeze({
    numerator: Math.round(duration.numerator * scale * 1000),
    denominator: duration.denominator * 1000,
  });
}
