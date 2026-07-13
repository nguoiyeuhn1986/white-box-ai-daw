/**
 * Phase 2F.5F — Rebuild session expressive-mark hitboxes after paint.
 * Uses paint-session geometry only — never persists bounds on canonical marks.
 */

import type { RelationRect } from "@/types/notationRelationHit";
import type {
  PreparedArticulation,
  PreparedDynamicMark,
  PreparedHairpinMark,
  PreparedExpressionTextMark,
} from "@/lib/notation/voices/partVoiceRenderTypes";
import {
  beginExpressiveMarkHitboxPaint,
  buildExpressiveMarkHit,
  registerExpressiveMarkHitbox,
  type ExpressiveMarkHitboxRegistry,
} from "@/lib/notation/expressive/expressiveMarkHitboxes";
import { resolveDynamicSide } from "@/lib/notation/expressive/dynamicRender";
import {
  resolveExpressionTextSide,
} from "@/lib/notation/expressive/expressionTextRender";
import { resolveHairpinSide } from "@/lib/notation/expressive/hairpinRender";
import { fragmentHairpinForMeasure } from "@/lib/notation/expressive/hairpinRender";

export type MeasureStaffPaintGeometry = {
  measureIndex: number;
  staffId: string;
  noteStartX: number;
  formatWidth: number;
  measureBeats: number;
  /** Y for marks above the staff. */
  aboveY: number;
  /** Y for marks below the staff. */
  belowY: number;
};

type BoundsSource = {
  getBoundingBox?: () =>
    | { getX(): number; getY(): number; getW(): number; getH(): number }
    | { x: number; y: number; w: number; h: number }
    | undefined;
  getNoteHeadBounds?: () =>
    | { getX(): number; getY(): number; getW(): number; getH(): number }
    | { x: number; y: number; w: number; h: number }
    | undefined;
};

function vexRectToRelationRect(
  bounds:
    | { getX(): number; getY(): number; getW(): number; getH(): number }
    | { x: number; y: number; w: number; h: number }
    | null
    | undefined
): RelationRect | null {
  if (!bounds) return null;
  if ("getX" in bounds) {
    const width = bounds.getW();
    const height = bounds.getH();
    if (!(width > 0) || !(height > 0)) return null;
    return { x: bounds.getX(), y: bounds.getY(), width, height };
  }
  if (!(bounds.w > 0) || !(bounds.h > 0)) return null;
  return { x: bounds.x, y: bounds.y, width: bounds.w, height: bounds.h };
}

function staveNoteBounds(note: BoundsSource | undefined): RelationRect | null {
  if (!note) return null;
  const head =
    typeof note.getNoteHeadBounds === "function"
      ? vexRectToRelationRect(note.getNoteHeadBounds())
      : null;
  if (head) return head;
  if (typeof note.getBoundingBox === "function") {
    return vexRectToRelationRect(note.getBoundingBox());
  }
  return null;
}

function beatToX(
  beat: number,
  geometry: MeasureStaffPaintGeometry
): number {
  const clamped = Math.max(0, Math.min(geometry.measureBeats, beat));
  const ratio =
    geometry.measureBeats > 0 ? clamped / geometry.measureBeats : 0;
  return geometry.noteStartX + ratio * Math.max(1, geometry.formatWidth);
}

function estimateTextWidth(text: string, size = 11): number {
  return Math.max(10, Math.min(120, text.length * size * 0.55));
}

export type RebuildExpressiveMarkHitboxesInput = {
  registry: ExpressiveMarkHitboxRegistry;
  instrumentId: string;
  noteIdToStaveNote: ReadonlyMap<string, unknown>;
  articulations: readonly PreparedArticulation[];
  dynamics: readonly PreparedDynamicMark[];
  hairpins: readonly PreparedHairpinMark[];
  expressionTexts: readonly PreparedExpressionTextMark[];
  measureGeometries: readonly MeasureStaffPaintGeometry[];
};

/**
 * Clear and rebuild expressive-mark hitboxes for the active Current Part.
 * Call after paint so beat→x / stave Y mapping matches glyphs.
 */
export function rebuildExpressiveMarkHitboxesAfterPaint(
  input: RebuildExpressiveMarkHitboxesInput
): void {
  beginExpressiveMarkHitboxPaint(input.registry, input.instrumentId);

  const geometryKey = (measureIndex: number, staffId: string) =>
    `${measureIndex}|${staffId}`;
  const geometryByKey = new Map<string, MeasureStaffPaintGeometry>();
  for (const geometry of input.measureGeometries) {
    geometryByKey.set(
      geometryKey(geometry.measureIndex, String(geometry.staffId)),
      geometry
    );
  }

  // Articulations — tight pad near the target notehead (glyph-sized, not staff-wide).
  for (const mark of input.articulations) {
    for (const noteId of mark.targetNoteIds) {
      const staveNote = input.noteIdToStaveNote.get(noteId) as
        | BoundsSource
        | undefined;
      const head = staveNoteBounds(staveNote);
      if (!head) continue;
      const midX = head.x + head.width / 2;
      let staffId = "";
      let bestDist = Infinity;
      for (const geometry of input.measureGeometries) {
        const x0 = geometry.noteStartX - 8;
        const x1 = geometry.noteStartX + Math.max(1, geometry.formatWidth) + 8;
        if (midX < x0 || midX > x1) continue;
        const bandMid = (geometry.aboveY + geometry.belowY) / 2;
        const dist = Math.abs(head.y - bandMid);
        if (dist < bestDist) {
          bestDist = dist;
          staffId = String(geometry.staffId);
        }
      }
      if (!staffId && input.measureGeometries[0]) {
        staffId = String(input.measureGeometries[0].staffId);
      }
      if (!staffId) continue;
      const side = mark.placement === "below" ? "below" : "above";
      const glyphH = 10;
      const bounds: RelationRect =
        side === "above"
          ? {
              x: head.x,
              y: head.y - glyphH - 2,
              width: Math.max(8, head.width),
              height: glyphH,
            }
          : {
              x: head.x,
              y: head.y + head.height + 1,
              width: Math.max(8, head.width),
              height: glyphH,
            };
      registerExpressiveMarkHitbox(
        input.registry,
        buildExpressiveMarkHit({
          markType: "articulation",
          markId: mark.id,
          instrumentId: input.instrumentId,
          staffId,
          bounds,
          padX: 2,
          padY: 2,
        })
      );
      break;
    }
  }

  // Dynamics — tight glyph-sized boxes at beat→x.
  for (const mark of input.dynamics) {
    if (mark.measureIndex == null) continue;
    const geometry = geometryByKey.get(
      geometryKey(mark.measureIndex, String(mark.staffId))
    );
    if (!geometry) continue;
    const side = resolveDynamicSide(mark.placement);
    const x = beatToX(mark.beatInMeasure, geometry);
    const width = estimateTextWidth(mark.kind, 12);
    const y = side === "above" ? geometry.aboveY - 8 : geometry.belowY - 4;
    registerExpressiveMarkHitbox(
      input.registry,
      buildExpressiveMarkHit({
        markType: "dynamic",
        markId: mark.id,
        instrumentId: mark.instrumentId || input.instrumentId,
        staffId: mark.staffId,
        measureId: mark.measureId,
        bounds: { x: x - 2, y, width, height: 12 },
        padX: 2,
        padY: 2,
      })
    );
  }

  // Hairpins — one tight box per measure fragment.
  for (const hairpin of input.hairpins) {
    for (const geometry of input.measureGeometries) {
      if (String(geometry.staffId) !== String(hairpin.staffId)) continue;
      const fragment = fragmentHairpinForMeasure(
        {
          id: hairpin.id,
          kind: hairpin.kind,
          placement: hairpin.placement,
          instrumentId: hairpin.instrumentId,
          staffId: hairpin.staffId,
          startMeasureId: hairpin.startMeasureId,
          endMeasureId: hairpin.endMeasureId,
          startMeasureIndex: hairpin.startMeasureIndex,
          endMeasureIndex: hairpin.endMeasureIndex,
          startPosition: hairpin.startPosition,
          endPosition: hairpin.endPosition,
          startBeatInMeasure: hairpin.startBeatInMeasure,
          endBeatInMeasure: hairpin.endBeatInMeasure,
        },
        geometry.measureIndex,
        geometry.measureBeats
      );
      if (!fragment) continue;
      const x1 = beatToX(fragment.startBeatInMeasure, geometry);
      const x2 = beatToX(fragment.endBeatInMeasure, geometry);
      if (!(x2 > x1)) continue;
      const side = resolveHairpinSide(hairpin.placement);
      const y = side === "above" ? geometry.aboveY : geometry.belowY;
      registerExpressiveMarkHitbox(
        input.registry,
        buildExpressiveMarkHit({
          markType: "hairpin",
          markId: hairpin.id,
          instrumentId: hairpin.instrumentId || input.instrumentId,
          staffId: hairpin.staffId,
          measureId: hairpin.startMeasureId,
          bounds: {
            x: x1,
            y: y - 6,
            width: x2 - x1,
            height: 12,
          },
          padX: 1,
          padY: 2,
        })
      );
    }
  }

  // Expression / technique text
  for (const mark of input.expressionTexts) {
    if (mark.measureIndex == null) continue;
    const geometry = geometryByKey.get(
      geometryKey(mark.measureIndex, String(mark.staffId))
    );
    if (!geometry) continue;
    const side = resolveExpressionTextSide(mark.placement, mark.category);
    const x = beatToX(mark.beatInMeasure, geometry);
    const width = estimateTextWidth(mark.text, 11);
    const y = side === "above" ? geometry.aboveY - 10 : geometry.belowY;
    registerExpressiveMarkHitbox(
      input.registry,
      buildExpressiveMarkHit({
        markType: "expressionText",
        markId: mark.id,
        instrumentId: mark.instrumentId || input.instrumentId,
        staffId: mark.staffId,
        measureId: mark.measureId,
        bounds: { x: x - 1, y, width, height: 12 },
        padX: 2,
        padY: 2,
      })
    );
  }
}
