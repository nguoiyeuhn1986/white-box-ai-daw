/**
 * Phase 2F.6G — Rebuild session performance-mark hitboxes after paint.
 * Uses paint-session geometry only — never persists bounds on canonical marks.
 */

import type { RelationRect } from "@/types/notationRelationHit";
import type {
  PreparedArpeggioMark,
  PreparedBetweenTremoloMark,
  PreparedGlissandoMark,
  PreparedOttavaMark,
  PreparedPedalMark,
  PreparedSingleTremoloMark,
} from "@/lib/notation/voices/partVoiceRenderTypes";
import type { MeasureStaffPaintGeometry } from "@/lib/notation/expressive/rebuildExpressiveMarkHitboxes";
import { fragmentPedalForMeasure } from "@/lib/notation/performance/pedalRender";
import { fragmentOttavaForMeasure } from "@/lib/notation/performance/ottavaRender";
import { resolveOttavaSide } from "@/lib/notation/performance/ottavaRender";
import {
  beginPerformanceMarkHitboxPaint,
  buildPerformanceMarkHit,
  registerPerformanceMarkHitbox,
  type PerformanceMarkHitboxRegistry,
} from "@/lib/notation/performance/performanceMarkHitboxes";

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

function unionNoteBounds(
  noteIds: readonly string[],
  noteIdToStaveNote: ReadonlyMap<string, unknown>
): RelationRect | null {
  let union: RelationRect | null = null;
  for (const noteId of noteIds) {
    const head = staveNoteBounds(
      noteIdToStaveNote.get(noteId) as BoundsSource | undefined
    );
    if (!head) continue;
    if (!union) {
      union = { ...head };
      continue;
    }
    const x2 = Math.max(union.x + union.width, head.x + head.width);
    const y2 = Math.max(union.y + union.height, head.y + head.height);
    union = {
      x: Math.min(union.x, head.x),
      y: Math.min(union.y, head.y),
      width: x2 - Math.min(union.x, head.x),
      height: y2 - Math.min(union.y, head.y),
    };
  }
  return union;
}

export type RebuildPerformanceMarkHitboxesInput = {
  registry: PerformanceMarkHitboxRegistry;
  instrumentId: string;
  noteIdToStaveNote: ReadonlyMap<string, unknown>;
  pedals: readonly PreparedPedalMark[];
  ottavas: readonly PreparedOttavaMark[];
  singleTremolos: readonly PreparedSingleTremoloMark[];
  betweenTremolos: readonly PreparedBetweenTremoloMark[];
  arpeggios: readonly PreparedArpeggioMark[];
  glissandos: readonly PreparedGlissandoMark[];
  measureGeometries: readonly MeasureStaffPaintGeometry[];
};

export function rebuildPerformanceMarkHitboxesAfterPaint(
  input: RebuildPerformanceMarkHitboxesInput
): void {
  beginPerformanceMarkHitboxPaint(input.registry, input.instrumentId);

  const geometryKey = (measureIndex: number, staffId: string) =>
    `${measureIndex}|${staffId}`;
  const geometryByKey = new Map<string, MeasureStaffPaintGeometry>();
  for (const geometry of input.measureGeometries) {
    geometryByKey.set(
      geometryKey(geometry.measureIndex, String(geometry.staffId)),
      geometry
    );
  }

  for (const pedal of input.pedals) {
    for (const geometry of input.measureGeometries) {
      if (String(geometry.staffId) !== String(pedal.staffId)) continue;
      const fragment = fragmentPedalForMeasure(
        {
          id: pedal.id,
          kind: pedal.kind,
          style: pedal.style,
          instrumentId: pedal.instrumentId,
          staffId: pedal.staffId,
          startMeasureId: pedal.startMeasureId,
          endMeasureId: pedal.endMeasureId,
          startMeasureIndex: pedal.startMeasureIndex,
          endMeasureIndex: pedal.endMeasureIndex,
          startPosition: pedal.startPosition,
          endPosition: pedal.endPosition,
          startBeatInMeasure: pedal.startBeatInMeasure,
          endBeatInMeasure: pedal.endBeatInMeasure,
          startText: pedal.startText,
          endText: pedal.endText,
          changeBeatsByMeasure: pedal.changeBeatsByMeasure,
        },
        geometry.measureIndex,
        geometry.measureBeats
      );
      if (!fragment) continue;
      const x1 = beatToX(fragment.startBeatInMeasure, geometry);
      const x2 = beatToX(fragment.endBeatInMeasure, geometry);
      if (!(x2 > x1)) continue;
      registerPerformanceMarkHitbox(
        input.registry,
        buildPerformanceMarkHit({
          markType: "pedal",
          markId: pedal.id,
          instrumentId: pedal.instrumentId || input.instrumentId,
          staffId: pedal.staffId,
          measureId: pedal.startMeasureId,
          bounds: {
            x: x1,
            y: geometry.belowY + 2,
            width: x2 - x1,
            height: 10,
          },
          padX: 1,
          padY: 2,
        })
      );
    }
  }

  for (const ottava of input.ottavas) {
    for (const geometry of input.measureGeometries) {
      if (String(geometry.staffId) !== String(ottava.staffId)) continue;
      const fragment = fragmentOttavaForMeasure(
        {
          id: ottava.id,
          kind: ottava.kind,
          placement: ottava.placement,
          instrumentId: ottava.instrumentId,
          staffId: ottava.staffId,
          startMeasureId: ottava.startMeasureId,
          endMeasureId: ottava.endMeasureId,
          startMeasureIndex: ottava.startMeasureIndex,
          endMeasureIndex: ottava.endMeasureIndex,
          startPosition: ottava.startPosition,
          endPosition: ottava.endPosition,
          startBeatInMeasure: ottava.startBeatInMeasure,
          endBeatInMeasure: ottava.endBeatInMeasure,
          label: ottava.label,
        },
        geometry.measureIndex,
        geometry.measureBeats
      );
      if (!fragment) continue;
      const x1 = beatToX(fragment.startBeatInMeasure, geometry);
      const x2 = beatToX(fragment.endBeatInMeasure, geometry);
      if (!(x2 > x1)) continue;
      const side = resolveOttavaSide(ottava.kind, ottava.placement);
      const y = side === "above" ? geometry.aboveY - 8 : geometry.belowY;
      registerPerformanceMarkHitbox(
        input.registry,
        buildPerformanceMarkHit({
          markType: "ottava",
          markId: ottava.id,
          instrumentId: ottava.instrumentId || input.instrumentId,
          staffId: ottava.staffId,
          measureId: ottava.startMeasureId,
          bounds: {
            x: x1,
            y,
            width: x2 - x1,
            height: 12,
          },
          padX: 1,
          padY: 2,
        })
      );
    }
  }

  for (const mark of input.singleTremolos) {
    const head = unionNoteBounds(mark.targetNoteIds, input.noteIdToStaveNote);
    if (!head) continue;
    let staffId = "";
    let bestDist = Infinity;
    for (const geometry of input.measureGeometries) {
      const x0 = geometry.noteStartX - 8;
      const x1 = geometry.noteStartX + Math.max(1, geometry.formatWidth) + 8;
      const midX = head.x + head.width / 2;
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
    registerPerformanceMarkHitbox(
      input.registry,
      buildPerformanceMarkHit({
        markType: "tremolo",
        markId: mark.id,
        instrumentId: mark.instrumentId || input.instrumentId,
        staffId,
        bounds: {
          x: head.x - 2,
          y: head.y - 4,
          width: Math.max(10, head.width + 4),
          height: Math.max(8, head.height + 6),
        },
        padX: 2,
        padY: 2,
      })
    );
  }

  for (const mark of input.betweenTremolos) {
    const first = unionNoteBounds(mark.firstNoteIds, input.noteIdToStaveNote);
    const second = unionNoteBounds(mark.secondNoteIds, input.noteIdToStaveNote);
    if (!first || !second) continue;
    const bounds: RelationRect = {
      x: Math.min(first.x, second.x),
      y: Math.min(first.y, second.y),
      width:
        Math.max(first.x + first.width, second.x + second.width) -
        Math.min(first.x, second.x),
      height:
        Math.max(first.y + first.height, second.y + second.height) -
        Math.min(first.y, second.y),
    };
    let staffId = "";
    let bestDist = Infinity;
    for (const geometry of input.measureGeometries) {
      const midX = bounds.x + bounds.width / 2;
      const x0 = geometry.noteStartX - 8;
      const x1 = geometry.noteStartX + Math.max(1, geometry.formatWidth) + 8;
      if (midX < x0 || midX > x1) continue;
      const bandMid = (geometry.aboveY + geometry.belowY) / 2;
      const dist = Math.abs(bounds.y - bandMid);
      if (dist < bestDist) {
        bestDist = dist;
        staffId = String(geometry.staffId);
      }
    }
    if (!staffId && input.measureGeometries[0]) {
      staffId = String(input.measureGeometries[0].staffId);
    }
    if (!staffId) continue;
    registerPerformanceMarkHitbox(
      input.registry,
      buildPerformanceMarkHit({
        markType: "tremolo",
        markId: mark.id,
        instrumentId: mark.instrumentId || input.instrumentId,
        staffId,
        bounds,
        padX: 2,
        padY: 2,
      })
    );
  }

  for (const mark of input.arpeggios) {
    const head = unionNoteBounds(mark.targetNoteIds, input.noteIdToStaveNote);
    if (!head) continue;
    let staffId = "";
    let bestDist = Infinity;
    for (const geometry of input.measureGeometries) {
      const midX = head.x + head.width / 2;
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
    registerPerformanceMarkHitbox(
      input.registry,
      buildPerformanceMarkHit({
        markType: "arpeggio",
        markId: mark.id,
        instrumentId: mark.instrumentId || input.instrumentId,
        staffId,
        bounds: {
          x: head.x - 6,
          y: head.y,
          width: Math.max(8, head.width + 12),
          height: Math.max(10, head.height),
        },
        padX: 2,
        padY: 2,
      })
    );
  }

  for (const mark of input.glissandos) {
    const from = staveNoteBounds(
      input.noteIdToStaveNote.get(mark.fromNoteId) as BoundsSource | undefined
    );
    const to = staveNoteBounds(
      input.noteIdToStaveNote.get(mark.toNoteId) as BoundsSource | undefined
    );
    if (!from || !to) continue;
    const bounds: RelationRect = {
      x: Math.min(from.x, to.x),
      y: Math.min(from.y, to.y) - 6,
      width:
        Math.max(from.x + from.width, to.x + to.width) -
        Math.min(from.x, to.x),
      height:
        Math.max(from.y + from.height, to.y + to.height) -
        Math.min(from.y, to.y) +
        12,
    };
    let staffId = "";
    let bestDist = Infinity;
    for (const geometry of input.measureGeometries) {
      const midX = bounds.x + bounds.width / 2;
      const x0 = geometry.noteStartX - 8;
      const x1 = geometry.noteStartX + Math.max(1, geometry.formatWidth) + 8;
      if (midX < x0 || midX > x1) continue;
      const bandMid = (geometry.aboveY + geometry.belowY) / 2;
      const dist = Math.abs(bounds.y - bandMid);
      if (dist < bestDist) {
        bestDist = dist;
        staffId = String(geometry.staffId);
      }
    }
    if (!staffId && input.measureGeometries[0]) {
      staffId = String(input.measureGeometries[0].staffId);
    }
    if (!staffId) continue;
    registerPerformanceMarkHitbox(
      input.registry,
      buildPerformanceMarkHit({
        markType: "glissando",
        markId: mark.id,
        instrumentId: mark.instrumentId || input.instrumentId,
        staffId,
        bounds,
        padX: 2,
        padY: 2,
      })
    );
  }
}
