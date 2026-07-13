/**
 * Phase 2F.4F — Session relation + notehead hitbox registry.
 * Cleared on part switch / full re-render so stale geometry never lingers.
 */

import { asInstrumentId, asVoiceId } from "@/types/orchestralScore";
import type {
  NotationRelationType,
  RelationHitResult,
  RelationRect,
  SelectedNotationRelation,
} from "@/types/notationRelationHit";
import {
  expandRelationRect,
  pointInRelationRect,
  unionRelationRects,
} from "@/types/notationRelationHit";

export type NoteheadHitbox = {
  noteId: string;
  bounds: RelationRect;
};

export type NotationRelationHitboxRegistry = {
  instrumentId: string | null;
  relations: RelationHitResult[];
  noteheads: NoteheadHitbox[];
};

export function createEmptyRelationHitboxRegistry(): NotationRelationHitboxRegistry {
  return {
    instrumentId: null,
    relations: [],
    noteheads: [],
  };
}

export function clearRelationHitboxes(
  registry: NotationRelationHitboxRegistry
): NotationRelationHitboxRegistry {
  registry.instrumentId = null;
  registry.relations = [];
  registry.noteheads = [];
  return registry;
}

export function beginRelationHitboxPaint(
  registry: NotationRelationHitboxRegistry,
  instrumentId: string
): void {
  clearRelationHitboxes(registry);
  registry.instrumentId = instrumentId;
}

export function registerNoteheadHitbox(
  registry: NotationRelationHitboxRegistry,
  noteId: string,
  bounds: RelationRect
): void {
  registry.noteheads.push({ noteId, bounds });
}

export function registerRelationHitbox(
  registry: NotationRelationHitboxRegistry,
  hit: RelationHitResult
): void {
  registry.relations.push(hit);
}

/**
 * Build a relation hit from endpoint/member notehead bounds.
 * Curve/bracket pads keep the glyph selectable away from noteheads.
 */
export function buildRelationHitFromNoteBounds(input: {
  relationType: NotationRelationType;
  relationId: string;
  instrumentId: string;
  voiceId: string;
  measureId?: string;
  memberBounds: readonly RelationRect[];
  padX?: number;
  padY?: number;
}): RelationHitResult | null {
  const union = unionRelationRects(input.memberBounds);
  if (!union) return null;
  const padX = input.padX ?? 6;
  const padY = input.padY ?? (input.relationType === "beam" ? 8 : 14);
  return {
    relationType: input.relationType,
    relationId: input.relationId,
    instrumentId: asInstrumentId(input.instrumentId),
    voiceId: asVoiceId(input.voiceId),
    measureId: input.measureId,
    visualBounds: expandRelationRect(union, padX, padY),
  };
}

export function findNoteheadAtPoint(
  registry: NotationRelationHitboxRegistry,
  x: number,
  y: number
): NoteheadHitbox | null {
  // Last registered (top-most paint) wins if overlapping.
  for (let i = registry.noteheads.length - 1; i >= 0; i -= 1) {
    const hit = registry.noteheads[i]!;
    if (pointInRelationRect(x, y, hit.bounds)) return hit;
  }
  return null;
}

/**
 * Hit-test relations. Call only after notehead priority misses.
 * Prefer the smallest containing bounds (most specific glyph).
 */
export function findRelationAtPoint(
  registry: NotationRelationHitboxRegistry,
  x: number,
  y: number
): RelationHitResult | null {
  let best: RelationHitResult | null = null;
  let bestArea = Infinity;
  for (const hit of registry.relations) {
    if (!pointInRelationRect(x, y, hit.visualBounds)) continue;
    const area = hit.visualBounds.width * hit.visualBounds.height;
    if (area < bestArea) {
      best = hit;
      bestArea = area;
    }
  }
  return best;
}

/**
 * Resolve pointer against noteheads first, then relation glyphs.
 */
export function resolveNotationPointerHit(
  registry: NotationRelationHitboxRegistry,
  x: number,
  y: number
):
  | { kind: "notehead"; noteId: string }
  | { kind: "relation"; hit: RelationHitResult }
  | { kind: "none" } {
  const notehead = findNoteheadAtPoint(registry, x, y);
  if (notehead) {
    return { kind: "notehead", noteId: notehead.noteId };
  }
  const relation = findRelationAtPoint(registry, x, y);
  if (relation) {
    return { kind: "relation", hit: relation };
  }
  return { kind: "none" };
}

export function toSelectedNotationRelation(
  hit: RelationHitResult
): SelectedNotationRelation {
  return {
    relationType: hit.relationType,
    relationId: hit.relationId,
    instrumentId: hit.instrumentId,
    voiceId: hit.voiceId,
  };
}

/** Extract a VexFlow-like bounding box into RelationRect. */
export function relationRectFromVexBounds(bounds: {
  getX(): number;
  getY(): number;
  getW(): number;
  getH(): number;
} | null | undefined): RelationRect | null {
  if (!bounds) return null;
  const width = bounds.getW();
  const height = bounds.getH();
  if (!(width > 0) || !(height > 0)) return null;
  return {
    x: bounds.getX(),
    y: bounds.getY(),
    width,
    height,
  };
}
