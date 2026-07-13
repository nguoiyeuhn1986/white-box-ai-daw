/**
 * Phase 2F.5A — Pure structural validation for canonical expressive marks.
 * Does not invent articulations/dynamics/hairpins/text from proximity.
 */

import type { Note } from "@/types/music";
import type {
  InstrumentId,
  MeasureId,
  VoiceId,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import {
  compareRational,
  normalizeRational,
} from "@/lib/orchestralScore/position/rational";
import {
  EXPRESSION_TEXT_MAX_LENGTH,
  articulationTargetNoteIds,
  isSupportedExpressionTextStyle,
  normalizeArticulationTarget,
  type ArticulationAttachment,
  type DynamicMark,
  type ExpressionTextMark,
  type ExpressiveMarkDiagnostic,
  type ExpressiveMarkState,
  type HairpinSpan,
  type StaffPositionAnchor,
} from "@/types/expressiveMarks";

export type ExpressiveMarkContext = {
  notesById: ReadonlyMap<string, Note>;
  voiceIdByNoteId?: ReadonlyMap<string, VoiceId | string>;
  instrumentIdByNoteId?: ReadonlyMap<string, InstrumentId | string>;
  /** Optional measure order for cross-measure hairpin range checks. */
  measureOrderById?: ReadonlyMap<string, number>;
};

function resolveVoice(
  noteId: string,
  ctx?: ExpressiveMarkContext
): string | undefined {
  return ctx?.voiceIdByNoteId?.get(noteId)?.toString();
}

function resolveInstrument(
  noteId: string,
  ctx?: ExpressiveMarkContext
): string | undefined {
  const mapped = ctx?.instrumentIdByNoteId?.get(noteId);
  if (mapped != null) return String(mapped);
  return ctx?.notesById.get(noteId)?.instrument;
}

function isValidRational(position: Rational): boolean {
  return (
    Number.isFinite(position.numerator) &&
    Number.isFinite(position.denominator) &&
    position.denominator !== 0
  );
}

function parseMeasureOrder(
  measureId: MeasureId | string,
  ctx?: ExpressiveMarkContext
): number | null {
  const key = String(measureId);
  const fromMap = ctx?.measureOrderById?.get(key);
  if (fromMap != null && Number.isFinite(fromMap)) return fromMap;
  const match = /^m(\d+)$/i.exec(key);
  if (match) return Number(match[1]);
  return null;
}

function compareAnchors(
  a: StaffPositionAnchor,
  b: StaffPositionAnchor,
  ctx?: ExpressiveMarkContext
): -1 | 0 | 1 | null {
  const orderA = parseMeasureOrder(a.measureId, ctx);
  const orderB = parseMeasureOrder(b.measureId, ctx);
  if (orderA == null || orderB == null) return null;
  if (orderA < orderB) return -1;
  if (orderA > orderB) return 1;
  return compareRational(a.position, b.position);
}

function anchorFingerprint(anchor: StaffPositionAnchor): string {
  const pos = normalizeRational(anchor.position);
  return [
    String(anchor.instrumentId),
    String(anchor.staffId),
    String(anchor.measureId),
    `${pos.numerator}/${pos.denominator}`,
  ].join("|");
}

function validateAnchorShape(
  anchor: StaffPositionAnchor,
  markId: string,
  invalidCode: ExpressiveMarkDiagnostic["code"]
): ExpressiveMarkDiagnostic[] {
  const diagnostics: ExpressiveMarkDiagnostic[] = [];
  if (
    !anchor.instrumentId ||
    !anchor.staffId ||
    !anchor.measureId ||
    !isValidRational(anchor.position)
  ) {
    diagnostics.push({
      code: invalidCode,
      markId,
      message: "Staff position anchor is incomplete or has an invalid rational.",
    });
  } else if (normalizeRational(anchor.position).numerator < 0) {
    diagnostics.push({
      code: invalidCode,
      markId,
      message: "Staff position offset cannot be negative.",
    });
  }
  return diagnostics;
}

export function validateArticulationAttachment(
  mark: ArticulationAttachment,
  ctx?: ExpressiveMarkContext
): ExpressiveMarkDiagnostic[] {
  const diagnostics: ExpressiveMarkDiagnostic[] = [];
  const markId = String(mark.id);
  const target = normalizeArticulationTarget(mark.target);
  const noteIds = articulationTargetNoteIds(target);

  if (noteIds.length === 0) {
    diagnostics.push({
      code: "ARTICULATION_TARGET_MISSING",
      markId,
      message: "Articulation target has no note IDs.",
    });
    return diagnostics;
  }

  if (new Set(noteIds).size !== noteIds.length) {
    diagnostics.push({
      code: "ARTICULATION_DUPLICATE",
      markId,
      message: "Chord articulation target contains duplicate note IDs.",
    });
  }

  if (!ctx) return diagnostics;

  for (const noteId of noteIds) {
    const note = ctx.notesById.get(noteId);
    if (!note) {
      diagnostics.push({
        code: "ARTICULATION_TARGET_MISSING",
        markId,
        noteId,
        message: `Articulation target note ${noteId} is missing.`,
      });
      continue;
    }
    const instrument = resolveInstrument(noteId, ctx);
    if (instrument != null && instrument !== String(mark.instrumentId)) {
      diagnostics.push({
        code: "ARTICULATION_INSTRUMENT_MISMATCH",
        markId,
        noteId,
        message: `Articulation instrument ${String(mark.instrumentId)} does not match note instrument ${instrument}.`,
      });
    }
    const voice = resolveVoice(noteId, ctx);
    if (voice != null && voice !== String(mark.voiceId)) {
      diagnostics.push({
        code: "ARTICULATION_VOICE_MISMATCH",
        markId,
        noteId,
        message: `Articulation voice ${String(mark.voiceId)} does not match note voice ${voice}.`,
      });
    }
  }

  return diagnostics;
}

export function validateDynamicMark(
  mark: DynamicMark
): ExpressiveMarkDiagnostic[] {
  return validateAnchorShape(
    mark.anchor,
    String(mark.id),
    "DYNAMIC_ANCHOR_INVALID"
  );
}

export function validateHairpinSpan(
  mark: HairpinSpan,
  ctx?: ExpressiveMarkContext
): ExpressiveMarkDiagnostic[] {
  const markId = String(mark.id);
  const diagnostics: ExpressiveMarkDiagnostic[] = [
    ...validateAnchorShape(mark.start, markId, "HAIRPIN_RANGE_INVALID"),
    ...validateAnchorShape(mark.end, markId, "HAIRPIN_RANGE_INVALID"),
  ];

  if (
    String(mark.start.instrumentId) !== String(mark.end.instrumentId) ||
    String(mark.start.instrumentId) !== String(mark.instrumentId) ||
    String(mark.end.instrumentId) !== String(mark.instrumentId)
  ) {
    diagnostics.push({
      code: "HAIRPIN_INSTRUMENT_MISMATCH",
      markId,
      message: "Hairpin start and end must share the same instrument.",
    });
  }

  if (
    String(mark.start.staffId) !== String(mark.staffId) ||
    String(mark.end.staffId) !== String(mark.staffId) ||
    String(mark.start.staffId) !== String(mark.end.staffId)
  ) {
    diagnostics.push({
      code: "HAIRPIN_STAFF_MISMATCH",
      markId,
      message: "Hairpin start and end must share the same staff.",
    });
  }

  const order = compareAnchors(mark.start, mark.end, ctx);
  if (order == null) {
    diagnostics.push({
      code: "HAIRPIN_RANGE_INVALID",
      markId,
      message:
        "Hairpin range cannot be ordered without a resolvable measure order.",
    });
  } else if (order === 0) {
    diagnostics.push({
      code: "HAIRPIN_RANGE_EMPTY",
      markId,
      message: "Hairpin duration must be non-zero.",
    });
  } else if (order > 0) {
    diagnostics.push({
      code: "HAIRPIN_RANGE_REVERSED",
      markId,
      message: "Hairpin start must be strictly before end.",
    });
  }

  return diagnostics;
}

function hairpinAbsoluteBeat(
  anchor: StaffPositionAnchor,
  ctx?: ExpressiveMarkContext,
  measureBeats = 4
): number | null {
  const order = parseMeasureOrder(anchor.measureId, ctx);
  if (order == null) return null;
  const pos = normalizeRational(anchor.position);
  const beatInMeasure = (pos.numerator / pos.denominator) * 4;
  return order * measureBeats + beatInMeasure;
}

/** Open-interval overlap on the same staff/instrument; adjacent endpoints allowed. */
export function hairpinSpansOverlap(
  a: HairpinSpan,
  b: HairpinSpan,
  ctx?: ExpressiveMarkContext
): boolean {
  if (String(a.id) === String(b.id)) return false;
  if (String(a.staffId) !== String(b.staffId)) return false;
  if (String(a.instrumentId) !== String(b.instrumentId)) return false;
  const a0 = hairpinAbsoluteBeat(a.start, ctx);
  const a1 = hairpinAbsoluteBeat(a.end, ctx);
  const b0 = hairpinAbsoluteBeat(b.start, ctx);
  const b1 = hairpinAbsoluteBeat(b.end, ctx);
  if (a0 == null || a1 == null || b0 == null || b1 == null) return false;
  return a0 < b1 && b0 < a1;
}

export function validateExpressionTextMark(
  mark: ExpressionTextMark
): ExpressiveMarkDiagnostic[] {
  const markId = String(mark.id);
  const diagnostics = validateAnchorShape(
    mark.anchor,
    markId,
    "EXPRESSION_TEXT_ANCHOR_INVALID"
  );
  if (!mark.text.trim()) {
    diagnostics.push({
      code: "EXPRESSION_TEXT_EMPTY",
      markId,
      message: "Expression text must be non-empty.",
    });
  } else {
    if (
      /[<>]/.test(mark.text) ||
      /&\s*#?\s*[a-zA-Z0-9]+;/i.test(mark.text) ||
      /<\/?[a-z][\s\S]*>/i.test(mark.text)
    ) {
      diagnostics.push({
        code: "EXPRESSION_TEXT_MARKUP_REJECTED",
        markId,
        message: "HTML or markup is not allowed in expression text.",
      });
    }
    if (mark.text.trim().length > EXPRESSION_TEXT_MAX_LENGTH) {
      diagnostics.push({
        code: "EXPRESSION_TEXT_TOO_LONG",
        markId,
        message: `Expression text exceeds ${EXPRESSION_TEXT_MAX_LENGTH} characters.`,
      });
    }
  }

  if (!isSupportedExpressionTextStyle(mark.textStyle)) {
    diagnostics.push({
      code: "EXPRESSION_TEXT_STYLE_UNSUPPORTED",
      markId,
      message: `Unsupported text style: ${String(mark.textStyle)}`,
    });
  }

  return diagnostics;
}

function articulationIdentityKey(mark: ArticulationAttachment): string {
  const target = normalizeArticulationTarget(mark.target);
  const notes =
    target.type === "note"
      ? [String(target.noteId)]
      : target.noteIds.map(String).sort();
  return [
    String(mark.instrumentId),
    String(mark.voiceId),
    mark.kind,
    target.type,
    ...notes,
  ].join("|");
}

function dynamicIdentityKey(mark: DynamicMark): string {
  // One standard dynamic per staff + exact time position (kind-independent).
  return anchorFingerprint(mark.anchor);
}

export function validateExpressiveMarkState(
  state: ExpressiveMarkState,
  ctx?: ExpressiveMarkContext
): ExpressiveMarkDiagnostic[] {
  const diagnostics: ExpressiveMarkDiagnostic[] = [];
  const seenIds = new Set<string>();

  const claimId = (id: string) => {
    if (seenIds.has(id)) {
      diagnostics.push({
        code: "EXPRESSIVE_MARK_ID_DUPLICATE",
        markId: id,
        message: `Duplicate expressive mark id ${id}.`,
      });
      return;
    }
    seenIds.add(id);
  };

  const articulationKeys = new Map<string, string>();
  for (const [id, mark] of Object.entries(state.articulations)) {
    claimId(id);
    if (String(mark.id) !== id) {
      claimId(String(mark.id));
    }
    diagnostics.push(...validateArticulationAttachment(mark, ctx));
    const key = articulationIdentityKey(mark);
    const prior = articulationKeys.get(key);
    if (prior != null && prior !== id) {
      diagnostics.push({
        code: "ARTICULATION_DUPLICATE",
        markId: id,
        message: `Duplicate articulation ${mark.kind} on the same target (also ${prior}).`,
      });
    } else {
      articulationKeys.set(key, id);
    }
  }

  const dynamicKeys = new Map<string, string>();
  for (const [id, mark] of Object.entries(state.dynamics)) {
    claimId(id);
    diagnostics.push(...validateDynamicMark(mark));
    const key = dynamicIdentityKey(mark);
    const prior = dynamicKeys.get(key);
    if (prior != null && prior !== id) {
      diagnostics.push({
        code: "DYNAMIC_DUPLICATE_POSITION",
        markId: id,
        message: `Duplicate dynamic ${mark.kind} at the same staff position (also ${prior}).`,
      });
    } else {
      dynamicKeys.set(key, id);
    }
  }

  const hairpinList = Object.entries(state.hairpins);
  for (const [id, mark] of hairpinList) {
    claimId(id);
    diagnostics.push(...validateHairpinSpan(mark, ctx));
  }
  for (let i = 0; i < hairpinList.length; i++) {
    for (let j = i + 1; j < hairpinList.length; j++) {
      const [, a] = hairpinList[i]!;
      const [, b] = hairpinList[j]!;
      if (hairpinSpansOverlap(a, b, ctx)) {
        diagnostics.push({
          code: "HAIRPIN_OVERLAP_CONFLICT",
          markId: String(a.id),
          message: `Hairpin ${String(a.id)} overlaps ${String(b.id)} on the same staff.`,
        });
      }
    }
  }

  for (const [id, mark] of Object.entries(state.expressionTexts)) {
    claimId(id);
    diagnostics.push(...validateExpressionTextMark(mark));
  }

  return diagnostics;
}

export function findDuplicateExpressiveMarkIds(
  state: ExpressiveMarkState
): string[] {
  const counts = new Map<string, number>();
  const bump = (id: string) => counts.set(id, (counts.get(id) ?? 0) + 1);
  for (const id of Object.keys(state.articulations)) bump(id);
  for (const id of Object.keys(state.dynamics)) bump(id);
  for (const id of Object.keys(state.hairpins)) bump(id);
  for (const id of Object.keys(state.expressionTexts)) bump(id);
  return [...counts.entries()]
    .filter(([, count]) => count > 1)
    .map(([id]) => id)
    .sort();
}
