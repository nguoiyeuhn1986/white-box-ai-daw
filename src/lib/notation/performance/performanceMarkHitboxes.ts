/**
 * Phase 2F.6G — Session performance-mark hitbox registry.
 * Cleared on part switch / zoom / layout re-render so stale geometry never lingers.
 * Hitboxes are tight glyph bounds — never oversized transparent overlays.
 */

import { asInstrumentId, asStaffId } from "@/types/orchestralScore";
import type {
  PerformanceMarkHitResult,
  PerformanceMarkType,
  SelectedPerformanceMark,
} from "@/types/performanceMarkHit";
import type { RelationRect } from "@/types/notationRelationHit";
import {
  expandRelationRect,
  pointInRelationRect,
} from "@/types/notationRelationHit";

export type PerformanceMarkHitboxRegistry = {
  instrumentId: string | null;
  marks: PerformanceMarkHitResult[];
};

export function createEmptyPerformanceMarkHitboxRegistry(): PerformanceMarkHitboxRegistry {
  return {
    instrumentId: null,
    marks: [],
  };
}

export function clearPerformanceMarkHitboxes(
  registry: PerformanceMarkHitboxRegistry
): void {
  registry.instrumentId = null;
  registry.marks = [];
}

export function beginPerformanceMarkHitboxPaint(
  registry: PerformanceMarkHitboxRegistry,
  instrumentId: string
): void {
  clearPerformanceMarkHitboxes(registry);
  registry.instrumentId = instrumentId;
}

export function registerPerformanceMarkHitbox(
  registry: PerformanceMarkHitboxRegistry,
  hit: PerformanceMarkHitResult | null
): void {
  if (!hit) return;
  if (!(hit.visualBounds.width > 0) || !(hit.visualBounds.height > 0)) return;
  registry.marks.push(hit);
}

export function buildPerformanceMarkHit(input: {
  markType: PerformanceMarkType;
  markId: string;
  instrumentId: string;
  staffId: string;
  measureId?: string;
  bounds: RelationRect;
  padX?: number;
  padY?: number;
}): PerformanceMarkHitResult | null {
  if (!(input.bounds.width > 0) || !(input.bounds.height > 0)) return null;
  const padX = input.padX ?? 3;
  const padY = input.padY ?? 3;
  return {
    markType: input.markType,
    markId: input.markId,
    instrumentId: asInstrumentId(input.instrumentId),
    staffId: asStaffId(input.staffId),
    measureId: input.measureId,
    visualBounds: expandRelationRect(input.bounds, padX, padY),
  };
}

/**
 * Prefer the smallest containing bounds (most specific glyph).
 * Call only after notehead and expressive-mark priority misses.
 */
export function findPerformanceMarkAtPoint(
  registry: PerformanceMarkHitboxRegistry,
  x: number,
  y: number
): PerformanceMarkHitResult | null {
  let best: PerformanceMarkHitResult | null = null;
  let bestArea = Infinity;
  for (const hit of registry.marks) {
    if (!pointInRelationRect(x, y, hit.visualBounds)) continue;
    const area = hit.visualBounds.width * hit.visualBounds.height;
    if (area < bestArea) {
      best = hit;
      bestArea = area;
    }
  }
  return best;
}

export function toSelectedPerformanceMark(
  hit: PerformanceMarkHitResult
): SelectedPerformanceMark {
  return {
    markType: hit.markType,
    markId: hit.markId,
    instrumentId: hit.instrumentId,
    staffId: hit.staffId,
  };
}
