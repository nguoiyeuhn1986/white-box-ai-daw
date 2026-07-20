/**
 * Phase 6.3 — Tie, slur, and tuplet relation interpretation.
 */

import type { NoteId } from "@/types/orchestralScore";
import type { CanonicalPitch } from "@/lib/fullScoreGeneration/types";
import { canonicalPitchToMidi } from "@/lib/fullScoreGeneration/registerPitchMath";
import type { SlurRelationState } from "@/types/notationSlur";
import type { TieRelationState } from "@/types/notationTie";
import type { TupletGroupState } from "@/types/notationTuplet";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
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
  /** Additional whole-note duration absorbed from tie successors. */
  tieExtensionDuration?: import("@/types/scorePosition").Rational;
};

export function buildNoteRelationIndex(input: {
  noteIds: readonly NoteId[];
  tieState?: TieRelationState;
  slurState?: SlurRelationState;
  tupletState?: TupletGroupState;
  pitchByNoteId?: ReadonlyMap<string, CanonicalPitch>;
  durationByNoteId?: ReadonlyMap<
    string,
    import("@/types/scorePosition").Rational
  >;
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

      if (input.pitchByNoteId) {
        const fromPitch = input.pitchByNoteId.get(from);
        const toPitch = input.pitchByNoteId.get(to);
        if (
          fromPitch &&
          toPitch &&
          canonicalPitchToMidi(fromPitch) !== canonicalPitchToMidi(toPitch)
        ) {
          input.diagnostics.push(
            playbackDiagnostic(
              PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_TIE_CHAIN_INVALID,
              "warning",
              `Tie "${String(tie.id)}" pitch mismatch`,
              [String(tie.id), from, to]
            )
          );
          continue;
        }
      }

      const fromState = index.get(from);
      const toState = index.get(to);
      if (!fromState || !toState) continue;
      fromState.tiedToNext = true;
      toState.tiedFromPrevious = true;

      const successorDuration = input.durationByNoteId?.get(to);
      if (successorDuration) {
        const existing = fromState.tieExtensionDuration ?? {
          numerator: 0,
          denominator: 1,
        };
        fromState.tieExtensionDuration = addRational(existing, successorDuration);
      }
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

function addRational(
  a: import("@/types/scorePosition").Rational,
  b: import("@/types/scorePosition").Rational
): import("@/types/scorePosition").Rational {
  const an = normalizeRational(a);
  const bn = normalizeRational(b);
  return normalizeRational({
    numerator: an.numerator * bn.denominator + bn.numerator * an.denominator,
    denominator: an.denominator * bn.denominator,
  });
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

export function addDuration(
  a: import("@/types/scorePosition").Rational,
  b: import("@/types/scorePosition").Rational
): import("@/types/scorePosition").Rational {
  return addRational(a, b);
}
