/**
 * Phase 3J.2 — Keep-together packing helpers (pure).
 */

import type { MeasureDefinition } from "@/types/scoreTimeline";
import {
  DEFAULT_MEASURES_PER_SYSTEM,
  HIGH_DENSITY_NOTE_THRESHOLD,
} from "@/lib/engraving/engravedSystemPlan";
import type { KeepTogetherGroup } from "./resolveBreakFlags";

/**
 * Compute how many measures to take starting at measureIndex, respecting:
 * page/system break flags on measures, required/preferred keep-together,
 * and automatic density packing.
 *
 * Required keep-together that exceeds maxMeasuresPerSystem fails via null
 * (caller maps to diagnostic / rejection at plan time).
 */
export function measuresPerSystemWithKeepTogether(input: {
  measureIndex: number;
  measureCount: number;
  measures: readonly MeasureDefinition[];
  noteCount: number;
  keepTogether: readonly KeepTogetherGroup[];
  maxMeasuresPerSystem?: number;
}): number | null {
  const max =
    input.maxMeasuresPerSystem ?? DEFAULT_MEASURES_PER_SYSTEM;
  if (input.measureIndex >= input.measureCount) return 0;

  const ordered = [...input.measures].sort((a, b) => a.order - b.order);
  const start = ordered[input.measureIndex];
  if (!start) return 0;

  const required = input.keepTogether.filter(
    (g) =>
      g.strength === "required" &&
      g.startOrder <= start.order &&
      g.endOrder >= start.order
  );
  if (required.length > 0) {
    const endOrder = Math.max(...required.map((g) => g.endOrder));
    const span = ordered.filter(
      (m) => m.order >= start.order && m.order <= endOrder
    );
    if (span.length > max) {
      return null;
    }
    // Required group cannot be split — take entire remaining group.
    return span.length;
  }

  if (input.noteCount >= HIGH_DENSITY_NOTE_THRESHOLD) return 1;
  const next = ordered[input.measureIndex + 1];
  if (next?.systemBreakBefore || next?.pageBreakBefore) return 1;
  if (input.measureIndex + 1 >= input.measureCount) return 1;

  const preferred = input.keepTogether.filter(
    (g) =>
      g.strength === "preferred" &&
      g.startOrder <= start.order &&
      g.endOrder >= start.order
  );
  if (preferred.length > 0) {
    const endOrder = Math.max(...preferred.map((g) => g.endOrder));
    const span = ordered.filter(
      (m) => m.order >= start.order && m.order <= endOrder
    );
    if (span.length <= max) return span.length;
    // Preferred may be broken when capacity requires it.
  }

  return Math.min(max, input.measureCount - input.measureIndex);
}

export function rangesOverlapInclusive(
  aStart: number,
  aEnd: number,
  bStart: number,
  bEnd: number
): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}
