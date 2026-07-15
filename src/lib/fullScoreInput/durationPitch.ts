/**
 * Phase 3C.2 — Pure Full Score pitch / duration converters.
 *
 * No score mutation. Map session contracts → NotationDuration / pitch strings.
 */

import { durationToBeats } from "@/lib/notationUtils";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import type { NotationDuration } from "@/types/music";
import type { Rational } from "@/types/scorePosition";
import type {
  FullScoreInputDuration,
  FullScoreInputDurationBase,
  FullScorePitchInput,
} from "./types";
import { normalizeFullScoreInputDuration } from "./session";

const BASE_TO_NOTATION: Record<FullScoreInputDurationBase, NotationDuration> = {
  whole: "w",
  half: "h",
  quarter: "q",
  eighth: "8",
  sixteenth: "16",
  thirtySecond: "32",
};

/**
 * Convert Full Score duration base → Current Part NotationDuration token.
 */
export function fullScoreDurationToNotation(
  duration: FullScoreInputDuration
): NotationDuration | null {
  const normalized = normalizeFullScoreInputDuration(duration);
  if (!normalized) return null;
  return BASE_TO_NOTATION[normalized.base];
}

/**
 * Beats (quarter-note units) for placement / Note.duration.
 * One dot → ×1.5; two dots → ×1.75.
 */
export function fullScoreDurationToBeats(
  duration: FullScoreInputDuration,
  measureBeats = 4
): number | null {
  const normalized = normalizeFullScoreInputDuration(duration);
  if (!normalized) return null;
  const written = BASE_TO_NOTATION[normalized.base];
  const base = durationToBeats(written, measureBeats);
  if (normalized.dots === 1) return base * 1.5;
  if (normalized.dots === 2) return base * 1.75;
  return base;
}

/**
 * Pitch string for createNote (e.g. C#4, Bb3, C4).
 */
export function fullScorePitchToString(pitch: FullScorePitchInput): string | null {
  if (!pitch || typeof pitch.octave !== "number" || !Number.isFinite(pitch.octave)) {
    return null;
  }
  if (!Number.isInteger(pitch.octave) || pitch.octave < 0 || pitch.octave > 9) {
    return null;
  }
  const steps = new Set(["C", "D", "E", "F", "G", "A", "B"]);
  if (!steps.has(pitch.step)) return null;

  let accidental = "";
  switch (pitch.accidental) {
    case undefined:
    case "natural":
      accidental = "";
      break;
    case "b":
      accidental = "b";
      break;
    case "bb":
      accidental = "bb";
      break;
    case "#":
      accidental = "#";
      break;
    case "##":
      accidental = "##";
      break;
    default:
      return null;
  }
  return `${pitch.step}${accidental}${pitch.octave}`;
}

/**
 * Measure-local beat onset from a whole-note Rational offset.
 * Canonical: whole-note unit → quarter-note beats (×4).
 */
export function fullScorePositionToBeatInMeasure(
  position: Rational
): number | null {
  try {
    const n = normalizeRational(position);
    if (n.numerator < 0 || n.denominator <= 0) return null;
    const whole = n.numerator / n.denominator;
    if (!Number.isFinite(whole) || whole < 0) return null;
    return whole * 4;
  } catch {
    return null;
  }
}

export function fullScoreAbsoluteBeat(input: {
  position: Rational;
  measureOrder: number;
  measureBeats?: number;
}): number | null {
  const measureBeats = input.measureBeats ?? 4;
  const beatInMeasure = fullScorePositionToBeatInMeasure(input.position);
  if (beatInMeasure === null) return null;
  if (!Number.isFinite(input.measureOrder) || input.measureOrder < 0) return null;
  return input.measureOrder * measureBeats + beatInMeasure;
}
