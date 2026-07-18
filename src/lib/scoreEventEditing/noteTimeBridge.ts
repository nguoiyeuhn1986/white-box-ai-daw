/**
 * Phase 3I.2 — Note/time helpers bridging legacy quarter-beat times ↔ Rational topology.
 */

import {
  addRational,
  compareRational,
  isZeroRational,
  normalizeRational,
  subtractRational,
  zeroOffset,
} from "@/lib/orchestralScore/position/rational";
import type { MeasureId } from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import type {
  GlobalRationalPosition,
  TimelineDurationTopology,
} from "@/lib/structuralEditing/timelineTypes";

/** Quarter-note beats → whole-note Rational (exact for integer beats). */
export function quarterBeatsToWholes(beats: number): Rational {
  if (Number.isInteger(beats)) {
    return normalizeRational({ numerator: beats, denominator: 4 });
  }
  const scaled = Math.round(beats * 1000);
  return normalizeRational({ numerator: scaled, denominator: 4000 });
}

export function wholesToQuarterBeats(r: Rational): number {
  const n = normalizeRational(r);
  return (4 * n.numerator) / n.denominator;
}

function sortedMeasures(topology: TimelineDurationTopology) {
  return [...topology.measures].sort((a, b) => a.order - b.order);
}

/**
 * Map absolute quarter-beat onset onto a GlobalRationalPosition.
 */
export function noteTimeToGlobalPosition(
  timeBeats: number,
  topology: TimelineDurationTopology
): GlobalRationalPosition | null {
  let remaining = quarterBeatsToWholes(timeBeats);
  for (const m of sortedMeasures(topology)) {
    const cmp = compareRational(remaining, m.duration);
    if (cmp < 0) {
      return {
        measureId: m.measureId,
        position: isZeroRational(remaining) ? zeroOffset() : remaining,
      };
    }
    remaining = subtractRational(remaining, m.duration);
  }
  return null;
}

/**
 * Map GlobalRationalPosition → absolute quarter-beat time.
 */
export function globalPositionToNoteTime(
  position: GlobalRationalPosition,
  topology: TimelineDurationTopology
): number | null {
  let absolute = zeroOffset();
  const entry = topology.measures.find(
    (m) => String(m.measureId) === String(position.measureId)
  );
  if (!entry) return null;
  for (const m of sortedMeasures(topology)) {
    if (m.order < entry.order) {
      absolute = addRational(absolute, m.duration);
    }
  }
  absolute = addRational(absolute, position.position);
  return wholesToQuarterBeats(absolute);
}

export function measureDurationQuarterBeats(
  topology: TimelineDurationTopology,
  measureId: MeasureId
): number | null {
  const entry = topology.measures.find(
    (m) => String(m.measureId) === String(measureId)
  );
  if (!entry) return null;
  return wholesToQuarterBeats(entry.duration);
}
