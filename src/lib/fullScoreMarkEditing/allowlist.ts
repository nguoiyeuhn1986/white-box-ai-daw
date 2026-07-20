/**
 * Phase 3G.9 — Full Score mark editing surface helpers.
 *
 * Activation/hardening only — no new mark types.
 */

import {
  FULL_SCORE_ARPEGGIO_GLISSANDO_SURFACE_ALLOWLIST,
  FULL_SCORE_ARTICULATION_DYNAMIC_SURFACE_ALLOWLIST,
  FULL_SCORE_CLIPBOARD_SURFACE_ALLOWLIST,
  FULL_SCORE_GENERATION_SURFACE_ALLOWLIST,
  FULL_SCORE_HAIRPIN_EXPRESSION_SURFACE_ALLOWLIST,
  FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST,
  FULL_SCORE_PEDAL_OTTAVA_TREMOLO_SURFACE_ALLOWLIST,
  FULL_SCORE_RELATION_SURFACE_ALLOWLIST,
  FULL_SCORE_SCORE_EVENT_SURFACE_ALLOWLIST,
  FULL_SCORE_STRUCTURAL_SURFACE_ALLOWLIST,
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  FULL_SCORE_TOPOLOGY_SURFACE_ALLOWLIST,
  FULL_SCORE_TUPLET_BEAM_SURFACE_ALLOWLIST,
  FULL_SCORE_LAYOUT_SURFACE_ALLOWLIST,
} from "@/lib/editing/commandBus/policy";

/** Count allowlist from repository slices (no hardcoded total). */
export function countFullScoreSurfaceAllowlistFromSlices(): number {
  return (
    FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST.length +
    FULL_SCORE_CLIPBOARD_SURFACE_ALLOWLIST.length +
    FULL_SCORE_STRUCTURAL_SURFACE_ALLOWLIST.length +
    FULL_SCORE_RELATION_SURFACE_ALLOWLIST.length +
    FULL_SCORE_TUPLET_BEAM_SURFACE_ALLOWLIST.length +
    FULL_SCORE_ARTICULATION_DYNAMIC_SURFACE_ALLOWLIST.length +
    FULL_SCORE_HAIRPIN_EXPRESSION_SURFACE_ALLOWLIST.length +
    FULL_SCORE_PEDAL_OTTAVA_TREMOLO_SURFACE_ALLOWLIST.length +
    FULL_SCORE_ARPEGGIO_GLISSANDO_SURFACE_ALLOWLIST.length +
    FULL_SCORE_TOPOLOGY_SURFACE_ALLOWLIST.length +
    FULL_SCORE_SCORE_EVENT_SURFACE_ALLOWLIST.length +
    FULL_SCORE_LAYOUT_SURFACE_ALLOWLIST.length +
    FULL_SCORE_GENERATION_SURFACE_ALLOWLIST.length
  );
}

export function assertFullScoreAllowlistMatchesSlices(): {
  ok: boolean;
  expected: number;
  actual: number;
} {
  const expected = countFullScoreSurfaceAllowlistFromSlices();
  const actual = FULL_SCORE_SURFACE_MUTATION_ALLOWLIST.length;
  return { ok: expected === actual, expected, actual };
}

/** Ambiguous multi-instrument creates that must stay blocked without grouping. */
export const BLOCKED_AMBIGUOUS_MULTI_INSTRUMENT_MARK_OPS = Object.freeze([
  "createTie",
  "createSlur",
  "createTuplet",
  "createArpeggio",
  "createGlissando",
] as const);
