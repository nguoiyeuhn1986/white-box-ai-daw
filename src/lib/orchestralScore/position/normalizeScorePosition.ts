import type { CanonicalScorePosition } from "@/types/canonicalPosition";
import { isScoreEndPosition } from "@/types/canonicalPosition";
import type { MeasureId } from "@/types/orchestralScore";
import type { Rational, ScorePosition } from "@/types/scorePosition";
import type { ScoreTimeline } from "@/types/scoreTimeline";
import {
  addRational,
  compareRational,
  isNegativeRational,
  normalizeRational,
  subtractRational,
  zeroOffset,
} from "@/lib/orchestralScore/position/rational";
import {
  EffectiveMeterMap,
  findMeasureById,
  getMeasureDuration,
} from "@/lib/orchestralScore/position/measureDuration";

export class InvalidScorePositionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidScorePositionError";
  }
}

function measureByOrder(
  timeline: ScoreTimeline,
  order: number
): (typeof timeline.measures)[number] | undefined {
  return timeline.measures.find((m) => m.order === order);
}

export function normalizeScorePosition(
  position: ScorePosition,
  timeline: ScoreTimeline,
  meterMap: EffectiveMeterMap
): CanonicalScorePosition {
  if (isNegativeRational(position.offset)) {
    throw new InvalidScorePositionError("Negative offset is invalid");
  }

  let measure = findMeasureById(timeline, position.measureId);
  if (!measure) {
    return { kind: "scoreEnd" };
  }

  let offset: Rational = normalizeRational(position.offset);

  while (true) {
    const duration = getMeasureDuration(measure.id, meterMap);
    const cmp = compareRational(offset, duration);

    if (cmp < 0) {
      return {
        measureId: measure.id,
        offset: offset.numerator === 0 ? zeroOffset() : offset,
      };
    }

    if (cmp === 0) {
      const next = measureByOrder(timeline, measure.order + 1);
      if (!next) return { kind: "scoreEnd" };
      return { measureId: next.id, offset: zeroOffset() };
    }

    offset = subtractRational(offset, duration);
    const next = measureByOrder(timeline, measure.order + 1);
    if (!next) return { kind: "scoreEnd" };
    measure = next;
  }
}

export function compareCanonicalPositions(
  a: CanonicalScorePosition,
  b: CanonicalScorePosition,
  timeline: ScoreTimeline,
  meterMap: EffectiveMeterMap
): -1 | 0 | 1 {
  if (isScoreEndPosition(a) && isScoreEndPosition(b)) return 0;
  if (isScoreEndPosition(a)) return 1;
  if (isScoreEndPosition(b)) return -1;

  const na = normalizeScorePosition(a, timeline, meterMap);
  const nb = normalizeScorePosition(b, timeline, meterMap);
  if (isScoreEndPosition(na) && isScoreEndPosition(nb)) return 0;
  if (isScoreEndPosition(na)) return 1;
  if (isScoreEndPosition(nb)) return -1;

  const ma = findMeasureById(timeline, na.measureId);
  const mb = findMeasureById(timeline, nb.measureId);
  if (!ma || !mb) return 0;
  if (ma.order !== mb.order) {
    return ma.order < mb.order ? -1 : 1;
  }
  return compareRational(na.offset, nb.offset);
}

export function scorePositionsEqual(
  a: ScorePosition,
  b: ScorePosition,
  timeline: ScoreTimeline,
  meterMap: EffectiveMeterMap
): boolean {
  const na = normalizeScorePosition(a, timeline, meterMap);
  const nb = normalizeScorePosition(b, timeline, meterMap);
  if (isScoreEndPosition(na) || isScoreEndPosition(nb)) {
    return isScoreEndPosition(na) && isScoreEndPosition(nb);
  }
  return na.measureId === nb.measureId && compareRational(na.offset, nb.offset) === 0;
}

export function addOffsetToPosition(
  position: ScorePosition,
  delta: Rational,
  timeline: ScoreTimeline,
  meterMap: EffectiveMeterMap
): CanonicalScorePosition {
  return normalizeScorePosition(
    {
      measureId: position.measureId,
      offset: addRational(position.offset, delta),
    },
    timeline,
    meterMap
  );
}

export function getMeasureOrder(
  timeline: ScoreTimeline,
  measureId: MeasureId
): number {
  return findMeasureById(timeline, measureId)?.order ?? -1;
}
