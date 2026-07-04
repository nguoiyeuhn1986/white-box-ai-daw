import type { MeasureId } from "@/types/orchestralScore";
import type { ScoreEvent } from "@/types/scoreEventsScoped";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { RenderScoreEvent } from "@/lib/engraving/orchestralRenderModel";
import { compareRational } from "@/lib/orchestralScore/position/rational";

const EVENT_TYPE_PRIORITY: Record<ScoreEvent["type"], number> = {
  tempo: 0,
  keySignature: 1,
  timeSignature: 2,
  clef: 3,
  rehearsalMark: 4,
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
    targetStaffId: event.type === "clef" ? event.staffId : undefined,
  }));
}

export function isClefEventScopedToStaff(event: RenderScoreEvent): boolean {
  return event.event.type === "clef" && event.targetStaffId === event.event.staffId;
}
