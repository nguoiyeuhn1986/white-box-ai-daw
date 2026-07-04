import type { Rational } from "@/types/scorePosition";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import { rationalOffsetToTicks } from "@/lib/orchestralScore/position/rationalOffsetToTicks";
import type { TickConversionResult } from "@/types/tickConversion";

export type TupletRatio = {
  actualNotes: number;
  normalNotes: number;
};

export type TupletDurationInput = {
  baseDuration: Rational;
  ratio: TupletRatio;
};

export function tupletNoteDuration(input: TupletDurationInput): Rational {
  const { baseDuration, ratio } = input;
  return normalizeRational({
    numerator: baseDuration.numerator * ratio.normalNotes,
    denominator: baseDuration.denominator * ratio.actualNotes,
  });
}

export function tupletDurationToTicks(
  input: TupletDurationInput
): TickConversionResult {
  return rationalOffsetToTicks(tupletNoteDuration(input));
}
