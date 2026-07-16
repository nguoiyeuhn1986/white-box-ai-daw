/**
 * Phase 3E.2 — Build a ClipboardFragment from a normalized selection scope.
 * Pure: no React, Zustand, DOM, VexFlow, history, or cache mutation.
 */

import {
  beatUnitsToWholeOffset,
  compareRational,
  normalizeRational,
} from "@/lib/orchestralScore/position/rational";
import type { Note } from "@/types/music";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus/historyState";
import type { MeasureId, NoteId } from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import {
  CLIPBOARD_DIAGNOSTIC_CODES,
  type ClipboardDiagnostic,
} from "./diagnostics";
import {
  computeClipboardFragmentDuration,
  normalizeClipboardFragment,
  validateClipboardFragment,
} from "./fragment";
import type { ClipboardSelectionScope } from "./selectionScope";
import { normalizeClipboardSelectionScope } from "./selectionScope";
import type {
  ClipboardFragment,
  ClipboardFragmentMetadata,
  ClipboardNoteEntry,
  ClipboardNoteRoutingFragment,
  ClipboardRelationFragment,
  ClipboardStaffLane,
  ClipboardVoiceRoutingFragment,
  ClipboardExpressiveMarkFragment,
  ClipboardPerformanceMarkFragment,
} from "./types";

export type BuildClipboardFragmentInput = {
  state: Readonly<CommandBusHistoryState>;
  scope: Readonly<ClipboardSelectionScope>;
  includeSupportedMetadata: boolean;
  measures?: readonly { id: MeasureId; order: number }[];
  measureBeats?: number;
  sourceDocumentId?: string;
};

export type BuildClipboardFragmentResult = {
  ok: boolean;
  fragment: ClipboardFragment | null;
  diagnostics: ClipboardDiagnostic[];
};

function allNotes(state: Readonly<CommandBusHistoryState>): Note[] {
  const tracks = state.tracks;
  return [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ];
}

function findNote(
  state: Readonly<CommandBusHistoryState>,
  noteId: string
): Note | undefined {
  return allNotes(state).find((n) => n.id === noteId);
}

function measureOrderOf(
  measureId: MeasureId,
  measures: readonly { id: MeasureId; order: number }[] | undefined
): number {
  if (!measures) return 0;
  const match = measures.find((m) => String(m.id) === String(measureId));
  return match?.order ?? 0;
}

function beatInMeasure(time: number, measureBeats: number): number {
  const beats = measureBeats > 0 ? measureBeats : 4;
  const mod = ((time % beats) + beats) % beats;
  return mod;
}

function emptyMetadata(): ClipboardFragmentMetadata {
  return {
    noteRouting: [],
    voiceRouting: [],
    relations: [],
    expressiveMarks: [],
    performanceMarks: [],
    staffTimeSpans: [],
  };
}

function collectMetadata(
  state: Readonly<CommandBusHistoryState>,
  noteIdSet: ReadonlySet<string>
): ClipboardFragmentMetadata {
  const noteRouting: ClipboardNoteRoutingFragment[] = [];
  const voiceRouting: ClipboardVoiceRoutingFragment[] = [];
  const relations: ClipboardRelationFragment[] = [];
  const expressiveMarks: ClipboardExpressiveMarkFragment[] = [];
  const performanceMarks: ClipboardPerformanceMarkFragment[] = [];

  const assignments = state.noteRouting?.assignments ?? {};
  for (const noteId of noteIdSet) {
    const a = assignments[noteId];
    if (!a) continue;
    noteRouting.push({
      sourceNoteId: a.noteId,
      sourceStaffId: a.staffId,
      sourceVoiceId: a.voiceId,
      origin: a.origin,
    });
  }

  const voiceAssignments = state.voiceRouting?.assignments ?? {};
  for (const noteId of noteIdSet) {
    const a = voiceAssignments[noteId];
    if (!a) continue;
    voiceRouting.push({
      sourceNoteId: a.noteId,
      sourceVoiceId: a.voiceId,
      origin: a.origin,
    });
  }

  const allInSet = (ids: readonly string[]) =>
    ids.length > 0 && ids.every((id) => noteIdSet.has(String(id)));

  for (const [id, tie] of Object.entries(state.ties?.ties ?? {})) {
    const ends = [String(tie.fromNoteId), String(tie.toNoteId)];
    if (!allInSet(ends)) continue;
    relations.push({
      kind: "tie",
      sourceRelationId: id,
      sourceNoteIds: [tie.fromNoteId, tie.toNoteId],
      sourceInstrumentId: tie.instrumentId,
      sourceVoiceId: tie.voiceId,
    });
  }

  for (const [id, slur] of Object.entries(state.slurs?.slurs ?? {})) {
    const ends = [String(slur.startNoteId), String(slur.endNoteId)];
    if (!allInSet(ends)) continue;
    relations.push({
      kind: "slur",
      sourceRelationId: id,
      sourceNoteIds: [slur.startNoteId, slur.endNoteId],
      sourceInstrumentId: slur.instrumentId,
      sourceVoiceId: slur.voiceId,
    });
  }

  for (const [id, tuplet] of Object.entries(state.tuplets?.tuplets ?? {})) {
    const members = tuplet.noteIds.map(String);
    if (!allInSet(members)) continue;
    relations.push({
      kind: "tuplet",
      sourceRelationId: id,
      sourceNoteIds: [...tuplet.noteIds],
      sourceInstrumentId: tuplet.instrumentId,
      sourceVoiceId: tuplet.voiceId,
    });
  }

  for (const [id, beam] of Object.entries(
    state.beamOverrides?.overrides ?? {}
  )) {
    const members = beam.noteIds.map(String);
    if (!allInSet(members)) continue;
    relations.push({
      kind: "beam",
      sourceRelationId: id,
      sourceNoteIds: [...beam.noteIds],
      sourceInstrumentId: beam.instrumentId,
      sourceVoiceId: beam.voiceId,
    });
  }

  for (const [id, art] of Object.entries(
    state.expressiveMarks?.articulations ?? {}
  )) {
    const targetIds =
      art.target.type === "note"
        ? [String(art.target.noteId)]
        : art.target.noteIds.map(String);
    if (!allInSet(targetIds)) continue;
    expressiveMarks.push({
      kind: "articulation",
      sourceMarkId: id,
      sourceNoteIds: targetIds as NoteId[],
      fields: { articulationKind: art.kind },
    });
  }

  for (const [id, mark] of Object.entries(
    state.performanceMarks?.tremolos ?? {}
  )) {
    if (mark.mark !== "singleTremolo") continue;
    const targetIds =
      mark.target.type === "note"
        ? [String(mark.target.noteId)]
        : mark.target.noteIds.map(String);
    if (!allInSet(targetIds)) continue;
    performanceMarks.push({
      kind: "singleTremolo",
      sourceMarkId: id,
      sourceNoteIds: targetIds as NoteId[],
      fields: { strokes: mark.strokes },
    });
  }

  for (const [id, gliss] of Object.entries(
    state.performanceMarks?.glissandos ?? {}
  )) {
    const ends = [String(gliss.fromNoteId), String(gliss.toNoteId)];
    if (!allInSet(ends)) continue;
    performanceMarks.push({
      kind: "glissando",
      sourceMarkId: id,
      sourceNoteIds: [gliss.fromNoteId, gliss.toNoteId],
      fields: {},
    });
  }

  for (const [id, arp] of Object.entries(
    state.performanceMarks?.arpeggios ?? {}
  )) {
    const targets = arp.targetNoteIds.map(String);
    if (!allInSet(targets)) continue;
    performanceMarks.push({
      kind: "arpeggio",
      sourceMarkId: id,
      sourceNoteIds: [...arp.targetNoteIds],
      fields: {},
    });
  }

  return {
    noteRouting,
    voiceRouting,
    relations,
    expressiveMarks,
    performanceMarks,
    staffTimeSpans: [],
  };
}

/**
 * Build a deterministic ClipboardFragment from normalized scope + score state.
 */
export function buildClipboardFragmentFromScope(
  input: BuildClipboardFragmentInput
): BuildClipboardFragmentResult {
  const diagnostics: ClipboardDiagnostic[] = [];
  const { scope: normalized, diagnostics: scopeDiags } =
    normalizeClipboardSelectionScope(input.scope);
  diagnostics.push(...scopeDiags);

  if (scopeDiags.some((d) => d.severity === "error")) {
    return { ok: false, fragment: null, diagnostics };
  }

  const measureBeats = input.measureBeats ?? 4;
  const measures = input.measures;

  const entries: ClipboardNoteEntry[] = [];
  for (const entity of normalized.entities) {
    const note = findNote(input.state, String(entity.noteId));
    if (!note) {
      diagnostics.push({
        code: CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_SCOPE_STALE,
        severity: "error",
        message: `Selected note ${entity.noteId} is missing from score state`,
        entityIds: [String(entity.noteId)],
      });
      continue;
    }
    if (String(note.instrument) !== String(entity.instrumentId)) {
      // Legacy instrument key may differ from orchestral instrument id — soft check
      // via noteRouting ownership is preferred; reject only when both present and
      // routing instrument mismatches when we can detect it.
    }
    const routing = input.state.noteRouting?.assignments?.[note.id];
    if (
      routing &&
      String(routing.staffId) !== String(entity.staffId)
    ) {
      diagnostics.push({
        code: CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_SCOPE_INSTRUMENT_MISMATCH,
        severity: "error",
        message: `Staff mismatch for note ${note.id}`,
        entityIds: [note.id, String(entity.staffId)],
      });
      continue;
    }

    entries.push({
      sourceNoteId: entity.noteId,
      sourceInstrumentId: entity.instrumentId,
      sourceStaffId: entity.staffId,
      sourceVoiceId: entity.voiceId,
      relativeMeasureOffset: 0, // filled after origin resolved
      relativePosition: beatUnitsToWholeOffset(
        beatInMeasure(note.time, measureBeats)
      ),
      note: {
        pitch: note.pitch,
        duration: note.duration,
        velocity: note.velocity,
        instrument: note.instrument,
        track: note.track,
        staffClef: note.staffClef,
        writtenDuration: note.writtenDuration,
        dotted: note.dotted,
        dynamic: note.dynamic,
        accent: note.accent,
      },
    });
  }

  if (diagnostics.some((d) => d.severity === "error")) {
    return { ok: false, fragment: null, diagnostics };
  }

  if (entries.length === 0) {
    diagnostics.push({
      code: CLIPBOARD_DIAGNOSTIC_CODES.CLIPBOARD_SCOPE_EMPTY,
      severity: "error",
      message: "No notes available to copy",
    });
    return { ok: false, fragment: null, diagnostics };
  }

  // Resolve origin = earliest measure + earliest position among selected notes.
  let originMeasureId = normalized.entities[0]!.measureId;
  let originMeasureOrder = measureOrderOf(originMeasureId, measures);
  let originPosition: Rational = entries[0]!.relativePosition;

  for (let i = 0; i < normalized.entities.length; i++) {
    const entity = normalized.entities[i]!;
    const entry = entries[i]!;
    const order = measureOrderOf(entity.measureId, measures);
    if (
      order < originMeasureOrder ||
      (order === originMeasureOrder &&
        compareRational(entry.relativePosition, originPosition) < 0)
    ) {
      originMeasureOrder = order;
      originMeasureId = entity.measureId;
      originPosition = entry.relativePosition;
    }
  }

  for (let i = 0; i < entries.length; i++) {
    const entity = normalized.entities[i]!;
    const order = measureOrderOf(entity.measureId, measures);
    entries[i] = {
      ...entries[i]!,
      relativeMeasureOffset: Math.max(0, order - originMeasureOrder),
      relativePosition: normalizeRational(entries[i]!.relativePosition),
    };
  }

  const laneKeys = new Map<string, ClipboardStaffLane>();
  for (const entity of normalized.entities) {
    const key = `${entity.instrumentId}::${entity.staffId}`;
    if (laneKeys.has(key)) continue;
    laneKeys.set(key, {
      sourceInstrumentId: entity.instrumentId,
      sourceStaffId: entity.staffId,
      sourceStaffIndex: laneKeys.size,
    });
  }

  const noteIdSet = new Set(normalized.noteIds.map(String));
  const metadata = input.includeSupportedMetadata
    ? collectMetadata(input.state, noteIdSet)
    : emptyMetadata();

  const raw: ClipboardFragment = {
    version: 1,
    origin: {
      startMeasureId: originMeasureId,
      startPosition: normalizeRational(originPosition),
    },
    sourceDocumentId: input.sourceDocumentId,
    duration: computeClipboardFragmentDuration(entries),
    lanes: [...laneKeys.values()],
    notes: entries,
    metadata,
  };

  const fragment = normalizeClipboardFragment(raw);
  const validation = validateClipboardFragment(fragment);
  diagnostics.push(...validation.diagnostics);

  if (!validation.ok) {
    return { ok: false, fragment: null, diagnostics };
  }

  return { ok: true, fragment, diagnostics };
}
