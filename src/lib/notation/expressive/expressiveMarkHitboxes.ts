/**
 * Phase 2F.5F — Session expressive-mark hitbox registry.
 * Cleared on part switch / zoom / layout re-render so stale geometry never lingers.
 * Hitboxes are tight glyph bounds — never oversized transparent overlays.
 */

import { asInstrumentId, asStaffId } from "@/types/orchestralScore";
import type {
  ExpressiveMarkHitResult,
  ExpressiveMarkType,
  SelectedExpressiveMark,
} from "@/types/expressiveMarkHit";
import type { RelationRect } from "@/types/notationRelationHit";
import {
  expandRelationRect,
  pointInRelationRect,
} from "@/types/notationRelationHit";

export type ExpressiveMarkHitboxRegistry = {
  instrumentId: string | null;
  marks: ExpressiveMarkHitResult[];
};

export function createEmptyExpressiveMarkHitboxRegistry(): ExpressiveMarkHitboxRegistry {
  return {
    instrumentId: null,
    marks: [],
  };
}

export function clearExpressiveMarkHitboxes(
  registry: ExpressiveMarkHitboxRegistry
): ExpressiveMarkHitboxRegistry {
  registry.instrumentId = null;
  registry.marks = [];
  return registry;
}

export function beginExpressiveMarkHitboxPaint(
  registry: ExpressiveMarkHitboxRegistry,
  instrumentId: string
): void {
  clearExpressiveMarkHitboxes(registry);
  registry.instrumentId = instrumentId;
}

export function registerExpressiveMarkHitbox(
  registry: ExpressiveMarkHitboxRegistry,
  hit: ExpressiveMarkHitResult | null
): void {
  if (!hit) return;
  // Reject zero-area / invalid boxes so transparent ghosts never steal input.
  if (!(hit.visualBounds.width > 0) || !(hit.visualBounds.height > 0)) return;
  registry.marks.push(hit);
}

export function buildExpressiveMarkHit(input: {
  markType: ExpressiveMarkType;
  markId: string;
  instrumentId: string;
  staffId: string;
  measureId?: string;
  bounds: RelationRect;
  padX?: number;
  padY?: number;
}): ExpressiveMarkHitResult | null {
  // Reject before padding — zero-area source boxes must never become hittable.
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
 * Call only after notehead priority misses.
 */
export function findExpressiveMarkAtPoint(
  registry: ExpressiveMarkHitboxRegistry,
  x: number,
  y: number
): ExpressiveMarkHitResult | null {
  let best: ExpressiveMarkHitResult | null = null;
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

export function toSelectedExpressiveMark(
  hit: ExpressiveMarkHitResult
): SelectedExpressiveMark {
  return {
    markType: hit.markType,
    markId: hit.markId,
    instrumentId: hit.instrumentId,
    staffId: hit.staffId,
  };
}

/**
 * Combined pointer resolve for Current Part:
 * notehead → expressive mark → performance mark → relation → none.
 */
export function resolvePartPointerHit(input: {
  notehead:
    | { noteId: string }
    | null;
  expressive: ExpressiveMarkHitResult | null;
  performance?: import("@/types/performanceMarkHit").PerformanceMarkHitResult | null;
  relation: import("@/types/notationRelationHit").RelationHitResult | null;
}):
  | { kind: "notehead"; noteId: string }
  | { kind: "expressiveMark"; hit: ExpressiveMarkHitResult }
  | { kind: "performanceMark"; hit: import("@/types/performanceMarkHit").PerformanceMarkHitResult }
  | { kind: "relation"; hit: import("@/types/notationRelationHit").RelationHitResult }
  | { kind: "none" } {
  if (input.notehead) {
    return { kind: "notehead", noteId: input.notehead.noteId };
  }
  if (input.expressive) {
    return { kind: "expressiveMark", hit: input.expressive };
  }
  if (input.performance) {
    return { kind: "performanceMark", hit: input.performance };
  }
  if (input.relation) {
    return { kind: "relation", hit: input.relation };
  }
  return { kind: "none" };
}
