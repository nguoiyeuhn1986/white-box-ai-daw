import type { RationalizationResult } from "@/types/rationalization";
import {
  MAX_RATIONAL_DENOMINATOR,
  RATIONALIZE_EPSILON_WHOLE,
  SUPPORTED_DENOMINATORS,
} from "@/types/rationalization";
import type { Rational } from "@/types/scorePosition";
import {
  normalizeRational,
  rationalFromNumber,
} from "@/lib/orchestralScore/position/rational";

function hasUnsupportedPrime(denominator: number): boolean {
  const d = denominator;
  for (const p of [7, 11, 13, 17, 19, 23]) {
    if (d % p === 0) return true;
  }
  return false;
}

function findBestRational(
  wholeValue: number
): { value: Rational; error: number; ambiguous: boolean } | null {
  const matches: { value: Rational; error: number }[] = [];

  for (const d of SUPPORTED_DENOMINATORS) {
    if (d > MAX_RATIONAL_DENOMINATOR) break;
    const num = Math.round(wholeValue * d);
    const error = Math.abs(num / d - wholeValue);
    if (error > RATIONALIZE_EPSILON_WHOLE) continue;
    matches.push({ value: normalizeRational({ numerator: num, denominator: d }), error });
  }

  if (matches.length === 0) return null;

  matches.sort((a, b) => a.error - b.error || a.value.denominator - b.value.denominator);
  const bestError = matches[0]!.error;
  const bestMatches = matches.filter((m) => Math.abs(m.error - bestError) < 1e-15);
  const uniqueKeys = new Set(
    bestMatches.map((m) => `${m.value.numerator}/${m.value.denominator}`)
  );

  return {
    value: bestMatches[0]!.value,
    error: bestError,
    ambiguous: uniqueKeys.size > 1,
  };
}

export function rationalizeWholeNoteValue(
  wholeValue: number
): RationalizationResult {
  if (!Number.isFinite(wholeValue)) {
    const fallback = { numerator: 0, denominator: 1 };
    return {
      exact: false,
      value: fallback,
      sourceValue: wholeValue,
      error: Infinity,
      warning: "AMBIGUOUS_RHYTHM",
    };
  }

  const exact = rationalFromNumber(wholeValue);
  if (exact && Math.abs(wholeValue - exact.numerator / exact.denominator) < 1e-15) {
    if (hasUnsupportedPrime(exact.denominator)) {
      return {
        exact: false,
        value: exact,
        sourceValue: wholeValue,
        error: 0,
        warning: "UNSUPPORTED_TUPLET",
      };
    }
    return { exact: true, value: exact };
  }

  const best = findBestRational(wholeValue);
  if (!best) {
    const rough = rationalFromNumber(wholeValue) ?? { numerator: 0, denominator: 1 };
    return {
      exact: false,
      value: rough,
      sourceValue: wholeValue,
      error: Math.abs(wholeValue),
      warning: "UNSUPPORTED_TUPLET",
    };
  }

  if (best.ambiguous) {
    return {
      exact: false,
      value: best.value,
      sourceValue: wholeValue,
      error: best.error,
      warning: "AMBIGUOUS_RHYTHM",
    };
  }

  const isExact =
    Math.abs(best.error) < 1e-15 &&
    Math.abs(wholeValue - best.value.numerator / best.value.denominator) < 1e-15;

  if (isExact) {
    return { exact: true, value: best.value };
  }

  return {
    exact: false,
    value: best.value,
    sourceValue: wholeValue,
    error: best.error,
    warning: "FLOAT_QUANTIZED",
  };
}

/** Legacy beat values are quarter-note units from measure start or score start */
export function rationalizeLegacyBeat(beatValue: number): RationalizationResult {
  const wholeValue = beatValue / 4;
  return rationalizeWholeNoteValue(wholeValue);
}

export function rationalizationToOffset(
  result: RationalizationResult
): Rational {
  return result.value;
}
