/**
 * Phase 6.3 — Ottava semantic markers without double transposition.
 *
 * Canonical stored pitch is always concert/sounding pitch.
 * Ottava notation must not transpose playback pitch again.
 */

import type { OttavaKind } from "@/types/performanceMarks";
import type { CanonicalPitch } from "@/lib/fullScoreGeneration/types";
import { canonicalPitchToMidi } from "@/lib/fullScoreGeneration/registerPitchMath";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  type PlaybackDiagnostic,
} from "./diagnostics";
import type { InterpretedOttavaParams } from "./interpretationTypes";

export function createOttavaSemanticMarker(
  kind: OttavaKind
): InterpretedOttavaParams {
  return Object.freeze({
    kind,
    /** Semantic only — concert pitch is never re-transposed for ottava. */
    notationOnly: true as const,
  });
}

/**
 * Asserts concert pitch is unchanged when ottava is active.
 * Emits PLAYBACK_OTTAVA_DOUBLE_TRANSPOSE_BLOCKED if pitch would change.
 */
export function assertOttavaNoDoubleTranspose(input: {
  concertPitch: CanonicalPitch;
  interpretedPitch: CanonicalPitch;
  ottava?: InterpretedOttavaParams;
  diagnostics: PlaybackDiagnostic[];
  noteId: string;
}): CanonicalPitch {
  if (!input.ottava) return input.concertPitch;

  const before = canonicalPitchToMidi(input.concertPitch);
  const after = canonicalPitchToMidi(input.interpretedPitch);
  if (before !== after) {
    input.diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_OTTAVA_DOUBLE_TRANSPOSE_BLOCKED,
        "error",
        `Ottava "${input.ottava.kind}" blocked double transposition on note "${input.noteId}"`,
        [input.noteId, input.ottava.kind]
      )
    );
  }
  return input.concertPitch;
}
