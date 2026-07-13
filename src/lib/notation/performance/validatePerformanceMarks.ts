/**
 * Phase 2F.6A — Pure structural validation for canonical performance marks.
 * Does not invent pedals/ottavas/tremolos/arpeggios/glissandi from proximity.
 * Does not mutate pitch, duration, or input collections.
 */

import type { Note } from "@/types/music";
import type {
  InstrumentId,
  MeasureId,
  VoiceId,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import type { StaffPositionAnchor } from "@/types/expressiveMarks";
import { normalizeArticulationTarget } from "@/types/expressiveMarks";
import {
  compareRational,
  normalizeRational,
} from "@/lib/orchestralScore/position/rational";
import {
  isSupportedTremoloStrokes,
  normalizeArpeggioNoteIds,
  pitchedEventTargetNoteIds,
  type ArpeggioMark,
  type BetweenEventTremolo,
  type GlissandoRelation,
  type OttavaSpan,
  type PedalSpan,
  type PerformanceMarkDiagnostic,
  type PerformanceMarkState,
  type PitchedEventTarget,
  type SingleEventTremolo,
  type TremoloMark,
} from "@/types/performanceMarks";

export type PerformanceMarkContext = {
  notesById: ReadonlyMap<string, Note>;
  voiceIdByNoteId?: ReadonlyMap<string, VoiceId | string>;
  instrumentIdByNoteId?: ReadonlyMap<string, InstrumentId | string>;
  /** Optional staff id per note for cross-staff arpeggio checks. */
  staffIdByNoteId?: ReadonlyMap<string, string>;
  /** Optional measure order for span range checks. */
  measureOrderById?: ReadonlyMap<string, number>;
};

function resolveInstrument(
  noteId: string,
  ctx?: PerformanceMarkContext
): string | undefined {
  const mapped = ctx?.instrumentIdByNoteId?.get(noteId);
  if (mapped != null) return String(mapped);
  return ctx?.notesById.get(noteId)?.instrument;
}

function resolveVoice(
  noteId: string,
  ctx?: PerformanceMarkContext
): string | undefined {
  return ctx?.voiceIdByNoteId?.get(noteId)?.toString();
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
  ctx?: PerformanceMarkContext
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
  ctx?: PerformanceMarkContext
): -1 | 0 | 1 | null {
  const orderA = parseMeasureOrder(a.measureId, ctx);
  const orderB = parseMeasureOrder(b.measureId, ctx);
  if (orderA == null || orderB == null) return null;
  if (orderA < orderB) return -1;
  if (orderA > orderB) return 1;
  return compareRational(a.position, b.position);
}

function validateAnchorShape(
  anchor: StaffPositionAnchor,
  markId: string,
  invalidCode: PerformanceMarkDiagnostic["code"]
): PerformanceMarkDiagnostic[] {
  const diagnostics: PerformanceMarkDiagnostic[] = [];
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

function validateSpanStaff(
  markId: string,
  instrumentId: InstrumentId | string,
  staffId: string,
  start: StaffPositionAnchor,
  end: StaffPositionAnchor,
  staffMismatchCode: PerformanceMarkDiagnostic["code"],
  rangeInvalidCode: PerformanceMarkDiagnostic["code"]
): PerformanceMarkDiagnostic[] {
  const diagnostics: PerformanceMarkDiagnostic[] = [
    ...validateAnchorShape(start, markId, rangeInvalidCode),
    ...validateAnchorShape(end, markId, rangeInvalidCode),
  ];

  if (
    String(start.instrumentId) !== String(instrumentId) ||
    String(end.instrumentId) !== String(instrumentId)
  ) {
    diagnostics.push({
      code: staffMismatchCode,
      markId,
      message: "Span anchors must share the mark instrument.",
    });
  }

  if (
    String(start.staffId) !== String(staffId) ||
    String(end.staffId) !== String(staffId)
  ) {
    diagnostics.push({
      code: staffMismatchCode,
      markId,
      message: "Span anchors must share the mark physical staff.",
    });
  }

  return diagnostics;
}

export function validatePedalSpan(
  mark: PedalSpan,
  ctx?: PerformanceMarkContext
): PerformanceMarkDiagnostic[] {
  const markId = String(mark.id);
  const diagnostics = validateSpanStaff(
    markId,
    mark.instrumentId,
    String(mark.staffId),
    mark.start,
    mark.end,
    "PEDAL_STAFF_MISMATCH",
    "PEDAL_RANGE_INVALID"
  );

  const order = compareAnchors(mark.start, mark.end, ctx);
  if (order != null && order >= 0) {
    diagnostics.push({
      code: "PEDAL_RANGE_INVALID",
      markId,
      message: "Pedal start must precede end.",
    });
  }

  for (const change of mark.changeAnchors ?? []) {
    diagnostics.push(
      ...validateAnchorShape(change, markId, "PEDAL_CHANGE_OUTSIDE_RANGE")
    );
    if (
      String(change.instrumentId) !== String(mark.instrumentId) ||
      String(change.staffId) !== String(mark.staffId)
    ) {
      diagnostics.push({
        code: "PEDAL_STAFF_MISMATCH",
        markId,
        message: "Pedal change anchors must share instrument and staff.",
      });
    }
    const afterStart = compareAnchors(mark.start, change, ctx);
    const beforeEnd = compareAnchors(change, mark.end, ctx);
    if (
      afterStart != null &&
      beforeEnd != null &&
      !(afterStart < 0 && beforeEnd < 0)
    ) {
      diagnostics.push({
        code: "PEDAL_CHANGE_OUTSIDE_RANGE",
        markId,
        message: "Pedal change anchors must lie strictly inside the span.",
      });
    }
  }

  // Change anchors must be strictly increasing when order is known.
  const changes = mark.changeAnchors ?? [];
  const fingerprints = new Set<string>();
  for (const change of changes) {
    const pos = normalizeRational(change.position);
    const fingerprint = [
      String(change.instrumentId),
      String(change.staffId),
      String(change.measureId),
      `${pos.numerator}/${pos.denominator}`,
    ].join("|");
    if (fingerprints.has(fingerprint)) {
      diagnostics.push({
        code: "PEDAL_CHANGE_DUPLICATE",
        markId,
        message: "Duplicate pedal change anchors are invalid.",
      });
      break;
    }
    fingerprints.add(fingerprint);
  }
  for (let i = 1; i < changes.length; i++) {
    const cmp = compareAnchors(changes[i - 1]!, changes[i]!, ctx);
    if (cmp != null && cmp >= 0) {
      diagnostics.push({
        code: "PEDAL_CHANGE_OUTSIDE_RANGE",
        markId,
        message: "Pedal change anchors must be strictly ordered.",
      });
      break;
    }
  }

  return diagnostics;
}

export function validateOttavaSpan(
  mark: OttavaSpan,
  ctx?: PerformanceMarkContext
): PerformanceMarkDiagnostic[] {
  const markId = String(mark.id);
  const diagnostics = validateSpanStaff(
    markId,
    mark.instrumentId,
    String(mark.staffId),
    mark.start,
    mark.end,
    "OTTAVA_STAFF_MISMATCH",
    "OTTAVA_RANGE_INVALID"
  );

  const order = compareAnchors(mark.start, mark.end, ctx);
  if (order != null && order >= 0) {
    diagnostics.push({
      code: "OTTAVA_RANGE_INVALID",
      markId,
      message: "Ottava start must precede end.",
    });
  }

  return diagnostics;
}

function validatePitchedTarget(
  target: PitchedEventTarget,
  markId: string,
  instrumentId: InstrumentId | string,
  voiceId: VoiceId | string,
  ctx?: PerformanceMarkContext
): PerformanceMarkDiagnostic[] {
  const diagnostics: PerformanceMarkDiagnostic[] = [];
  const normalized = normalizeArticulationTarget(target);
  const noteIds = pitchedEventTargetNoteIds(normalized);

  if (noteIds.length === 0) {
    diagnostics.push({
      code: "TREMOLO_TARGET_MISSING",
      markId,
      message: "Tremolo target has no note IDs.",
    });
    return diagnostics;
  }

  if (!ctx) return diagnostics;

  for (const noteId of noteIds) {
    if (!ctx.notesById.has(noteId)) {
      diagnostics.push({
        code: "TREMOLO_TARGET_MISSING",
        markId,
        noteId,
        message: `Tremolo target note ${noteId} is missing.`,
      });
      continue;
    }
    const instrument = resolveInstrument(noteId, ctx);
    if (instrument != null && instrument !== String(instrumentId)) {
      diagnostics.push({
        code: "TREMOLO_VOICE_MISMATCH",
        markId,
        noteId,
        message: `Tremolo instrument ${String(instrumentId)} does not match note instrument ${instrument}.`,
      });
    }
    const voice = resolveVoice(noteId, ctx);
    if (voice != null && voice !== String(voiceId)) {
      diagnostics.push({
        code: "TREMOLO_VOICE_MISMATCH",
        markId,
        noteId,
        message: `Tremolo voice ${String(voiceId)} does not match note voice ${voice}.`,
      });
    }
  }

  return diagnostics;
}

export function validateSingleEventTremolo(
  mark: SingleEventTremolo,
  ctx?: PerformanceMarkContext
): PerformanceMarkDiagnostic[] {
  const markId = String(mark.id);
  const diagnostics: PerformanceMarkDiagnostic[] = [];
  if (!isSupportedTremoloStrokes(mark.strokes)) {
    diagnostics.push({
      code: "TREMOLO_STROKES_INVALID",
      markId,
      message: `Unsupported tremolo strokes: ${String(mark.strokes)}.`,
    });
  }
  diagnostics.push(
    ...validatePitchedTarget(
      mark.target,
      markId,
      mark.instrumentId,
      mark.voiceId,
      ctx
    )
  );
  return diagnostics;
}

export function validateBetweenEventTremolo(
  mark: BetweenEventTremolo,
  ctx?: PerformanceMarkContext
): PerformanceMarkDiagnostic[] {
  const markId = String(mark.id);
  const diagnostics: PerformanceMarkDiagnostic[] = [];
  if (!isSupportedTremoloStrokes(mark.strokes)) {
    diagnostics.push({
      code: "TREMOLO_STROKES_INVALID",
      markId,
      message: `Unsupported tremolo strokes: ${String(mark.strokes)}.`,
    });
  }
  diagnostics.push(
    ...validatePitchedTarget(
      mark.firstTarget,
      markId,
      mark.instrumentId,
      mark.voiceId,
      ctx
    ),
    ...validatePitchedTarget(
      mark.secondTarget,
      markId,
      mark.instrumentId,
      mark.voiceId,
      ctx
    )
  );

  const firstIds = pitchedEventTargetNoteIds(
    normalizeArticulationTarget(mark.firstTarget)
  );
  const secondIds = pitchedEventTargetNoteIds(
    normalizeArticulationTarget(mark.secondTarget)
  );
  if (
    firstIds.length > 0 &&
    secondIds.length > 0 &&
    firstIds.join("|") === secondIds.join("|")
  ) {
    diagnostics.push({
      code: "TREMOLO_TARGET_MISSING",
      markId,
      message: "Between-event tremolo requires two distinct pitched events.",
    });
  }

  return diagnostics;
}

export function validateTremoloMark(
  mark: TremoloMark,
  ctx?: PerformanceMarkContext
): PerformanceMarkDiagnostic[] {
  return mark.mark === "singleTremolo"
    ? validateSingleEventTremolo(mark, ctx)
    : validateBetweenEventTremolo(mark, ctx);
}

export function validateArpeggioMark(
  mark: ArpeggioMark,
  ctx?: PerformanceMarkContext
): PerformanceMarkDiagnostic[] {
  const markId = String(mark.id);
  const diagnostics: PerformanceMarkDiagnostic[] = [];
  const sorted = normalizeArpeggioNoteIds(mark.targetNoteIds);

  if (sorted.length < 2) {
    diagnostics.push({
      code: "ARPEGGIO_TARGET_INVALID",
      markId,
      message: "Arpeggio requires at least two simultaneous chord members.",
    });
    return diagnostics;
  }

  if (new Set(sorted.map(String)).size !== sorted.length) {
    diagnostics.push({
      code: "ARPEGGIO_TARGET_INVALID",
      markId,
      message: "Arpeggio target contains duplicate note IDs.",
    });
  }

  // Stored IDs must already be deterministically sorted.
  if (sorted.map(String).join("|") !== mark.targetNoteIds.map(String).join("|")) {
    diagnostics.push({
      code: "ARPEGGIO_TARGET_INVALID",
      markId,
      message: "Arpeggio targetNoteIds must be sorted deterministically.",
    });
  }

  if (!ctx) return diagnostics;

  const times = new Set<number>();
  const staffIds = new Set<string>();
  for (const noteId of sorted.map(String)) {
    const note = ctx.notesById.get(noteId);
    if (!note) {
      diagnostics.push({
        code: "ARPEGGIO_TARGET_INVALID",
        markId,
        noteId,
        message: `Arpeggio target note ${noteId} is missing.`,
      });
      continue;
    }
    times.add(note.time);
    const instrument = resolveInstrument(noteId, ctx);
    if (instrument != null && instrument !== String(mark.instrumentId)) {
      diagnostics.push({
        code: "ARPEGGIO_INSTRUMENT_MISMATCH",
        markId,
        noteId,
        message: `Arpeggio instrument ${String(mark.instrumentId)} does not match note instrument ${instrument}.`,
      });
    }
    const staff = ctx.staffIdByNoteId?.get(noteId);
    if (staff != null) staffIds.add(String(staff));
  }

  if (times.size > 1) {
    diagnostics.push({
      code: "ARPEGGIO_ONSET_MISMATCH",
      markId,
      message: "Arpeggio targets must share one simultaneous onset.",
    });
  }

  if (mark.spansStaves && staffIds.size < 2) {
    diagnostics.push({
      code: "ARPEGGIO_TARGET_INVALID",
      markId,
      message: "spansStaves requires targets on more than one staff.",
    });
  }

  if (!mark.spansStaves && staffIds.size > 1) {
    diagnostics.push({
      code: "ARPEGGIO_TARGET_INVALID",
      markId,
      message: "Cross-staff arpeggio must set spansStaves=true.",
    });
  }

  return diagnostics;
}

export function validateGlissandoRelation(
  mark: GlissandoRelation,
  ctx?: PerformanceMarkContext
): PerformanceMarkDiagnostic[] {
  const markId = String(mark.id);
  const diagnostics: PerformanceMarkDiagnostic[] = [];
  const fromId = String(mark.fromNoteId);
  const toId = String(mark.toNoteId);

  if (fromId === toId) {
    diagnostics.push({
      code: "GLISSANDO_ORDER_INVALID",
      markId,
      message: "Glissando endpoints must be distinct notes.",
    });
  }

  if (!ctx) return diagnostics;

  const from = ctx.notesById.get(fromId);
  const to = ctx.notesById.get(toId);
  if (!from) {
    diagnostics.push({
      code: "GLISSANDO_ENDPOINT_MISSING",
      markId,
      noteId: fromId,
      message: `Glissando from-note ${fromId} is missing.`,
    });
  }
  if (!to) {
    diagnostics.push({
      code: "GLISSANDO_ENDPOINT_MISSING",
      markId,
      noteId: toId,
      message: `Glissando to-note ${toId} is missing.`,
    });
  }
  if (!from || !to) return diagnostics;

  const fromInst = resolveInstrument(fromId, ctx) ?? from.instrument;
  const toInst = resolveInstrument(toId, ctx) ?? to.instrument;
  if (
    fromInst !== String(mark.instrumentId) ||
    toInst !== String(mark.instrumentId)
  ) {
    diagnostics.push({
      code: "GLISSANDO_INSTRUMENT_MISMATCH",
      markId,
      message: "Glissando endpoints must share the mark instrument.",
    });
  }

  if (from.time > to.time) {
    diagnostics.push({
      code: "GLISSANDO_ORDER_INVALID",
      markId,
      message: "Glissando from-note must not begin after to-note.",
    });
  }

  if (mark.voiceId != null) {
    const fromVoice = resolveVoice(fromId, ctx);
    const toVoice = resolveVoice(toId, ctx);
    if (
      (fromVoice != null && fromVoice !== String(mark.voiceId)) ||
      (toVoice != null && toVoice !== String(mark.voiceId))
    ) {
      diagnostics.push({
        code: "GLISSANDO_ORDER_INVALID",
        markId,
        message: "Glissando voice does not match endpoint voices.",
      });
    }
  }

  return diagnostics;
}

export function findDuplicatePerformanceMarkIds(
  state: PerformanceMarkState
): string[] {
  const seen = new Set<string>();
  const dupes = new Set<string>();
  const claim = (id: string) => {
    if (seen.has(id)) dupes.add(id);
    else seen.add(id);
  };
  for (const id of Object.keys(state.pedals)) claim(id);
  for (const id of Object.keys(state.ottavas)) claim(id);
  for (const id of Object.keys(state.tremolos)) claim(id);
  for (const id of Object.keys(state.arpeggios)) claim(id);
  for (const id of Object.keys(state.glissandos)) claim(id);
  return [...dupes].sort();
}

export function validatePerformanceMarkState(
  state: PerformanceMarkState,
  ctx?: PerformanceMarkContext
): PerformanceMarkDiagnostic[] {
  const diagnostics: PerformanceMarkDiagnostic[] = [];

  for (const mark of Object.values(state.pedals)) {
    diagnostics.push(...validatePedalSpan(mark, ctx));
  }
  for (const mark of Object.values(state.ottavas)) {
    diagnostics.push(...validateOttavaSpan(mark, ctx));
  }
  for (const mark of Object.values(state.tremolos)) {
    diagnostics.push(...validateTremoloMark(mark, ctx));
  }
  for (const mark of Object.values(state.arpeggios)) {
    diagnostics.push(...validateArpeggioMark(mark, ctx));
  }
  for (const mark of Object.values(state.glissandos)) {
    diagnostics.push(...validateGlissandoRelation(mark, ctx));
  }

  for (const id of findDuplicatePerformanceMarkIds(state)) {
    diagnostics.push({
      code: "PERFORMANCE_MARK_ID_DUPLICATE",
      markId: id,
      message: `Duplicate performance mark id ${id} across collections.`,
    });
  }

  return diagnostics;
}
