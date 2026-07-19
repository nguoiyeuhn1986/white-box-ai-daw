/**
 * Phase 4.2 — Project note arrays for written/concert display without mutation.
 */

import type { Note } from "@/types/music";
import type { Transposition } from "@/types/orchestralScore";
import {
  isWrittenPitchMode,
  type AnyPitchModeInput,
} from "@/lib/orchestralScore/transposition/pitchMode";
import { writtenPitchStringFromConcert } from "@/lib/orchestralScore/transposition/pitchDisplay";

/**
 * Return notes with pitches projected for the active pitch mode.
 * Original note objects are never mutated; concert mode returns the same array.
 */
export function projectNotesForPitchDisplay(
  notes: readonly Note[],
  transposition: Transposition | null | undefined,
  pitchMode: AnyPitchModeInput
): Note[] {
  if (!isWrittenPitchMode(pitchMode) || !transposition) {
    return notes as Note[];
  }
  if (
    transposition.chromaticSemitones === 0 &&
    transposition.diatonicSteps === 0
  ) {
    return notes as Note[];
  }

  return notes.map((note) => {
    const written = writtenPitchStringFromConcert(note.pitch, transposition);
    if (!written || written === note.pitch) return note;
    return { ...note, pitch: written };
  });
}
