import type { MeasureId } from "@/types/orchestralScore";
import type {
  MeasureDurationRational,
  ScorePosition,
  TimeSignature,
} from "@/types/scorePosition";
import type { ScoreTimeline } from "@/types/scoreTimeline";
import { compareRational, isNegativeRational, normalizeRational } from "@/lib/orchestralScore/position/rational";

export type EffectiveMeterMap = Map<MeasureId, TimeSignature>;

export function measureDurationFromTimeSignature(
  ts: TimeSignature
): MeasureDurationRational {
  return normalizeRational({
    numerator: ts.numerator,
    denominator: ts.denominator,
  });
}

export function getMeasureDuration(
  measureId: MeasureId,
  meterMap: EffectiveMeterMap
): MeasureDurationRational {
  const ts = meterMap.get(measureId);
  if (!ts) {
    return { numerator: 4, denominator: 4 };
  }
  return measureDurationFromTimeSignature(ts);
}

export type PositionValidationResult =
  | { valid: true }
  | {
      valid: false;
      reason: "NEGATIVE_OFFSET" | "OFFSET_AT_OR_BEYOND_MEASURE_END";
      measureId: MeasureId;
      offset: import("@/types/scorePosition").Rational;
      measureDuration: MeasureDurationRational;
    };

export function findMeasureById(
  timeline: ScoreTimeline,
  measureId: MeasureId
): import("@/types/scoreTimeline").MeasureDefinition | undefined {
  return timeline.measures.find((m) => m.id === measureId);
}

export function validatePositionWithinMeasure(
  position: ScorePosition,
  timeline: ScoreTimeline,
  meterMap: EffectiveMeterMap
): PositionValidationResult {
  if (isNegativeRational(position.offset)) {
    return {
      valid: false,
      reason: "NEGATIVE_OFFSET",
      measureId: position.measureId,
      offset: position.offset,
      measureDuration: getMeasureDuration(position.measureId, meterMap),
    };
  }
  const duration = getMeasureDuration(position.measureId, meterMap);
  const cmp = compareRational(normalizeRational(position.offset), duration);
  if (cmp >= 0) {
    return {
      valid: false,
      reason: "OFFSET_AT_OR_BEYOND_MEASURE_END",
      measureId: position.measureId,
      offset: position.offset,
      measureDuration: duration,
    };
  }
  return { valid: true };
}

export function legacyMeasureBeats(ts: TimeSignature): number {
  return (ts.numerator * 4) / ts.denominator;
}

export function parseLegacyTimeSignature(sig: string): TimeSignature {
  const [rawNum, rawDen] = sig.split("/");
  return {
    numerator: Number(rawNum) || 4,
    denominator: Number(rawDen) || 4,
  };
}

export function legacyGlobalMeasureBeats(timeSignature: string): number {
  const ts = parseLegacyTimeSignature(timeSignature);
  return legacyMeasureBeats(ts);
}
