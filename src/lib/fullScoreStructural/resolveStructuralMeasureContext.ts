/**
 * Phase 3F.9 — Resolve active measure / range context for structural UI.
 * Pure helpers — no store mutation.
 */

import type {
  FullScoreCaretState,
  FullScoreSelectionState,
} from "@/lib/fullScoreInteraction/types";
import type { MeasureId } from "@/types/orchestralScore";
import type { ScoreTimeline } from "@/types/scoreTimeline";
import { asMeasureId } from "@/types/orchestralScore";

export type StructuralMeasureContext = {
  measureId: MeasureId;
  order: number;
  nextMeasureId: MeasureId | null;
  previousMeasureId: MeasureId | null;
  orderedMeasureIds: readonly MeasureId[];
};

export type StructuralMeasureRangeContext = {
  startMeasureId: MeasureId;
  endMeasureId: MeasureId;
  measureIds: readonly MeasureId[];
};

function orderedMeasures(timeline: ScoreTimeline | null | undefined) {
  return [...(timeline?.measures ?? [])].sort((a, b) => a.order - b.order);
}

/**
 * Prefer caret measure, then first selected entity measure, then selection range.
 */
export function resolveActiveStructuralMeasureId(input: {
  caret: FullScoreCaretState | null | undefined;
  selection: FullScoreSelectionState;
  timeline: ScoreTimeline | null | undefined;
}): MeasureId | null {
  const measures = orderedMeasures(input.timeline);
  const live = new Set(measures.map((m) => String(m.id)));

  if (input.caret?.measureId && live.has(String(input.caret.measureId))) {
    return input.caret.measureId;
  }

  for (const entity of input.selection.selectedEntities) {
    if ("measureId" in entity && entity.measureId && live.has(String(entity.measureId))) {
      return entity.measureId;
    }
  }

  if (input.selection.range) {
    const start = input.selection.range.start?.measureId;
    if (start && live.has(String(start))) {
      return asMeasureId(String(start));
    }
  }

  return null;
}

export function resolveStructuralMeasureContext(input: {
  measureId: MeasureId | null;
  timeline: ScoreTimeline | null | undefined;
}): StructuralMeasureContext | null {
  if (!input.measureId) return null;
  const measures = orderedMeasures(input.timeline);
  const index = measures.findIndex(
    (m) => String(m.id) === String(input.measureId)
  );
  if (index < 0) return null;
  const current = measures[index]!;
  return {
    measureId: current.id,
    order: current.order,
    previousMeasureId: index > 0 ? measures[index - 1]!.id : null,
    nextMeasureId:
      index < measures.length - 1 ? measures[index + 1]!.id : null,
    orderedMeasureIds: measures.map((m) => m.id),
  };
}

/**
 * Contiguous measure range from selection entities / range, else active + next.
 */
export function resolveStructuralMeasureRangeContext(input: {
  caret: FullScoreCaretState | null | undefined;
  selection: FullScoreSelectionState;
  timeline: ScoreTimeline | null | undefined;
}): StructuralMeasureRangeContext | null {
  const measures = orderedMeasures(input.timeline);
  if (measures.length === 0) return null;
  const orderById = new Map(measures.map((m) => [String(m.id), m.order]));

  const selectedIds = new Set<string>();
  for (const entity of input.selection.selectedEntities) {
    if ("measureId" in entity && entity.measureId) {
      selectedIds.add(String(entity.measureId));
    }
  }
  if (input.selection.range?.start?.measureId) {
    selectedIds.add(String(input.selection.range.start.measureId));
  }
  if (input.selection.range?.end?.measureId) {
    selectedIds.add(String(input.selection.range.end.measureId));
  }

  const orderedSelected = measures
    .filter((m) => selectedIds.has(String(m.id)))
    .map((m) => m.id);

  if (orderedSelected.length >= 2) {
    return {
      startMeasureId: orderedSelected[0]!,
      endMeasureId: orderedSelected[orderedSelected.length - 1]!,
      measureIds: orderedSelected,
    };
  }

  const active = resolveActiveStructuralMeasureId(input);
  if (!active) return null;
  const ctx = resolveStructuralMeasureContext({
    measureId: active,
    timeline: input.timeline,
  });
  if (!ctx?.nextMeasureId) {
    return {
      startMeasureId: active,
      endMeasureId: active,
      measureIds: [active],
    };
  }
  const startOrder = orderById.get(String(active)) ?? 0;
  const endOrder = orderById.get(String(ctx.nextMeasureId)) ?? startOrder;
  const span = measures
    .filter((m) => m.order >= startOrder && m.order <= endOrder)
    .map((m) => m.id);
  return {
    startMeasureId: active,
    endMeasureId: ctx.nextMeasureId,
    measureIds: span,
  };
}
