/**
 * Phase 2F.4F — Notation relation hit-test / selection model.
 * Geometry is session-only — never persisted on canonical relations.
 */

import type { InstrumentId, VoiceId } from "@/types/orchestralScore";

export type NotationRelationType = "tie" | "slur" | "tuplet" | "beam";

export type RelationRect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

/**
 * Hit result for a painted relation glyph (curve / bracket / beam).
 * Separate from note hitboxes — noteheads keep selection priority.
 */
export type RelationHitResult = {
  relationType: NotationRelationType;
  relationId: string;
  instrumentId: InstrumentId;
  voiceId: VoiceId;
  systemId?: string;
  measureId?: string;
  visualBounds: RelationRect;
};

/** Active Current Part relation selection (never mutates notes). */
export type SelectedNotationRelation = {
  relationType: NotationRelationType;
  relationId: string;
  instrumentId: InstrumentId;
  voiceId: VoiceId;
};

export function pointInRelationRect(
  x: number,
  y: number,
  rect: RelationRect
): boolean {
  return (
    x >= rect.x &&
    x <= rect.x + rect.width &&
    y >= rect.y &&
    y <= rect.y + rect.height
  );
}

export function unionRelationRects(
  rects: readonly RelationRect[]
): RelationRect | null {
  if (rects.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const rect of rects) {
    minX = Math.min(minX, rect.x);
    minY = Math.min(minY, rect.y);
    maxX = Math.max(maxX, rect.x + rect.width);
    maxY = Math.max(maxY, rect.y + rect.height);
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;
  return {
    x: minX,
    y: minY,
    width: Math.max(0, maxX - minX),
    height: Math.max(0, maxY - minY),
  };
}

/** Expand a rect for curve/bracket hit tolerance. */
export function expandRelationRect(
  rect: RelationRect,
  padX: number,
  padY: number
): RelationRect {
  return {
    x: rect.x - padX,
    y: rect.y - padY,
    width: rect.width + padX * 2,
    height: rect.height + padY * 2,
  };
}
