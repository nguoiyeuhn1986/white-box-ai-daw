import type { Rational } from "@/types/scorePosition";
import {
  SCORE_PPQ,
  TickConversionResult,
  WHOLE_NOTE_TICKS,
} from "@/types/tickConversion";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";

export { SCORE_PPQ, WHOLE_NOTE_TICKS };

export function rationalOffsetToTicks(offset: Rational): TickConversionResult {
  const r = normalizeRational(offset);
  const ticks = (r.numerator * WHOLE_NOTE_TICKS) / r.denominator;
  if (Number.isInteger(ticks)) {
    return { exact: true, ticks };
  }
  const rounded = Math.round(ticks);
  return {
    exact: false,
    ticks: rounded,
    warning: "INEXACT_OFFSET",
    idealRational: r,
    errorTicks: Math.abs(ticks - rounded),
  };
}

export function ticksToRationalOffset(ticks: number): Rational {
  return normalizeRational({ numerator: ticks, denominator: WHOLE_NOTE_TICKS });
}

export function combineTickResults(
  results: TickConversionResult[]
): TickConversionResult {
  let total = 0;
  for (const r of results) {
    total += r.ticks;
    if (!r.exact) {
      return {
        exact: false,
        ticks: total,
        warning: r.warning,
        idealRational: r.idealRational,
        errorTicks: r.errorTicks,
      };
    }
  }
  return { exact: true, ticks: total };
}
