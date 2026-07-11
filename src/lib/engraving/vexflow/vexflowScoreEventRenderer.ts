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
  /**
   * Staff identity used by the shared Page/Continuous key-signature policy.
   * When omitted, key signatures follow the pitched-staff default (apply).
   */
  staffClef?: ClefType;
  staffRole?: "main" | "upper" | "lower" | "percussion";
  staffFamily?: string;
  instrumentId?: string;
};

export type SystemStartAttributeKind = "clef" | "keySignature" | "timeSignature";

export type ResolvedSystemStartAttributes = {
  restate: boolean;
  clef: ClefType;
  keySignature?: string;
  timeSignature?: string;
  /** Truly required but absent attributes. */
  missing: SystemStartAttributeKind[];
  /** Intentionally omitted by engraving policy (not an error). */
  suppressed: SystemStartAttributeKind[];
  /** Whether a key signature should be drawn on this staff. */
  keySignatureApplied: boolean;
};

/**
 * Engraving policy shared by Page and Continuous views:
 * - pitched staves (Violin / Piano / Flute / …): show key signature
 * - timpani + unpitched / percussion-clef staves: omit key signature
 * - all visible staves still restate clef + time signature at system start
 */
export function shouldSuppressSystemStartKeySignature(input: {
  clef?: ClefType;
  role?: "main" | "upper" | "lower" | "percussion";
  family?: string;
  instrumentId?: string;
}): boolean {
  if (input.clef === "percussion") return true;
  if (input.role === "percussion") return true;
  if (input.family === "percussion") return true;
  const id = (input.instrumentId ?? "").toLowerCase();
  if (
    id.includes("timpani") ||
    id.includes("cymbal") ||
    id.includes("snare") ||
    id.includes("bass_drum") ||
    id.includes("triangle") ||
    id === "percussion"
  ) {
    return true;
  }
  return false;
}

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
 * Key may be policy-suppressed for timpani / unpitched percussion without counting
 * as SYSTEM_START_SIGNATURE_MISSING.
 */
export function resolveSystemStartAttributes(
  effective: EffectiveScoreEvents,
  options: SystemStartAttributeOptions
): ResolvedSystemStartAttributes {
  const restate = isSystemInitialColumn(options);
  const clef = effective.clef ?? options.defaultClef;
  const suppressKey = shouldSuppressSystemStartKeySignature({
    clef: options.staffClef ?? options.defaultClef,
    role: options.staffRole,
    family: options.staffFamily,
    instrumentId: options.instrumentId,
  });
  const rawKey = effective.keySignature ?? options.fallbackKeySignature;
  const keySignature = suppressKey ? undefined : rawKey;
  const timeSignature = effective.timeSignature ?? options.fallbackTimeSignature;
  const missing: SystemStartAttributeKind[] = [];
  const suppressed: SystemStartAttributeKind[] = [];

  if (!restate) {
    return {
      restate,
      clef,
      keySignature,
      timeSignature,
      missing,
      suppressed,
      keySignatureApplied: false,
    };
  }

  if (!clef) missing.push("clef");
  if (suppressKey) {
    suppressed.push("keySignature");
  } else if (!keySignature) {
    missing.push("keySignature");
  }
  if (!timeSignature) missing.push("timeSignature");

  return {
    restate,
    clef,
    keySignature,
    timeSignature,
    missing,
    suppressed,
    keySignatureApplied: Boolean(keySignature) && !suppressKey,
  };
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
 * At every system-initial column, restates clef + time on every staff,
 * and key only when the shared pitched-staff policy allows it.
 */
export function applyEffectiveScoreEventsToStave(
  stave: Stave,
  effective: EffectiveScoreEvents,
  options: SystemStartAttributeOptions
): ResolvedSystemStartAttributes {
  const resolved = resolveSystemStartAttributes(effective, options);
  if (resolved.restate) {
    stave.addClef(vexflowClef(resolved.clef));
    if (resolved.keySignatureApplied && resolved.keySignature) {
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
