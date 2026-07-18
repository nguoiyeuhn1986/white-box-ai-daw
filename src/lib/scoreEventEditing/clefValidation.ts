/**
 * Phase 3I.5 — Canonical clef validation (pure).
 * Clef is display/context only — never moves notes or alters stored pitch.
 */

import type { ClefType, StaffDefinition } from "@/types/orchestralScore";
import {
  SCORE_EVENT_DIAGNOSTIC_CODES,
  scoreEventDiagnostic,
  type ScoreEventDiagnostic,
} from "./diagnostics";

/** Clefs supported by the renderer / topology (no unsupported glyphs). */
export const CANONICAL_CLEFS: readonly ClefType[] = Object.freeze([
  "treble",
  "bass",
  "alto",
  "tenor",
  "percussion",
]);

export type ClefValidationResult =
  | {
      ok: true;
      clef: ClefType;
      diagnostics: readonly ScoreEventDiagnostic[];
    }
  | {
      ok: false;
      clef: null;
      diagnostics: readonly ScoreEventDiagnostic[];
    };

function fail(
  diagnostics: ScoreEventDiagnostic[]
): ClefValidationResult {
  return {
    ok: false,
    clef: null,
    diagnostics: Object.freeze([...diagnostics]),
  };
}

export function isCanonicalClef(value: string): value is ClefType {
  return (CANONICAL_CLEFS as readonly string[]).includes(value);
}

/**
 * Validate clef identity. Does not invent octave-transposing variants
 * that the renderer does not represent canonically.
 */
export function validateCanonicalClef(
  clef: string
): ClefValidationResult {
  if (!isCanonicalClef(clef)) {
    return fail([
      scoreEventDiagnostic(
        SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_CLEF_INVALID,
        "error",
        `Clef "${clef}" is not a canonical renderer-supported clef`
      ),
    ]);
  }
  return {
    ok: true,
    clef,
    diagnostics: Object.freeze([]),
  };
}

/**
 * Percussion staves accept only percussion clef; pitched staves reject percussion.
 * Alto/tenor/treble/bass are compatible with pitched staves (viola/cello/bassoon etc.).
 */
export function validateClefStaffCompatibility(input: {
  clef: ClefType;
  staff: StaffDefinition;
}): ScoreEventDiagnostic | null {
  const staffIsPercussion = input.staff.defaultClef === "percussion";
  const clefIsPercussion = input.clef === "percussion";

  if (staffIsPercussion && !clefIsPercussion) {
    return scoreEventDiagnostic(
      SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_CLEF_INCOMPATIBLE,
      "error",
      `Clef "${input.clef}" is incompatible with percussion staff "${String(input.staff.id)}"`,
      [String(input.staff.id)]
    );
  }
  if (!staffIsPercussion && clefIsPercussion) {
    return scoreEventDiagnostic(
      SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_CLEF_INCOMPATIBLE,
      "error",
      `Percussion clef is incompatible with pitched staff "${String(input.staff.id)}"`,
      [String(input.staff.id)]
    );
  }
  return null;
}
