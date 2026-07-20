/**
 * Phase 6.2 — Tempo beat-unit ↔ whole-note Rational conversion.
 */

import type { TempoBeatUnit } from "@/types/scoreEvents";
import type { Rational } from "@/types/scorePosition";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";

/** Whole-note duration of one metronome beat for the given unit. */
export function tempoBeatUnitToRational(unit: TempoBeatUnit, dotted = false): Rational {
  const base: Record<TempoBeatUnit, Rational> = {
    whole: { numerator: 1, denominator: 1 },
    half: { numerator: 1, denominator: 2 },
    quarter: { numerator: 1, denominator: 4 },
    eighth: { numerator: 1, denominator: 8 },
    sixteenth: { numerator: 1, denominator: 16 },
  };
  const value = base[unit];
  if (!dotted) {
    return normalizeRational(value);
  }
  return normalizeRational({
    numerator: value.numerator * 3,
    denominator: value.denominator * 2,
  });
}

export function defaultTempoBeatUnitRational(): Rational {
  return tempoBeatUnitToRational("quarter");
}
