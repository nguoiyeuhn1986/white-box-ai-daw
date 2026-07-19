/**
 * Phase 4.2 — Canonical concert / written pitch mode helpers.
 *
 * Stored pitch remains concert. Mode is a view/edit interpretation only.
 * Legacy UI/document value `"transposed"` normalizes to `"written"`.
 */

export type ScorePitchMode = "concert" | "written";

/** Legacy alias accepted on input / persistence; never preferred in new writes. */
export type LegacyPitchModeAlias = "transposed";

export type PitchDisplayMode = ScorePitchMode;

export type AnyPitchModeInput =
  | ScorePitchMode
  | LegacyPitchModeAlias
  | string
  | null
  | undefined;

export function isWrittenPitchMode(mode: AnyPitchModeInput): boolean {
  return mode === "written" || mode === "transposed";
}

export function isConcertPitchMode(mode: AnyPitchModeInput): boolean {
  return !isWrittenPitchMode(mode);
}

/** Normalize any accepted alias to the Phase 4.2 canonical mode. */
export function normalizePitchMode(mode: AnyPitchModeInput): ScorePitchMode {
  return isWrittenPitchMode(mode) ? "written" : "concert";
}

/** Prefer `"written"` in cache keys / revisions; map legacy `"transposed"`. */
export function pitchModeCacheToken(mode: AnyPitchModeInput): ScorePitchMode {
  return normalizePitchMode(mode);
}
