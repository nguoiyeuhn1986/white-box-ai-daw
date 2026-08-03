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
import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import { resolvePartVoiceCatalog } from "@/lib/notation/voices";

export function buildFullScoreRangeUniverse(input: {
  model: OrchestralRenderModel;
  notesByStaff: Map<StaffId, Note[]>;
  documentMeasures: MeasureDefinition[];
  systemPlans: EngravedSystemPlan[];
  measureBeats: number;
  document?: OrchestralScoreDocument;
  /** Optional page packing for page-view caret navigation. */
  pagePlans?: readonly { pageIndex: number; systems: EngravedSystemPlan[] }[];
}): FullScoreRangeUniverse {
  const staffTopology: FullScoreStaffTopologyEntry[] = input.model.staves.map(
    (staff) => ({
      staffId: staff.staffId,
      instrumentId: staff.instrumentId,
      scoreOrder: staff.scoreOrder,
      visible: staff.visible,
      displayName: staff.displayName,
      role: staff.role,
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
    const defaultVoiceId = input.document
      ? resolvePartVoiceCatalog({
          instrumentId: String(staff.instrumentId),
          orchestralDocument: input.document,
        })?.voices.find(
          (voice) =>
            voice.enabled &&
            voice.ordinal === 1 &&
            String(voice.homeStaffId) === String(staff.staffId)
        )?.id
      : undefined;
    for (const note of staffNotes) {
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
        eventId: `${note.velocity <= 0 ? "rest" : "note"}:${note.id}`,
        eventType: note.velocity <= 0 ? "rest" : "note",
        ...(input.model.systemEngravingMeta.voiceIdByNoteId[note.id] ?? defaultVoiceId
          ? { voiceId: (input.model.systemEngravingMeta.voiceIdByNoteId[note.id] ?? defaultVoiceId) as import("@/types/orchestralScore").VoiceId }
          : {}),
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

  const measures = Object.freeze(
    input.documentMeasures
      .slice()
      .sort((a, b) => a.order - b.order)
      .map((measure) => {
        const measureIndex = measure.order;
        const plan =
          systemByMeasureIndex.get(measureIndex) ??
          input.systemPlans.find((p) =>
            p.measureIndices.includes(measureIndex)
          );
        return {
          measureId: asMeasureId(String(measure.id)),
          systemId: asSystemId(plan?.systemId ?? `sys-m${measureIndex}`),
          order: measure.order,
        };
      })
  );

  const pageIndexBySystemId = new Map<string, number>();
  if (input.pagePlans) {
    for (const page of input.pagePlans) {
      for (const system of page.systems) {
        pageIndexBySystemId.set(String(system.systemId), page.pageIndex);
      }
    }
  } else {
    input.systemPlans.forEach((plan, index) => {
      pageIndexBySystemId.set(String(plan.systemId), index);
    });
  }

  return {
    staffTopology,
    visibleInstrumentIds,
    notes: Object.freeze(notes),
    measureOrderById,
    measures,
    pageIndexBySystemId,
    measureBeats: input.measureBeats,
  };
}
