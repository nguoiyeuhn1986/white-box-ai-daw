/**
 * Phase 3F.5 — Shared meter representation helpers for split/join.
 */

import { measureDurationFromTimeSignature } from "@/lib/orchestralScore/position/measureDuration";
import {
  addRational,
  compareRational,
  normalizeRational,
} from "@/lib/orchestralScore/position/rational";
import type { Rational, TimeSignature } from "@/types/scorePosition";

const COMMON_METERS: readonly TimeSignature[] = [
  { numerator: 2, denominator: 4 },
  { numerator: 3, denominator: 4 },
  { numerator: 4, denominator: 4 },
  { numerator: 5, denominator: 4 },
  { numerator: 6, denominator: 8 },
  { numerator: 9, denominator: 8 },
  { numerator: 12, denominator: 8 },
  { numerator: 2, denominator: 2 },
  { numerator: 3, denominator: 8 },
  { numerator: 1, denominator: 4 },
  { numerator: 1, denominator: 2 },
  { numerator: 1, denominator: 1 },
];

export function rationalToQuarterBeats(duration: Rational): number {
  const n = normalizeRational(duration);
  return (n.numerator * 4) / n.denominator;
}

export function durationAsExplicitMeter(duration: Rational): TimeSignature {
  const n = normalizeRational(duration);
  return { numerator: n.numerator, denominator: n.denominator };
}

/**
 * Prefer a common time signature whose whole-note duration equals `duration`.
 */
export function deriveRepresentableMeter(
  duration: Rational
): TimeSignature | null {
  const target = normalizeRational(duration);
  for (const ts of COMMON_METERS) {
    if (
      compareRational(measureDurationFromTimeSignature(ts), target) === 0
    ) {
      return { ...ts };
    }
  }
  return null;
}

export function sumDurations(a: Rational, b: Rational): Rational {
  return addRational(normalizeRational(a), normalizeRational(b));
}
