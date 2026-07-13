/**
 * Phase 2F.5A — Canonical expressive mark model.
 * Semantic only — never store VexFlow objects, SVG coordinates, or DOM refs.
 *
 * Existing Note.dynamic / Note.accent remain legacy note-local fields.
 * Canonical marks live on OrchestralScoreDocument.expressiveMarks.
 */

import type {
  InstrumentId,
  MeasureId,
  NoteId,
  StaffId,
  VoiceId,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";

export type ArticulationId = string & { readonly __brand: "ArticulationId" };
export type DynamicMarkId = string & { readonly __brand: "DynamicMarkId" };
export type HairpinId = string & { readonly __brand: "HairpinId" };
export type ExpressionTextId = string & {
  readonly __brand: "ExpressionTextId";
};

export type MarkPlacement = "auto" | "above" | "below";

export type ArticulationKind =
  | "staccato"
  | "staccatissimo"
  | "tenuto"
  | "accent"
  | "marcato"
  | "fermata";

export type ArticulationTarget =
  | { type: "note"; noteId: NoteId }
  | { type: "chord"; noteIds: NoteId[] };

export type ArticulationAttachment = {
  readonly mark: "articulation";
  id: ArticulationId;
  instrumentId: InstrumentId;
  voiceId: VoiceId;
  target: ArticulationTarget;
  kind: ArticulationKind;
  placement: MarkPlacement;
  origin: "explicit";
};

/**
 * Staff/time anchor — dynamics and text attach to position, not pitch.
 * `position` is a whole-note rational offset from the measure downbeat.
 */
export type StaffPositionAnchor = {
  instrumentId: InstrumentId;
  staffId: StaffId;
  measureId: MeasureId;
  position: Rational;
};

export type DynamicKind =
  | "pppp"
  | "ppp"
  | "pp"
  | "p"
  | "mp"
  | "mf"
  | "f"
  | "ff"
  | "fff"
  | "ffff"
  | "sf"
  | "sfz"
  | "sffz"
  | "fp"
  | "fz"
  | "rfz";

export type DynamicMark = {
  readonly mark: "dynamic";
  id: DynamicMarkId;
  anchor: StaffPositionAnchor;
  kind: DynamicKind;
  placement: MarkPlacement;
  origin: "explicit";
};

export type HairpinKind = "crescendo" | "diminuendo";

export type HairpinSpan = {
  readonly mark: "hairpin";
  id: HairpinId;
  instrumentId: InstrumentId;
  staffId: StaffId;
  start: StaffPositionAnchor;
  end: StaffPositionAnchor;
  kind: HairpinKind;
  placement: MarkPlacement;
  origin: "explicit";
};

export type ExpressionTextCategory = "expression" | "technique";

export type ExpressionTextStyle = "italic" | "roman" | "bold";

export type ExpressionTextMark = {
  readonly mark: "expressionText";
  id: ExpressionTextId;
  anchor: StaffPositionAnchor;
  category: ExpressionTextCategory;
  text: string;
  placement: MarkPlacement;
  textStyle: ExpressionTextStyle;
  origin: "explicit";
};

export type ExpressiveMarkState = {
  articulations: Record<string, ArticulationAttachment>;
  dynamics: Record<string, DynamicMark>;
  hairpins: Record<string, HairpinSpan>;
  expressionTexts: Record<string, ExpressionTextMark>;
};

export type ExpressiveMarkDiagnosticCode =
  | "ARTICULATION_SELECTION_EMPTY"
  | "ARTICULATION_TARGET_MISSING"
  | "ARTICULATION_INSTRUMENT_MISMATCH"
  | "ARTICULATION_VOICE_MISMATCH"
  | "ARTICULATION_DUPLICATE"
  | "ARTICULATION_UNSUPPORTED_KIND"
  | "ARTICULATION_STACK_CONFLICT"
  | "ARTICULATION_RENDER_TARGET_UNAVAILABLE"
  | "DYNAMIC_CARET_INVALID"
  | "DYNAMIC_ANCHOR_INVALID"
  | "DYNAMIC_DUPLICATE_POSITION"
  | "DYNAMIC_KIND_UNSUPPORTED"
  | "DYNAMIC_RENDER_ANCHOR_UNAVAILABLE"
  | "DYNAMIC_PLACEMENT_CONFLICT"
  | "HAIRPIN_RANGE_EMPTY"
  | "HAIRPIN_RANGE_REVERSED"
  | "HAIRPIN_RANGE_INVALID"
  | "HAIRPIN_STAFF_MISMATCH"
  | "HAIRPIN_INSTRUMENT_MISMATCH"
  | "HAIRPIN_OVERLAP_CONFLICT"
  | "HAIRPIN_FRAGMENT_UNAVAILABLE"
  | "HAIRPIN_RENDER_RANGE_INVALID"
  | "EXPRESSION_TEXT_EMPTY"
  | "EXPRESSION_TEXT_ANCHOR_INVALID"
  | "EXPRESSION_TEXT_MARKUP_REJECTED"
  | "EXPRESSION_TEXT_TOO_LONG"
  | "EXPRESSION_TEXT_RENDER_UNAVAILABLE"
  | "EXPRESSION_TEXT_STYLE_UNSUPPORTED"
  | "EXPRESSIVE_MARK_ID_DUPLICATE";

export const SUPPORTED_EXPRESSION_TEXT_CATEGORIES: readonly ExpressionTextCategory[] =
  ["expression", "technique"] as const;

export const SUPPORTED_EXPRESSION_TEXT_STYLES: readonly ExpressionTextStyle[] = [
  "italic",
  "roman",
  "bold",
] as const;

/** Soft limit — longer strings are rejected (safe layout). */
export const EXPRESSION_TEXT_MAX_LENGTH = 80;

export function isSupportedExpressionTextCategory(
  category: string
): category is ExpressionTextCategory {
  return (SUPPORTED_EXPRESSION_TEXT_CATEGORIES as readonly string[]).includes(
    category
  );
}

export function isSupportedExpressionTextStyle(
  style: string
): style is ExpressionTextStyle {
  return (SUPPORTED_EXPRESSION_TEXT_STYLES as readonly string[]).includes(style);
}

/** Category defaults for placement + style when auto / unspecified. */
export function defaultExpressionTextPlacement(
  category: ExpressionTextCategory
): MarkPlacement {
  return category === "technique" ? "above" : "below";
}

export function defaultExpressionTextStyle(
  category: ExpressionTextCategory
): ExpressionTextStyle {
  return category === "technique" ? "roman" : "italic";
}

export const SUPPORTED_HAIRPIN_KINDS: readonly HairpinKind[] = [
  "crescendo",
  "diminuendo",
] as const;

export function isSupportedHairpinKind(kind: string): kind is HairpinKind {
  return (SUPPORTED_HAIRPIN_KINDS as readonly string[]).includes(kind);
}

export const SUPPORTED_DYNAMIC_KINDS: readonly DynamicKind[] = [
  "pppp",
  "ppp",
  "pp",
  "p",
  "mp",
  "mf",
  "f",
  "ff",
  "fff",
  "ffff",
  "sf",
  "sfz",
  "sffz",
  "fp",
  "fz",
  "rfz",
] as const;

export function isSupportedDynamicKind(kind: string): kind is DynamicKind {
  return (SUPPORTED_DYNAMIC_KINDS as readonly string[]).includes(kind);
}

/** Deterministic stack order — closest-to-notehead first. */
export const ARTICULATION_STACK_ORDER: readonly ArticulationKind[] = [
  "staccato",
  "staccatissimo",
  "tenuto",
  "accent",
  "marcato",
  "fermata",
] as const;

export const SUPPORTED_ARTICULATION_KINDS: readonly ArticulationKind[] =
  ARTICULATION_STACK_ORDER;

export function articulationStackIndex(kind: ArticulationKind): number {
  const index = ARTICULATION_STACK_ORDER.indexOf(kind);
  return index >= 0 ? index : ARTICULATION_STACK_ORDER.length;
}

export type ExpressiveMarkDiagnostic = {
  code: ExpressiveMarkDiagnosticCode;
  markId?: string;
  noteId?: string;
  message: string;
};

export function asArticulationId(id: string): ArticulationId {
  return id as ArticulationId;
}

export function asDynamicMarkId(id: string): DynamicMarkId {
  return id as DynamicMarkId;
}

export function asHairpinId(id: string): HairpinId {
  return id as HairpinId;
}

export function asExpressionTextId(id: string): ExpressionTextId {
  return id as ExpressionTextId;
}

export function emptyExpressiveMarkState(): ExpressiveMarkState {
  return {
    articulations: {},
    dynamics: {},
    hairpins: {},
    expressionTexts: {},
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

function cloneArticulationTarget(target: ArticulationTarget): ArticulationTarget {
  if (target.type === "note") {
    return { type: "note", noteId: target.noteId };
  }
  return { type: "chord", noteIds: [...target.noteIds] };
}

export function cloneExpressiveMarkState(
  state: ExpressiveMarkState
): ExpressiveMarkState {
  const articulations: Record<string, ArticulationAttachment> = {};
  for (const [id, mark] of Object.entries(state.articulations)) {
    articulations[id] = {
      ...mark,
      target: cloneArticulationTarget(mark.target),
    };
  }
  const dynamics: Record<string, DynamicMark> = {};
  for (const [id, mark] of Object.entries(state.dynamics)) {
    dynamics[id] = { ...mark, anchor: cloneAnchor(mark.anchor) };
  }
  const hairpins: Record<string, HairpinSpan> = {};
  for (const [id, mark] of Object.entries(state.hairpins)) {
    hairpins[id] = {
      ...mark,
      start: cloneAnchor(mark.start),
      end: cloneAnchor(mark.end),
    };
  }
  const expressionTexts: Record<string, ExpressionTextMark> = {};
  for (const [id, mark] of Object.entries(state.expressionTexts)) {
    expressionTexts[id] = { ...mark, anchor: cloneAnchor(mark.anchor) };
  }
  return { articulations, dynamics, hairpins, expressionTexts };
}

/** Sort chord member IDs deterministically (never mutate input). */
export function normalizeArticulationTarget(
  target: ArticulationTarget
): ArticulationTarget {
  if (target.type === "note") {
    return { type: "note", noteId: target.noteId };
  }
  const noteIds = [...target.noteIds]
    .map(String)
    .sort()
    .map((id) => id as NoteId);
  return { type: "chord", noteIds };
}

/**
 * Drop articulations that reference deleted notes.
 * Position-anchored marks (dynamics / hairpins / text) are left intact —
 * later phases may prune by measure/staff if needed.
 */
export function pruneExpressiveMarksForNotes(
  state: ExpressiveMarkState,
  noteIds: readonly string[]
): ExpressiveMarkState {
  if (noteIds.length === 0) return state;
  const remove = new Set(noteIds.map(String));
  let changed = false;
  const articulations: Record<string, ArticulationAttachment> = {};

  for (const [id, mark] of Object.entries(state.articulations)) {
    if (mark.target.type === "note") {
      if (remove.has(String(mark.target.noteId))) {
        changed = true;
        continue;
      }
      articulations[id] = mark;
      continue;
    }
    const remaining = mark.target.noteIds.filter(
      (noteId) => !remove.has(String(noteId))
    );
    if (remaining.length === 0) {
      changed = true;
      continue;
    }
    if (remaining.length !== mark.target.noteIds.length) {
      changed = true;
      if (remaining.length === 1) {
        articulations[id] = {
          ...mark,
          target: { type: "note", noteId: remaining[0]! },
        };
      } else {
        articulations[id] = {
          ...mark,
          target: normalizeArticulationTarget({
            type: "chord",
            noteIds: remaining,
          }),
        };
      }
      continue;
    }
    articulations[id] = mark;
  }

  if (!changed) return state;
  return {
    ...state,
    articulations,
  };
}

export function articulationTargetNoteIds(
  target: ArticulationTarget
): string[] {
  if (target.type === "note") return [String(target.noteId)];
  return target.noteIds.map(String);
}
