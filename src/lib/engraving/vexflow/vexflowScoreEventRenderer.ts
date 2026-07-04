import type { ClefType, MeasureId, StaffId } from "@/types/orchestralScore";
import type { ScoreEvent } from "@/types/scoreEventsScoped";
import type { RenderScoreEvent } from "@/lib/engraving/orchestralRenderModel";
import type { Stave } from "vexflow";

export type EffectiveScoreEvents = {
  tempoText?: string;
  keySignature?: string;
  timeSignature?: string;
  clef?: ClefType;
  rehearsalMark?: string;
};

function eventsAtOrBeforeMeasure(
  events: RenderScoreEvent[],
  measureOrderIndex: number,
  documentMeasures: { id: MeasureId; order: number }[]
): ScoreEvent[] {
  const applicable: ScoreEvent[] = [];
  for (const entry of events) {
    const measure = documentMeasures.find((m) => m.id === entry.effectiveAtMeasureId);
    if (!measure) continue;
    if (measure.order <= measureOrderIndex) {
      applicable.push(entry.event);
    }
  }
  return applicable;
}

export function resolveEffectiveScoreEventsForMeasure(
  renderEvents: RenderScoreEvent[],
  measureOrderIndex: number,
  documentMeasures: { id: MeasureId; order: number }[],
  staffId?: StaffId
): EffectiveScoreEvents {
  const applicable = eventsAtOrBeforeMeasure(renderEvents, measureOrderIndex, documentMeasures);
  const effective: EffectiveScoreEvents = {};

  for (const event of applicable) {
    if (event.type === "tempo") {
      effective.tempoText = event.payload.text ?? `${event.payload.bpm}`;
    }
    if (event.type === "keySignature") {
      effective.keySignature = event.payload.key;
    }
    if (event.type === "timeSignature") {
      effective.timeSignature = `${event.payload.numerator}/${event.payload.denominator}`;
    }
    if (event.type === "clef" && staffId && event.staffId === staffId) {
      effective.clef = event.payload.clef as ClefType;
    }
    if (event.type === "rehearsalMark") {
      effective.rehearsalMark = event.payload.label;
    }
  }

  return effective;
}

export function vexflowClef(clef: ClefType): string {
  switch (clef) {
    case "bass":
      return "bass";
    case "alto":
      return "alto";
    case "tenor":
      return "tenor";
    case "percussion":
      return "percussion";
    default:
      return "treble";
  }
}

export function applyEffectiveScoreEventsToStave(
  stave: Stave,
  effective: EffectiveScoreEvents,
  options: { systemStart: boolean; lineStart: boolean; defaultClef: ClefType }
): void {
  const clef = effective.clef ?? options.defaultClef;
  if (options.systemStart) {
    stave.addClef(vexflowClef(clef));
    if (effective.keySignature) {
      stave.addKeySignature(effective.keySignature);
    }
    if (effective.timeSignature) {
      stave.addTimeSignature(effective.timeSignature);
    }
  } else if (options.lineStart) {
    stave.addClef(vexflowClef(clef));
  } else if (effective.clef) {
    stave.addClef(vexflowClef(effective.clef));
  }
}

export function measureOrderIndex(
  documentMeasures: { id: MeasureId; order: number }[],
  measureIndex: number
): number {
  const sorted = [...documentMeasures].sort((a, b) => a.order - b.order);
  return sorted[measureIndex]?.order ?? measureIndex;
}
