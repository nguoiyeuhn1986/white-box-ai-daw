import type { Rational } from "@/types/scorePosition";

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

export function normalizeRational(r: Rational): Rational {
  if (r.denominator === 0) {
    throw new Error("Rational denominator cannot be zero");
  }
  if (r.numerator === 0) {
    return { numerator: 0, denominator: 1 };
  }
  const sign = r.denominator < 0 ? -1 : 1;
  const num = r.numerator * sign;
  const den = Math.abs(r.denominator);
  const g = gcd(num, den);
  return { numerator: num / g, denominator: den / g };
}

export function compareRational(a: Rational, b: Rational): -1 | 0 | 1 {
  const na = normalizeRational(a);
  const nb = normalizeRational(b);
  const left = na.numerator * nb.denominator;
  const right = nb.numerator * na.denominator;
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

export function addRational(a: Rational, b: Rational): Rational {
  return normalizeRational({
    numerator: a.numerator * b.denominator + b.numerator * a.denominator,
    denominator: a.denominator * b.denominator,
  });
}

export function subtractRational(a: Rational, b: Rational): Rational {
  return normalizeRational({
    numerator: a.numerator * b.denominator - b.numerator * a.denominator,
    denominator: a.denominator * b.denominator,
  });
}

export function rationalFromNumber(n: number, maxDen = 1920): Rational | null {
  if (!Number.isFinite(n)) return null;
  for (const d of [
    1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 16, 20, 24, 30, 32, 40, 48, 60, 64, 80,
    96, 120, 160, 192, 240, 320, 384, 480, 640, 960, 1920,
  ]) {
    if (d > maxDen) break;
    const num = Math.round(n * d);
    if (Math.abs(num / d - n) < 1e-12) {
      return normalizeRational({ numerator: num, denominator: d });
    }
  }
  return null;
}

export function isZeroRational(r: Rational): boolean {
  return normalizeRational(r).numerator === 0;
}

export function isNegativeRational(r: Rational): boolean {
  return normalizeRational(r).numerator < 0;
}

/** Canonical zero offset */
export function zeroOffset(): Rational {
  return { numerator: 0, denominator: 1 };
}

export function beatUnitsToWholeOffset(beatInMeasure: number): Rational {
  return normalizeRational({
    numerator: Math.round(beatInMeasure * 1000),
    denominator: 4000,
  });
}
