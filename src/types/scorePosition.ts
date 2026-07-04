import type { MeasureId } from "@/types/orchestralScore";

export type Rational = {
  numerator: number;
  denominator: number;
};

/** Offset from measure downbeat in WHOLE-NOTE units */
export type ScorePosition = {
  measureId: MeasureId;
  offset: Rational;
};

export type MeasureDurationRational = Rational;

export type TimeSignature = {
  numerator: number;
  denominator: number;
};
