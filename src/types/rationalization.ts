/** Canonical epsilon in WHOLE-NOTE units */
export const RATIONALIZE_EPSILON_WHOLE = 1 / 7680;

/** Derived epsilon in legacy quarter-note beat units (= 1/1920 beats) */
export const RATIONALIZE_EPSILON_LEGACY_BEATS =
  RATIONALIZE_EPSILON_WHOLE * 4;

export type RationalizationResult =
  | { exact: true; value: import("@/types/scorePosition").Rational }
  | {
      exact: false;
      value: import("@/types/scorePosition").Rational;
      sourceValue: number;
      error: number;
      warning: "FLOAT_QUANTIZED" | "AMBIGUOUS_RHYTHM" | "UNSUPPORTED_TUPLET";
    };

/** Denominators compatible with PPQ 480 (prime factors 2, 3, 5 only) */
export const SUPPORTED_DENOMINATORS = [
  1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 16, 20, 24, 30, 32, 40, 48, 60, 64, 80,
  96, 120, 160, 192, 240, 320, 384, 480, 640, 960, 1920,
] as const;

export const MAX_RATIONAL_DENOMINATOR = 1920;
