/**
 * Phase 5.8 — Exact Rational → FullScoreInputDuration bridge.
 *
 * Only whole-note fractions expressible as base+dots (0–2) are supported.
 */

import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import type { Rational } from "@/types/scorePosition";
import type {
  FullScoreInputDuration,
  FullScoreInputDurationBase,
} from "@/lib/fullScoreInput/types";

type Cand = {
  base: FullScoreInputDurationBase;
  dots: 0 | 1 | 2;
  /** Duration in whole-note units as n/d. */
  numerator: number;
  denominator: number;
};

/** base whole-note lengths: whole=1, half=1/2, quarter=1/4, … */
const BASE_WHOLE: Record<FullScoreInputDurationBase, { n: number; d: number }> =
  {
    whole: { n: 1, d: 1 },
    half: { n: 1, d: 2 },
    quarter: { n: 1, d: 4 },
    eighth: { n: 1, d: 8 },
    sixteenth: { n: 1, d: 16 },
    thirtySecond: { n: 1, d: 32 },
  };

function withDots(
  base: FullScoreInputDurationBase,
  dots: 0 | 1 | 2
): Cand {
  const b = BASE_WHOLE[base];
  // undotted: n/d; one dot: 3/2; two dots: 7/4 of base
  if (dots === 0) return { base, dots, numerator: b.n, denominator: b.d };
  if (dots === 1) {
    return {
      base,
      dots,
      numerator: b.n * 3,
      denominator: b.d * 2,
    };
  }
  return {
    base,
    dots,
    numerator: b.n * 7,
    denominator: b.d * 4,
  };
}

const CANDIDATES: readonly Cand[] = Object.freeze(
  (
    [
      "whole",
      "half",
      "quarter",
      "eighth",
      "sixteenth",
      "thirtySecond",
    ] as FullScoreInputDurationBase[]
  ).flatMap((base) =>
    ([0, 1, 2] as const).map((dots) => withDots(base, dots))
  )
);

function sameRational(
  a: { numerator: number; denominator: number },
  b: { numerator: number; denominator: number }
): boolean {
  return a.numerator * b.denominator === b.numerator * a.denominator;
}

/**
 * Map a whole-note Rational duration to a Full Score input duration.
 * Returns null when the fraction is not expressible as base+dots.
 */
export function rationalToFullScoreInputDuration(
  duration: Rational
): FullScoreInputDuration | null {
  const n = normalizeRational(duration);
  if (n.numerator <= 0) return null;
  for (const c of CANDIDATES) {
    if (sameRational(n, c)) {
      return Object.freeze({ base: c.base, dots: c.dots });
    }
  }
  return null;
}

export function canonicalPitchToFullScorePitchInput(pitch: {
  step: "C" | "D" | "E" | "F" | "G" | "A" | "B";
  octave: number;
  alter: number;
}): import("@/lib/fullScoreInput/types").FullScorePitchInput | null {
  let accidental: import("@/lib/fullScoreInput/types").FullScorePitchInput["accidental"];
  switch (pitch.alter) {
    case -2:
      accidental = "bb";
      break;
    case -1:
      accidental = "b";
      break;
    case 0:
      accidental = undefined;
      break;
    case 1:
      accidental = "#";
      break;
    case 2:
      accidental = "##";
      break;
    default:
      return null;
  }
  return Object.freeze({
    step: pitch.step,
    octave: pitch.octave,
    ...(accidental !== undefined ? { accidental } : {}),
  });
}
