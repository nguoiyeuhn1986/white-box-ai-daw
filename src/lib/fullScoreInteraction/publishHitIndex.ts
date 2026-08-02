/**
 * Phase 3B.3 — Publish estimated hit geometry after system paint.
 */

import type { Note } from "@/types/music";
import type { EngravedSystemPlan } from "@/lib/engraving/engravedSystemPlan";
import type { PageMargins } from "@/lib/engraving/pageViewLayout";
import type { StaffId } from "@/types/orchestralScore";
import { asSystemId } from "@/types/orchestralScore";
import { estimateFullScorePaintGeometry } from "./estimatePaintGeometry";
import {
  buildLayoutRevisionForSystem,
  publishFullScoreSystemHitIndex,
  removeFullScoreSystemHitIndex,
} from "./fullScoreInteractionStore";
import type {
  FullScorePaintGeometryRecord,
  FullScoreViewMode,
} from "./hitTestTypes";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asStaffId,
} from "@/types/orchestralScore";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";

export function publishEstimatedFullScoreSystemHitIndex(input: {
  engraved: EngravedSystemPlan;
  notesByStaff: Map<StaffId, Note[]>;
  layoutWidth: number;
  height: number;
  measureBeats: number;
  zoom: number;
  viewMode: FullScoreViewMode;
  pageMargins?: Partial<PageMargins>;
  offsetX?: number;
  offsetY?: number;
  contentHash?: string;
  layoutHash?: string;
  voiceIdByNoteId?: Readonly<Record<string, string>>;
  eventGeometry?: readonly {
    kind: "note" | "rest";
    noteIds: readonly string[];
    instrumentId: string;
    staffId: string;
    measureId: string;
    position: { numerator: number; denominator: number };
    bounds: { x: number; y: number; width: number; height: number };
  }[];
}): void {
  const estimated = estimateFullScorePaintGeometry({
    engraved: input.engraved,
    notesByStaff: input.notesByStaff,
    layoutWidth: input.layoutWidth,
    height: input.height,
    measureBeats: input.measureBeats,
    pageMargins: input.pageMargins,
    offsetX: input.offsetX,
    offsetY: input.offsetY,
    voiceIdByNoteId: input.voiceIdByNoteId,
  });
  let records: FullScorePaintGeometryRecord[] = estimated;
  if (input.eventGeometry) {
    records = estimated.filter(
      (record) =>
        record.entityType !== "note" &&
        record.entityType !== "rest" &&
        record.entityType !== "chord"
    );
    for (const event of input.eventGeometry) {
          const position = normalizeRational(event.position);
          const bounds = {
            ...event.bounds,
            x: event.bounds.x + (input.offsetX ?? 0),
            y: event.bounds.y + (input.offsetY ?? 0),
          };
          const instrumentId = asInstrumentId(event.instrumentId);
          const staffId = asStaffId(event.staffId);
          const measureId = asMeasureId(event.measureId);
          if (event.kind === "rest") {
            const eventId = `rest:${event.staffId}:${event.measureId}:${position.numerator}/${position.denominator}`;
            records.push({
              entityType: "rest" as const,
              entityId: eventId,
              eventId,
              instrumentId,
              staffId,
              measureId,
              systemId: asSystemId(input.engraved.systemId),
              position,
              bounds,
            });
            continue;
          }
          for (const id of event.noteIds) {
            const noteId = asNoteId(id);
            const voiceId = input.voiceIdByNoteId?.[id] as import("@/types/orchestralScore").VoiceId | undefined;
            records.push({
              entityType: "note" as const,
              entityId: id,
              eventId: `note:${id}`,
              noteIds: [noteId],
              instrumentId,
              staffId,
              measureId,
              systemId: asSystemId(input.engraved.systemId),
              position,
              ...(voiceId ? { voiceId } : {}),
              bounds,
            });
          }
          if (event.noteIds.length >= 2) {
            records.push({
              entityType: "chord" as const,
              entityId: `chord:${event.noteIds.join("+")}`,
              noteIds: event.noteIds.map(asNoteId),
              instrumentId,
              staffId,
              measureId,
              systemId: asSystemId(input.engraved.systemId),
              position,
              bounds,
            });
          }
    }
  }
  const layoutRevision = buildLayoutRevisionForSystem({
    systemId: input.engraved.systemId,
    contentHash: input.contentHash,
    layoutHash: input.layoutHash,
    width: input.layoutWidth,
    zoom: input.zoom,
    viewMode: input.viewMode,
  });
  publishFullScoreSystemHitIndex(
    {
      systemId: asSystemId(input.engraved.systemId),
      layoutRevision,
      records,
    },
    { viewMode: input.viewMode, zoom: input.zoom }
  );
}

export function unpublishFullScoreSystemHitIndex(systemId: string): void {
  removeFullScoreSystemHitIndex(systemId);
}
