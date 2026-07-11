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

export type SystemStartAttributeOptions = {
  systemStart: boolean;
  lineStart: boolean;
  defaultClef: ClefType;
  /** Used when no key event is resolved for this measure. */
  fallbackKeySignature?: string;
  /** Used when no time event is resolved for this measure. */
  fallbackTimeSignature?: string;
};

export type ResolvedSystemStartAttributes = {
  restate: boolean;
  clef: ClefType;
  keySignature?: string;
  timeSignature?: string;
  missing: Array<"clef" | "keySignature" | "timeSignature">;
};

/**
 * True for the first measure column of any system (first score system or later).
 * Continuous and Page views share this policy via renderOrchestralSystem flags.
 */
export function isSystemInitialColumn(options: {
  systemStart: boolean;
  lineStart: boolean;
}): boolean {
  return options.systemStart || options.lineStart;
}

/**
 * Resolve clef/key/time that must appear on every visible staff at system start.
 */
export function resolveSystemStartAttributes(
  effective: EffectiveScoreEvents,
  options: SystemStartAttributeOptions
): ResolvedSystemStartAttributes {
  const restate = isSystemInitialColumn(options);
  const clef = effective.clef ?? options.defaultClef;
  const keySignature = effective.keySignature ?? options.fallbackKeySignature;
  const timeSignature = effective.timeSignature ?? options.fallbackTimeSignature;
  const missing: ResolvedSystemStartAttributes["missing"] = [];
  if (!restate) {
    return { restate, clef, keySignature, timeSignature, missing };
  }
  if (!clef) missing.push("clef");
  if (!keySignature) missing.push("keySignature");
  if (!timeSignature) missing.push("timeSignature");
  return { restate, clef, keySignature, timeSignature, missing };
}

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

/**
 * Apply clef / key / time to a stave.
 * At every system-initial column, restates clef + key + time on every staff.
 */
export function applyEffectiveScoreEventsToStave(
  stave: Stave,
  effective: EffectiveScoreEvents,
  options: SystemStartAttributeOptions
): ResolvedSystemStartAttributes {
  const resolved = resolveSystemStartAttributes(effective, options);
  if (resolved.restate) {
    stave.addClef(vexflowClef(resolved.clef));
    if (resolved.keySignature) {
      stave.addKeySignature(resolved.keySignature);
    }
    if (resolved.timeSignature) {
      stave.addTimeSignature(resolved.timeSignature);
    }
    return resolved;
  }
  if (effective.clef) {
    stave.addClef(vexflowClef(effective.clef));
  }
  return resolved;
}

export function measureOrderIndex(
  documentMeasures: { id: MeasureId; order: number }[],
  measureIndex: number
): number {
  const sorted = [...documentMeasures].sort((a, b) => a.order - b.order);
  return sorted[measureIndex]?.order ?? measureIndex;
}
