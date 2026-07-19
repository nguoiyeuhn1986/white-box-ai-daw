/**
 * Phase 4.2 / 4.3 — Project note arrays for written/concert display without mutation.
 *
 * Phase 4.3: optional per-note transposition so written pitch uses the effective
 * instrument at each note onset (instrument-change timeline).
 */

import type { Note } from "@/types/music";
import type { Transposition } from "@/types/orchestralScore";
import {
  isWrittenPitchMode,
  type AnyPitchModeInput,
} from "@/lib/orchestralScore/transposition/pitchMode";
import { writtenPitchStringFromConcert } from "@/lib/orchestralScore/transposition/pitchDisplay";

export type NoteTranspositionResolver = (
  note: Note
) => Transposition | null | undefined;

function isIdentityTransposition(
  transposition: Transposition | null | undefined
): boolean {
  return (
    !transposition ||
    (transposition.chromaticSemitones === 0 &&
      transposition.diatonicSteps === 0)
  );
}

/**
 * Return notes with pitches projected for the active pitch mode.
 * Original note objects are never mutated; concert mode returns the same array.
 *
 * When `transpositionForNote` is provided, each note uses its resolved
 * transposition (effective instrument at onset). Otherwise the staff-level
 * `transposition` applies to every note.
 */
export function projectNotesForPitchDisplay(
  notes: readonly Note[],
  transposition: Transposition | null | undefined,
  pitchMode: AnyPitchModeInput,
  options?: {
    transpositionForNote?: NoteTranspositionResolver;
  }
): Note[] {
  if (!isWrittenPitchMode(pitchMode)) {
    return notes as Note[];
  }

  const perNote = options?.transpositionForNote;
  if (!perNote && isIdentityTransposition(transposition)) {
    return notes as Note[];
  }
  if (!perNote && !transposition) {
    return notes as Note[];
  }

  return notes.map((note) => {
    const active = perNote?.(note) ?? transposition;
    if (isIdentityTransposition(active) || !active) return note;
    const written = writtenPitchStringFromConcert(note.pitch, active);
    if (!written || written === note.pitch) return note;
    return { ...note, pitch: written };
  });
}
