/**
 * Phase 2F.6A — Canonical performance-notation model.
 * Semantic only — never store VexFlow objects, SVG coordinates, DOM refs,
 * viewport positions, or generated rendering fragments.
 *
 * Lives on OrchestralScoreDocument.performanceMarks.
 * Not projected into Full Score system content hash in 2F.6A.
 */

import type {
  InstrumentId,
  NoteId,
  StaffId,
  VoiceId,
} from "@/types/orchestralScore";
import type { StaffPositionAnchor } from "@/types/expressiveMarks";
import { normalizeArticulationTarget } from "@/types/expressiveMarks";
import type { ArticulationTarget } from "@/types/expressiveMarks";

export type PedalSpanId = string & { readonly __brand: "PedalSpanId" };
export type OttavaSpanId = string & { readonly __brand: "OttavaSpanId" };
export type TremoloId = string & { readonly __brand: "TremoloId" };
export type ArpeggioId = string & { readonly __brand: "ArpeggioId" };
export type GlissandoId = string & { readonly __brand: "GlissandoId" };

export type PedalKind = "sustain" | "sostenuto" | "unaCorda";
export type PedalStyle = "line" | "text" | "mixed";

export type PedalSpan = {
  readonly mark: "pedal";
  id: PedalSpanId;
  instrumentId: InstrumentId;
  staffId: StaffId;
  start: StaffPositionAnchor;
  end: StaffPositionAnchor;
  kind: PedalKind;
  style: PedalStyle;
  startText?: string;
  endText?: string;
  /** Ordered pedal-change anchors strictly inside [start, end]. */
  changeAnchors?: StaffPositionAnchor[];
  origin: "explicit";
};

export type OttavaKind = "8va" | "8vb" | "15ma" | "15mb";
export type OttavaPlacement = "auto" | "above" | "below";

export type OttavaSpan = {
  readonly mark: "ottava";
  id: OttavaSpanId;
  instrumentId: InstrumentId;
  staffId: StaffId;
  start: StaffPositionAnchor;
  end: StaffPositionAnchor;
  kind: OttavaKind;
  placement: OttavaPlacement;
  text?: string;
  origin: "explicit";
};

/** Note or chord target — same shape as articulation chord identity. */
export type PitchedEventTarget = ArticulationTarget;

export type TremoloStrokes = 1 | 2 | 3 | 4;

export type SingleEventTremolo = {
  readonly mark: "singleTremolo";
  id: TremoloId;
  instrumentId: InstrumentId;
  voiceId: VoiceId;
  target: PitchedEventTarget;
  strokes: TremoloStrokes;
  origin: "explicit";
};

export type BetweenEventTremolo = {
  readonly mark: "betweenTremolo";
  id: TremoloId;
  instrumentId: InstrumentId;
  voiceId: VoiceId;
  firstTarget: PitchedEventTarget;
  secondTarget: PitchedEventTarget;
  strokes: TremoloStrokes;
  origin: "explicit";
};

export type TremoloMark = SingleEventTremolo | BetweenEventTremolo;

export type ArpeggioDirection = "none" | "up" | "down";
export type ArpeggioStyle = "normal" | "straight";

export type ArpeggioMark = {
  readonly mark: "arpeggio";
  id: ArpeggioId;
  instrumentId: InstrumentId;
  /** Sorted deterministically — never mutates note pitch/order. */
  targetNoteIds: NoteId[];
  direction: ArpeggioDirection;
  style: ArpeggioStyle;
  /** True only when all targets belong to one instrument across paired staves. */
  spansStaves: boolean;
  origin: "explicit";
};

export type GlissandoKind = "glissando" | "portamento";
export type GlissandoLineStyle = "straight" | "wavy";
export type GlissandoText = "none" | "gliss." | "port.";

export type GlissandoRelation = {
  readonly mark: "glissando";
  id: GlissandoId;
  instrumentId: InstrumentId;
  voiceId?: VoiceId;
  fromNoteId: NoteId;
  toNoteId: NoteId;
  kind: GlissandoKind;
  lineStyle: GlissandoLineStyle;
  text: GlissandoText;
  origin: "explicit";
};

export type PerformanceMarkState = {
  pedals: Record<string, PedalSpan>;
  ottavas: Record<string, OttavaSpan>;
  tremolos: Record<string, TremoloMark>;
  arpeggios: Record<string, ArpeggioMark>;
  glissandos: Record<string, GlissandoRelation>;
};

export type PerformanceMarkDiagnosticCode =
  | "PEDAL_RANGE_INVALID"
  | "PEDAL_CHANGE_OUTSIDE_RANGE"
  | "PEDAL_STAFF_MISMATCH"
  | "PEDAL_UNSUPPORTED_INSTRUMENT"
  | "PEDAL_RANGE_EMPTY"
  | "PEDAL_RANGE_REVERSED"
  | "PEDAL_OVERLAP_CONFLICT"
  | "PEDAL_CHANGE_DUPLICATE"
  | "PEDAL_FRAGMENT_UNAVAILABLE"
  | "PEDAL_RENDER_STYLE_UNSUPPORTED"
  | "OTTAVA_RANGE_INVALID"
  | "OTTAVA_STAFF_MISMATCH"
  | "OTTAVA_RANGE_EMPTY"
  | "OTTAVA_RANGE_REVERSED"
  | "OTTAVA_OVERLAP_CONFLICT"
  | "OTTAVA_KIND_UNSUPPORTED"
  | "OTTAVA_FRAGMENT_UNAVAILABLE"
  | "OTTAVA_RENDER_LABEL_UNAVAILABLE"
  | "TREMOLO_TARGET_MISSING"
  | "TREMOLO_STROKES_INVALID"
  | "TREMOLO_VOICE_MISMATCH"
  | "TREMOLO_SELECTION_INVALID"
  | "TREMOLO_DURATION_INCOMPATIBLE"
  | "TREMOLO_MEASURE_CONFLICT"
  | "TREMOLO_RENDER_UNSUPPORTED"
  | "TREMOLO_DUPLICATE"
  | "ARPEGGIO_TARGET_INVALID"
  | "ARPEGGIO_TOO_FEW_NOTES"
  | "ARPEGGIO_TARGET_DUPLICATE"
  | "ARPEGGIO_ONSET_MISMATCH"
  | "ARPEGGIO_INSTRUMENT_MISMATCH"
  | "ARPEGGIO_PAIRED_STAFF_REQUIRED"
  | "ARPEGGIO_VOICE_AMBIGUOUS"
  | "ARPEGGIO_RENDER_TARGET_UNAVAILABLE"
  | "GLISSANDO_ENDPOINT_MISSING"
  | "GLISSANDO_ORDER_INVALID"
  | "GLISSANDO_INSTRUMENT_MISMATCH"
  | "GLISSANDO_REQUIRES_TWO_NOTES"
  | "GLISSANDO_VOICE_MISMATCH"
  | "GLISSANDO_PITCH_CONFLICT"
  | "GLISSANDO_FRAGMENT_UNAVAILABLE"
  | "GLISSANDO_RENDER_ENDPOINT_UNAVAILABLE"
  | "PERFORMANCE_MARK_ID_DUPLICATE";

export type PerformanceMarkDiagnostic = {
  code: PerformanceMarkDiagnosticCode;
  markId?: string;
  noteId?: string;
  message: string;
};

export const SUPPORTED_PEDAL_KINDS: readonly PedalKind[] = [
  "sustain",
  "sostenuto",
  "unaCorda",
] as const;

export const SUPPORTED_PEDAL_STYLES: readonly PedalStyle[] = [
  "line",
  "text",
  "mixed",
] as const;

export function isSupportedPedalKind(kind: string): kind is PedalKind {
  return (SUPPORTED_PEDAL_KINDS as readonly string[]).includes(kind);
}

export function isSupportedPedalStyle(style: string): style is PedalStyle {
  return (SUPPORTED_PEDAL_STYLES as readonly string[]).includes(style);
}

export const SUPPORTED_OTTAVA_KINDS: readonly OttavaKind[] = [
  "8va",
  "8vb",
  "15ma",
  "15mb",
] as const;

export const SUPPORTED_OTTAVA_PLACEMENTS: readonly OttavaPlacement[] = [
  "auto",
  "above",
  "below",
] as const;

export function isSupportedOttavaKind(kind: string): kind is OttavaKind {
  return (SUPPORTED_OTTAVA_KINDS as readonly string[]).includes(kind);
}

export function isSupportedOttavaPlacement(
  placement: string
): placement is OttavaPlacement {
  return (SUPPORTED_OTTAVA_PLACEMENTS as readonly string[]).includes(placement);
}

export const SUPPORTED_TREMOLO_STROKES: readonly TremoloStrokes[] = [
  1, 2, 3, 4,
] as const;

export function asPedalSpanId(id: string): PedalSpanId {
  return id as PedalSpanId;
}

export function asOttavaSpanId(id: string): OttavaSpanId {
  return id as OttavaSpanId;
}

export function asTremoloId(id: string): TremoloId {
  return id as TremoloId;
}

export function asArpeggioId(id: string): ArpeggioId {
  return id as ArpeggioId;
}

export function asGlissandoId(id: string): GlissandoId {
  return id as GlissandoId;
}

export function emptyPerformanceMarkState(): PerformanceMarkState {
  return {
    pedals: {},
    ottavas: {},
    tremolos: {},
    arpeggios: {},
    glissandos: {},
  };
}

function cloneAnchor(anchor: StaffPositionAnchor): StaffPositionAnchor {
  return {
    instrumentId: anchor.instrumentId,
    staffId: anchor.staffId,
    measureId: anchor.measureId,
    position: {
      numerator: anchor.position.numerator,
      denominator: anchor.position.denominator,
    },
  };
}

function clonePitchedTarget(target: PitchedEventTarget): PitchedEventTarget {
  return normalizeArticulationTarget(target);
}

export function normalizeArpeggioNoteIds(
  noteIds: readonly (NoteId | string)[]
): NoteId[] {
  return [...noteIds]
    .map(String)
    .sort()
    .map((id) => id as NoteId);
}

export function pitchedEventTargetNoteIds(
  target: PitchedEventTarget
): string[] {
  if (target.type === "note") return [String(target.noteId)];
  return target.noteIds.map(String);
}

export function isSupportedTremoloStrokes(
  strokes: number
): strokes is TremoloStrokes {
  return strokes === 1 || strokes === 2 || strokes === 3 || strokes === 4;
}

export const SUPPORTED_ARPEGGIO_DIRECTIONS: readonly ArpeggioDirection[] = [
  "none",
  "up",
  "down",
] as const;

export const SUPPORTED_ARPEGGIO_STYLES: readonly ArpeggioStyle[] = [
  "normal",
  "straight",
] as const;

export function isSupportedArpeggioDirection(
  direction: string
): direction is ArpeggioDirection {
  return (SUPPORTED_ARPEGGIO_DIRECTIONS as readonly string[]).includes(
    direction
  );
}

export function isSupportedArpeggioStyle(style: string): style is ArpeggioStyle {
  return (SUPPORTED_ARPEGGIO_STYLES as readonly string[]).includes(style);
}

export const SUPPORTED_GLISSANDO_KINDS: readonly GlissandoKind[] = [
  "glissando",
  "portamento",
] as const;

export const SUPPORTED_GLISSANDO_LINE_STYLES: readonly GlissandoLineStyle[] = [
  "straight",
  "wavy",
] as const;

export const SUPPORTED_GLISSANDO_TEXTS: readonly GlissandoText[] = [
  "none",
  "gliss.",
  "port.",
] as const;

export function isSupportedGlissandoKind(kind: string): kind is GlissandoKind {
  return (SUPPORTED_GLISSANDO_KINDS as readonly string[]).includes(kind);
}

export function isSupportedGlissandoLineStyle(
  lineStyle: string
): lineStyle is GlissandoLineStyle {
  return (SUPPORTED_GLISSANDO_LINE_STYLES as readonly string[]).includes(
    lineStyle
  );
}

export function isSupportedGlissandoText(text: string): text is GlissandoText {
  return (SUPPORTED_GLISSANDO_TEXTS as readonly string[]).includes(text);
}

/**
 * Deep clone that preserves unknown compatible fields via object spread.
 * Does not mutate the input.
 */
export function clonePerformanceMarkState(
  state: PerformanceMarkState
): PerformanceMarkState {
  const pedals: Record<string, PedalSpan> = {};
  for (const [id, mark] of Object.entries(state.pedals)) {
    pedals[id] = {
      ...mark,
      start: cloneAnchor(mark.start),
      end: cloneAnchor(mark.end),
      changeAnchors: mark.changeAnchors?.map(cloneAnchor),
    };
  }

  const ottavas: Record<string, OttavaSpan> = {};
  for (const [id, mark] of Object.entries(state.ottavas)) {
    ottavas[id] = {
      ...mark,
      start: cloneAnchor(mark.start),
      end: cloneAnchor(mark.end),
    };
  }

  const tremolos: Record<string, TremoloMark> = {};
  for (const [id, mark] of Object.entries(state.tremolos)) {
    if (mark.mark === "singleTremolo") {
      tremolos[id] = {
        ...mark,
        target: clonePitchedTarget(mark.target),
      };
    } else {
      tremolos[id] = {
        ...mark,
        firstTarget: clonePitchedTarget(mark.firstTarget),
        secondTarget: clonePitchedTarget(mark.secondTarget),
      };
    }
  }

  const arpeggios: Record<string, ArpeggioMark> = {};
  for (const [id, mark] of Object.entries(state.arpeggios)) {
    arpeggios[id] = {
      ...mark,
      targetNoteIds: [...mark.targetNoteIds],
    };
  }

  const glissandos: Record<string, GlissandoRelation> = {};
  for (const [id, mark] of Object.entries(state.glissandos)) {
    glissandos[id] = { ...mark };
  }

  return { pedals, ottavas, tremolos, arpeggios, glissandos };
}
