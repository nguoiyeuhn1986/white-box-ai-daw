/**
 * Phase 5.2 — Timeline helpers for analysis (Rational only).
 */

import {
  addRational,
  compareRational,
  normalizeRational,
} from "@/lib/orchestralScore/position/rational";
import {
  buildTimelineDurationTopology,
  convertGlobalPositionToAbsoluteRational,
  type TimelineDurationTopology,
} from "@/lib/structuralEditing";
import type { MeasureId } from "@/types/orchestralScore";
import type { Rational, TimeSignature } from "@/types/scorePosition";
import type { ScoreTimeline } from "@/types/scoreTimeline";
import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";

const DEFAULT_METER: TimeSignature = { numerator: 4, denominator: 4 };

export function buildAnalysisTopology(input: {
  measureOrder: readonly MeasureId[];
  meters?: Readonly<Record<string, TimeSignature>>;
  pickupDurations?: Readonly<Record<string, Rational>>;
}): TimelineDurationTopology | null {
  const timeline: ScoreTimeline = {
    measures: input.measureOrder.map((id, order) => ({
      id,
      order,
      implicit: Boolean(input.pickupDurations?.[String(id)]),
      timeSignature: input.meters?.[String(id)] ?? DEFAULT_METER,
    })),
  };
  const meterMap = new Map<MeasureId, TimeSignature>();
  for (const m of timeline.measures) {
    meterMap.set(m.id, m.timeSignature ?? DEFAULT_METER);
  }
  const pickups = input.pickupDurations
    ? new Map(
        Object.entries(input.pickupDurations).map(
          ([k, v]) => [k as MeasureId, v] as const
        )
      )
    : undefined;
  const built = buildTimelineDurationTopology({
    timeline,
    meterMap,
    pickupDurations: pickups,
  });
  return built.ok ? built.topology! : null;
}

export function globalPosition(
  measureId: MeasureId,
  position: Rational
): GlobalRationalPosition {
  return Object.freeze({
    measureId,
    position: normalizeRational(position),
  });
}

export function compareGlobalPositions(
  a: GlobalRationalPosition,
  b: GlobalRationalPosition,
  topology: TimelineDurationTopology
): number {
  const absA = convertGlobalPositionToAbsoluteRational(a, topology);
  const absB = convertGlobalPositionToAbsoluteRational(b, topology);
  if (!absA.ok || !absB.ok) {
    const m = String(a.measureId).localeCompare(String(b.measureId));
    if (m !== 0) return m;
    return compareRational(a.position, b.position);
  }
  return compareRational(absA.absolute.absolute, absB.absolute.absolute);
}

export function noteEndPosition(
  start: GlobalRationalPosition,
  duration: Rational,
  topology: TimelineDurationTopology
): GlobalRationalPosition {
  const abs = convertGlobalPositionToAbsoluteRational(start, topology);
  if (!abs.ok) return start;
  const endAbs = addRational(abs.absolute.absolute, normalizeRational(duration));
  const measures = [...topology.measures].sort((x, y) => x.order - y.order);
  let remaining = endAbs;
  for (const entry of measures) {
    const cmp = compareRational(remaining, entry.duration);
    if (cmp < 0) {
      return globalPosition(entry.measureId, remaining);
    }
    if (cmp === 0) {
      const next = measures.find((m) => m.order === entry.order + 1);
      return globalPosition(next?.measureId ?? entry.measureId, {
        numerator: 0,
        denominator: 1,
      });
    }
    remaining = normalizeRational({
      numerator:
        remaining.numerator * entry.duration.denominator -
        entry.duration.numerator * remaining.denominator,
      denominator: remaining.denominator * entry.duration.denominator,
    });
  }
  const last = measures[measures.length - 1];
  return globalPosition(last.measureId, remaining);
}

export function positionKey(p: GlobalRationalPosition): string {
  const r = normalizeRational(p.position);
  return `${String(p.measureId)}@${r.numerator}/${r.denominator}`;
}
