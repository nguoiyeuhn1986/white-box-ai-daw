import type { MeasureId } from "@/types/orchestralScore";
import type { ScorePosition } from "@/types/scorePosition";
import type { ScoreTimeline } from "@/types/scoreTimeline";
import type { TickConversionResult } from "@/types/tickConversion";
import {
  EffectiveMeterMap,
  findMeasureById,
  getMeasureDuration,
} from "@/lib/orchestralScore/position/measureDuration";
import {
  combineTickResults,
  rationalOffsetToTicks,
  ticksToRationalOffset,
} from "@/lib/orchestralScore/position/rationalOffsetToTicks";
import { normalizeScorePosition } from "@/lib/orchestralScore/position/normalizeScorePosition";
import { isScoreEndPosition } from "@/types/canonicalPosition";

export function positionToTicks(
  pos: ScorePosition,
  timeline: ScoreTimeline,
  meterMap: EffectiveMeterMap
): TickConversionResult {
  const measure = findMeasureById(timeline, pos.measureId);
  if (!measure) {
    return rationalOffsetToTicks(pos.offset);
  }

  const parts: TickConversionResult[] = [];
  for (const m of timeline.measures) {
    if (m.order >= measure.order) break;
    parts.push(rationalOffsetToTicks(getMeasureDuration(m.id, meterMap)));
  }
  parts.push(rationalOffsetToTicks(pos.offset));
  return combineTickResults(parts);
}

export function ticksToPosition(
  ticks: number,
  timeline: ScoreTimeline,
  meterMap: EffectiveMeterMap
): ScorePosition | { kind: "scoreEnd" } {
  let remaining = ticks;

  for (const m of [...timeline.measures].sort((a, b) => a.order - b.order)) {
    const dur = getMeasureDuration(m.id, meterMap);
    const durResult = rationalOffsetToTicks(dur);
    const measureTicks = durResult.ticks;

    if (remaining < measureTicks) {
      const offsetResult = ticksToRationalOffset(remaining);
      return normalizeScorePosition(
        { measureId: m.id, offset: offsetResult },
        timeline,
        meterMap
      ) as ScorePosition;
    }
    if (remaining === measureTicks) {
      const next = timeline.measures.find((x) => x.order === m.order + 1);
      if (!next) return { kind: "scoreEnd" };
      return { measureId: next.id, offset: { numerator: 0, denominator: 1 } };
    }
    remaining -= measureTicks;
  }

  return { kind: "scoreEnd" };
}

export function isScoreEndTickPosition(
  pos: ScorePosition | { kind: "scoreEnd" }
): pos is { kind: "scoreEnd" } {
  return isScoreEndPosition(pos);
}
