/**
 * Phase 3B.4 — Build range universe from Full Score render model.
 */

import type { Note } from "@/types/music";
import type { MeasureDefinition } from "@/types/scoreTimeline";
import type { OrchestralRenderModel } from "@/lib/engraving/orchestralRenderModel";
import type { EngravedSystemPlan } from "@/lib/engraving/engravedSystemPlan";
import {
  asMeasureId,
  asNoteId,
  asSystemId,
  type StaffId,
} from "@/types/orchestralScore";
import type {
  FullScoreRangeNote,
  FullScoreRangeUniverse,
  FullScoreStaffTopologyEntry,
} from "./rangeSelection";

export function buildFullScoreRangeUniverse(input: {
  model: OrchestralRenderModel;
  notesByStaff: Map<StaffId, Note[]>;
  documentMeasures: MeasureDefinition[];
  systemPlans: EngravedSystemPlan[];
  measureBeats: number;
}): FullScoreRangeUniverse {
  const staffTopology: FullScoreStaffTopologyEntry[] = input.model.staves.map(
    (staff) => ({
      staffId: staff.staffId,
      instrumentId: staff.instrumentId,
      scoreOrder: staff.scoreOrder,
      visible: staff.visible,
    })
  );

  const visibleInstrumentIds = input.model.staves
    .filter((s) => s.visible !== false)
    .map((s) => String(s.instrumentId));

  const measureOrderById = new Map<string, number>();
  for (const measure of input.documentMeasures) {
    measureOrderById.set(String(measure.id), measure.order);
  }

  const systemByMeasureIndex = new Map<number, EngravedSystemPlan>();
  for (const plan of input.systemPlans) {
    for (const measureIndex of plan.measureIndices) {
      systemByMeasureIndex.set(measureIndex, plan);
    }
  }

  const notes: FullScoreRangeNote[] = [];
  for (const staff of input.model.staves) {
    if (staff.visible === false) continue;
    const staffNotes = input.notesByStaff.get(staff.staffId) ?? [];
    for (const note of staffNotes) {
      if (note.velocity <= 0) continue;
      const measureIndex = Math.floor(note.time / input.measureBeats);
      const plan = systemByMeasureIndex.get(measureIndex);
      if (!plan) continue;
      const col = plan.measureIndices.indexOf(measureIndex);
      const measureId =
        plan.measureIds[col] ?? asMeasureId(`m${measureIndex}`);
      const onset = note.time - measureIndex * input.measureBeats;
      const numerator = Math.round(onset * 1000);
      notes.push({
        noteId: asNoteId(note.id),
        instrumentId: staff.instrumentId,
        staffId: staff.staffId,
        measureId,
        systemId: asSystemId(plan.systemId),
        position: {
          numerator,
          denominator: Math.max(1, Math.round(input.measureBeats * 1000)),
        },
      });
    }
  }

  return {
    staffTopology,
    visibleInstrumentIds,
    notes: Object.freeze(notes),
    measureOrderById,
  };
}
