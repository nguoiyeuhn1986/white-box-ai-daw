import type {ClefType, MeasureId, StaffId, Transposition, InstrumentStaffRole} from "@/types/orchestralScore";
import type { ScoreEvent } from "@/types/scoreEventsScoped";
import type { RenderScoreEvent } from "@/lib/engraving/orchestralRenderModel";
import type { Stave } from "vexflow";
import {
  classifySystemStartKeyDiagnostic,
  resolveDisplayedKeySignature,
  resolveStaffKeySignaturePolicy,
  shouldSuppressSystemStartKeySignature,
  type PitchDisplayMode,
} from "@/lib/engraving/systemStartKeySignaturePolicy";
import { resolveMeasureStartModifiers } from "@/lib/engraving/measureStartModifiers";
import { logMeterDiagnostic } from "@/lib/engraving/meterDiagnostics";
import { normalizePitchMode } from "@/lib/orchestralScore/transposition/pitchMode";

export {
  ORCHESTRAL_KEY_SIGNATURE_HOUSE_STYLE,
  classifySystemStartKeyDiagnostic,
  isPitchedMalletInstrument,
  isTimpaniInstrument,
  isUnpitchedPercussionInstrument,
  resolveDisplayedKeySignature,
  resolveStaffKeySignaturePolicy,
  shouldSuppressSystemStartKeySignature,
  transposeKeySignatureForInstrument,
  type KeySignaturePolicy,
  type PitchDisplayMode,
} from "@/lib/engraving/systemStartKeySignaturePolicy";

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
  /** Concert / global key for the score. */
  fallbackKeySignature?: string;
  /** Used when no time event is resolved for this measure. */
  fallbackTimeSignature?: string;
  /**
   * Current pitch display mode. Written mode derives instrument keys / pitches.
   */
  pitchDisplayMode?: PitchDisplayMode | "transposed";
  /** Instrument transposition metadata for written-pitch key resolve. */
  transposition?: Transposition | null;
  /**
   * Staff identity used by the shared Page/Continuous key-signature policy.
   * When omitted, key signatures follow the pitched-staff default (inherit).
   */
  staffClef?: ClefType;
  staffRole?: InstrumentStaffRole;
  staffFamily?: string;
  instrumentId?: string;
  /**
   * Explicit score-event change flags for this measure column.
   * Required so later columns do not restate inherited clef/key/time.
   */
  clefChanged?: boolean;
  keyChanged?: boolean;
  timeChanged?: boolean;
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
  /** Staff policy (inherit | none | written). */
  keySignaturePolicy: ReturnType<typeof resolveStaffKeySignaturePolicy>;
  /** Active pitch display mode used for the resolve. */
  pitchDisplayMode: PitchDisplayMode;
  /** Diagnostic classification for key signature only. */
  keyDiagnostic: ReturnType<typeof classifySystemStartKeyDiagnostic>;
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
 * Key may be policy-suppressed for timpani / unpitched percussion without counting
 * as SYSTEM_START_SIGNATURE_MISSING.
 *
 * Concert View always draws the concert key for pitched staves (including Clarinet/Horn).
 * policy "written" only affects future Transposed View resolution.
 */
export function resolveSystemStartAttributes(
  effective: EffectiveScoreEvents,
  options: SystemStartAttributeOptions
): ResolvedSystemStartAttributes {
  const restate = isSystemInitialColumn(options);
  const clef = effective.clef ?? options.defaultClef;
  const pitchDisplayMode: PitchDisplayMode = normalizePitchMode(
    options.pitchDisplayMode ?? "concert"
  );
  const staffIdentity = {
    clef: options.staffClef ?? options.defaultClef,
    role: options.staffRole,
    family: options.staffFamily,
    instrumentId: options.instrumentId,
  };
  const keySignaturePolicy = resolveStaffKeySignaturePolicy(staffIdentity);
  const suppressKey = keySignaturePolicy === "none";
  const concertOrFallback = effective.keySignature ?? options.fallbackKeySignature;
  const displayedKey = resolveDisplayedKeySignature({
    concertKey: concertOrFallback,
    pitchDisplayMode,
    policy: keySignaturePolicy,
    transposition: options.transposition,
  });
  const keySignature = suppressKey ? undefined : displayedKey;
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
      keySignaturePolicy,
      pitchDisplayMode,
      keyDiagnostic: "not_restating",
    };
  }

  if (!clef) missing.push("clef");
  if (suppressKey) {
    suppressed.push("keySignature");
  } else if (!keySignature) {
    missing.push("keySignature");
  }
  if (!timeSignature) missing.push("timeSignature");

  const keySignatureApplied = Boolean(keySignature) && !suppressKey;
  return {
    restate,
    clef,
    keySignature,
    timeSignature,
    missing,
    suppressed,
    keySignatureApplied,
    keySignaturePolicy,
    pitchDisplayMode,
    keyDiagnostic: classifySystemStartKeyDiagnostic({
      restate,
      suppressed: suppressKey,
      keySignatureApplied,
      hasKeyValue: Boolean(keySignature),
    }),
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
 * System-initial columns restate clef + time (and key when policy allows).
 * Later columns only draw modifiers when an explicit change starts there.
 */
export function applyEffectiveScoreEventsToStave(
  stave: Stave,
  effective: EffectiveScoreEvents,
  options: SystemStartAttributeOptions
): ResolvedSystemStartAttributes {
  const resolved = resolveSystemStartAttributes(effective, options);
  const isFirstColumn = isSystemInitialColumn(options);
  const modifiers = resolveMeasureStartModifiers({
    isFirstColumnOfSystem: isFirstColumn,
    clefChanged: options.clefChanged ?? false,
    keyChanged: options.keyChanged ?? false,
    timeChanged: options.timeChanged ?? false,
    keySignaturePolicy: resolved.keySignaturePolicy,
  });

  if (isFirstColumn) {
    if (!modifiers.showClef) {
      logMeterDiagnostic(
        "SYSTEM_START_MODIFIER_MISSING",
        "System-start column omitted clef",
        { columnIndex: 0, modifier: "clef" }
      );
    }
    if (!modifiers.showTimeSignature) {
      logMeterDiagnostic(
        "SYSTEM_START_MODIFIER_MISSING",
        "System-start column omitted time signature",
        { columnIndex: 0, modifier: "timeSignature" }
      );
    }
  } else {
    if (modifiers.showClef && !(options.clefChanged ?? false)) {
      logMeterDiagnostic(
        "MODIFIER_REPEATED_INSIDE_SYSTEM",
        "Clef would repeat inside system without a change event",
        { columnIndex: 1, modifier: "clef" }
      );
    }
    if (modifiers.showKeySignature && !(options.keyChanged ?? false)) {
      logMeterDiagnostic(
        "MODIFIER_REPEATED_INSIDE_SYSTEM",
        "Key signature would repeat inside system without a change event",
        { columnIndex: 1, modifier: "keySignature" }
      );
    }
    if (modifiers.showTimeSignature && !(options.timeChanged ?? false)) {
      logMeterDiagnostic(
        "MODIFIER_REPEATED_INSIDE_SYSTEM",
        "Time signature would repeat inside system without a change event",
        { columnIndex: 1, modifier: "timeSignature" }
      );
    }
  }

  const vfClef = vexflowClef(resolved.clef);
  if (modifiers.showClef) {
    stave.addClef(vfClef);
  } else {
    // Keep stave.clef for note/rest Y metrics without drawing a mid-system clef glyph.
    (stave as unknown as { clef: string }).clef = vfClef;
  }
  if (
    modifiers.showKeySignature &&
    resolved.keySignatureApplied &&
    resolved.keySignature
  ) {
    stave.addKeySignature(resolved.keySignature);
  }
  if (modifiers.showTimeSignature && resolved.timeSignature) {
    stave.addTimeSignature(resolved.timeSignature);
  }

  // Align applied flags with what was actually drawn.
  return {
    ...resolved,
    keySignatureApplied:
      modifiers.showKeySignature && resolved.keySignatureApplied,
    keySignature: modifiers.showKeySignature
      ? resolved.keySignature
      : undefined,
    timeSignature: modifiers.showTimeSignature
      ? resolved.timeSignature
      : undefined,
  };
}

export function measureOrderIndex(
  documentMeasures: { id: MeasureId; order: number }[],
  measureIndex: number
): number {
  const sorted = [...documentMeasures].sort((a, b) => a.order - b.order);
  return sorted[measureIndex]?.order ?? measureIndex;
}
