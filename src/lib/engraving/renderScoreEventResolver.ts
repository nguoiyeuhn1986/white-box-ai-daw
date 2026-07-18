import type { MeasureId } from "@/types/orchestralScore";
import type { ScoreEvent } from "@/types/scoreEventsScoped";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { RenderScoreEvent } from "@/lib/engraving/orchestralRenderModel";
import { compareRational } from "@/lib/orchestralScore/position/rational";

const EVENT_TYPE_PRIORITY: Record<ScoreEvent["type"], number> = {
  tempo: 0,
  tempoTransition: 1,
  keySignature: 2,
  timeSignature: 3,
  clef: 4,
  staffMeterContext: 5,
  rehearsalMark: 6,
  navigationMark: 7,
  scoreAnnotation: 8,
};

function measureOrder(
  document: OrchestralScoreDocument,
  measureId: MeasureId
): number {
  const measure = document.timeline.measures.find((m) => m.id === measureId);
  return measure?.order ?? Number.MAX_SAFE_INTEGER;
}

function compareScoreEvents(
  document: OrchestralScoreDocument,
  a: ScoreEvent,
  b: ScoreEvent
): number {
  const measureCmp =
    measureOrder(document, a.position.measureId) -
    measureOrder(document, b.position.measureId);
  if (measureCmp !== 0) return measureCmp;

  const offsetCmp = compareRational(a.position.offset, b.position.offset);
  if (offsetCmp !== 0) return offsetCmp;

  const typeCmp = EVENT_TYPE_PRIORITY[a.type] - EVENT_TYPE_PRIORITY[b.type];
  if (typeCmp !== 0) return typeCmp;

  // Prefer chronological order so later key/tempo/meter changes win when
  // multiple events share the same measure offset (legacy array order).
  const createdCmp = a.createdAt.localeCompare(b.createdAt);
  if (createdCmp !== 0) return createdCmp;
  const updatedCmp = a.updatedAt.localeCompare(b.updatedAt);
  if (updatedCmp !== 0) return updatedCmp;

  return a.id.localeCompare(b.id);
}

export function resolveScoreEventsForRender(
  document: OrchestralScoreDocument
): RenderScoreEvent[] {
  const sorted = [...document.scoreEvents].sort((a, b) =>
    compareScoreEvents(document, a, b)
  );

  return sorted.map((event) => ({
    event,
    effectiveAtMeasureId: event.position.measureId,
    targetStaffId:
      event.type === "clef" || event.type === "staffMeterContext"
        ? event.staffId
        : undefined,
  }));
}

export function isClefEventScopedToStaff(event: RenderScoreEvent): boolean {
  return event.event.type === "clef" && event.targetStaffId === event.event.staffId;
}
