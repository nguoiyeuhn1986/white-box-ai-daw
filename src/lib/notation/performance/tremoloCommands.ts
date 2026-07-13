/**
 * Phase 2F.6D — Pure explicit tremolo notation commands.
 * Single-event and between-event tremolos on pitched note/chord targets.
 * Never mutates pitch, duration, velocity, MIDI, playback, tracks, or routing.
 * Never infers tremolos from proximity, entry-mode flags, or heuristics.
 */

import type { Note, Tracks, TrackFamily } from "@/types/music";
import type { NoteRoutingState } from "@/types/noteRouting";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import { asInstrumentId, asNoteId, asVoiceId } from "@/types/orchestralScore";
import { resolveCanonicalInstrumentId } from "@/lib/instrumentRegistry/canonicalInstruments";
import type {
  NotationVoiceDefinition,
  VoiceRoutingState,
} from "@/lib/notation/voices/types";
import { resolveNoteVoice } from "@/lib/notation/voices/resolveNoteVoice";
import { resolveDocumentPedalInstrumentId } from "@/lib/notation/performance/pedalCapability";
import {
  buildStableBetweenTremoloId,
  buildStableSingleTremoloId,
} from "@/lib/notation/performance/performanceMarkIds";
import { normalizeArticulationTarget } from "@/types/expressiveMarks";
import {
  clonePerformanceMarkState,
  isSupportedTremoloStrokes,
  pitchedEventTargetNoteIds,
  type BetweenEventTremolo,
  type PerformanceMarkDiagnostic,
  type PerformanceMarkState,
  type PitchedEventTarget,
  type SingleEventTremolo,
  type TremoloMark,
  type TremoloStrokes,
} from "@/types/performanceMarks";

const TIME_EPS = 1e-6;
const DURATION_EPS = 1e-6;

const TRACK_FAMILIES: TrackFamily[] = [
  "strings",
  "woodwinds",
  "brass",
  "percussion",
];

export type TremoloCommandResult = {
  performanceMarks: PerformanceMarkState;
  changedTremoloIds: string[];
  diagnostics: PerformanceMarkDiagnostic[];
  changed: boolean;
  selectedTremoloId: string | null;
};

export type ResolvedTremoloEvent = {
  target: PitchedEventTarget;
  instrumentId: string;
  voiceId: string;
  time: number;
  measureIndex: number;
  writtenBeats: number;
  noteIds: string[];
};

export type AddSingleEventTremoloInput = {
  noteIds: readonly string[];
  strokes: TremoloStrokes;
  instrumentId: string;
  tracks: Tracks;
  noteRouting: NoteRoutingState;
  voiceRouting: VoiceRoutingState;
  voiceDefinitions: readonly NotationVoiceDefinition[];
  performanceMarks: PerformanceMarkState;
  document?: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "staffTrackMappings" | "timeline"
  > | null;
  measureBeats?: number;
};

export type RemoveSingleEventTremoloInput = {
  noteIds?: readonly string[];
  tremoloId?: string | null;
  performanceMarks: PerformanceMarkState;
};

export type SetSingleEventTremoloStrokesInput = {
  strokes: TremoloStrokes;
  performanceMarks: PerformanceMarkState;
  tremoloId?: string | null;
  noteIds?: readonly string[];
};

export type CreateBetweenEventTremoloInput = {
  noteIds: readonly string[];
  strokes: TremoloStrokes;
  instrumentId: string;
  tracks: Tracks;
  noteRouting: NoteRoutingState;
  voiceRouting: VoiceRoutingState;
  voiceDefinitions: readonly NotationVoiceDefinition[];
  performanceMarks: PerformanceMarkState;
  document?: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "staffTrackMappings" | "timeline"
  > | null;
  measureBeats?: number;
};

export type RemoveBetweenEventTremoloInput = {
  noteIds?: readonly string[];
  tremoloId?: string | null;
  performanceMarks: PerformanceMarkState;
};

export type SetBetweenEventTremoloStrokesInput = {
  strokes: TremoloStrokes;
  performanceMarks: PerformanceMarkState;
  tremoloId?: string | null;
  noteIds?: readonly string[];
};

function findNoteInTracks(tracks: Tracks, noteId: string): Note | null {
  for (const family of TRACK_FAMILIES) {
    const hit = tracks[family].find((note) => note.id === noteId);
    if (hit) return hit;
  }
  return null;
}

function canonicalInstrumentIdFor(
  document:
    | Pick<OrchestralScoreDocument, "instruments" | "staves" | "timeline">
    | null
    | undefined,
  instrumentId: string
): string {
  return (
    resolveDocumentPedalInstrumentId(document, instrumentId) ??
    resolveCanonicalInstrumentId(instrumentId)
  );
}

function noteBelongsToInstrument(
  note: Note,
  instrumentId: string,
  canonical: string
): boolean {
  return note.instrument === instrumentId || note.instrument === canonical;
}

function targetKey(target: PitchedEventTarget): string {
  const normalized = normalizeArticulationTarget(target);
  if (normalized.type === "note") return `note:${String(normalized.noteId)}`;
  return `chord:${pitchedEventTargetNoteIds(normalized).join(",")}`;
}

function writtenBeatsForNote(note: Note, measureBeats: number): number {
  // Prefer the notation-written duration where present (2F.5B pattern).
  // Fall back to the source duration for legacy notes without writtenDuration.
  const dotted = note.dotted ? 1.5 : 1;
  const written = note.writtenDuration;
  if (written) {
    const map: Record<string, number> = {
      w: measureBeats,
      h: 2,
      q: 1,
      "8": 0.5,
      "16": 0.25,
      "32": 0.125,
    };
    const base = map[written];
    if (base != null && Number.isFinite(base)) return base * dotted;
  }
  return note.duration;
}

function measureIndexForNote(note: Note, measureBeats: number): number {
  return Math.max(0, Math.floor(note.time / measureBeats + 1e-9));
}

/**
 * Group selection into pitched-event targets in the same instrument.
 * - one note → note-scoped
 * - same onset + voice + instrument (≥2) → one chord-scoped event
 * - different onsets → independent events (sorted by time)
 *
 * Returns diagnostics for missing notes, rest targets, and instrument/voice
 * resolution failures. Cross-instrument notes are dropped with a diagnostic.
 */
export function resolveTremoloTargetsFromSelection(input: {
  noteIds: readonly string[];
  instrumentId: string;
  tracks: Tracks;
  noteRouting: NoteRoutingState;
  voiceRouting: VoiceRoutingState;
  voiceDefinitions: readonly NotationVoiceDefinition[];
  document?: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "timeline"
  > | null;
  measureBeats?: number;
}): {
  events: ResolvedTremoloEvent[];
  diagnostics: PerformanceMarkDiagnostic[];
} {
  const diagnostics: PerformanceMarkDiagnostic[] = [];
  const measureBeats = input.measureBeats ?? 4;
  const canonical = canonicalInstrumentIdFor(input.document, input.instrumentId);
  const uniqueIds = [...new Set(input.noteIds.map(String))];

  if (uniqueIds.length === 0) {
    diagnostics.push({
      code: "TREMOLO_SELECTION_INVALID",
      message: "Select notes to add a tremolo",
    });
    return { events: [], diagnostics };
  }

  type Resolved = {
    note: Note;
    instrumentId: string;
    voiceId: string;
  };
  const resolved: Resolved[] = [];

  for (const noteId of uniqueIds) {
    const note = findNoteInTracks(input.tracks, noteId);
    if (!note) {
      diagnostics.push({
        code: "TREMOLO_TARGET_MISSING",
        noteId,
        message: `Note ${noteId} was not found`,
      });
      continue;
    }
    if (note.velocity <= 0) {
      diagnostics.push({
        code: "TREMOLO_TARGET_MISSING",
        noteId,
        message: `Note ${noteId} is a rest and cannot take a tremolo`,
      });
      continue;
    }
    if (!noteBelongsToInstrument(note, input.instrumentId, canonical)) {
      diagnostics.push({
        code: "TREMOLO_VOICE_MISMATCH",
        noteId,
        message: `Note ${noteId} does not belong to ${input.instrumentId}`,
      });
      continue;
    }

    const voice = resolveNoteVoice({
      noteId: note.id,
      voiceRouting: input.voiceRouting,
      voices: input.voiceDefinitions,
    });
    if (!voice) {
      diagnostics.push({
        code: "TREMOLO_TARGET_MISSING",
        noteId,
        message: `Could not resolve voice for note ${noteId}`,
      });
      continue;
    }

    resolved.push({
      note,
      voiceId: String(voice.voice.id),
      instrumentId: canonical,
    });
  }

  if (resolved.length === 0) {
    return { events: [], diagnostics };
  }

  const groups = new Map<string, Resolved[]>();
  for (const entry of resolved) {
    const key = [
      entry.instrumentId,
      entry.voiceId,
      entry.note.time.toFixed(6),
    ].join("|");
    const bucket = groups.get(key) ?? [];
    bucket.push(entry);
    groups.set(key, bucket);
  }

  const events: ResolvedTremoloEvent[] = [];
  for (const bucket of groups.values()) {
    const sorted = [...bucket].sort((a, b) =>
      String(a.note.id).localeCompare(String(b.note.id))
    );
    const primary = sorted[0]!;
    const time = primary.note.time;
    const measureIndex = measureIndexForNote(primary.note, measureBeats);
    const writtenBeats = writtenBeatsForNote(primary.note, measureBeats);
    const noteIds = sorted.map((entry) => String(entry.note.id));

    if (sorted.length === 1) {
      events.push({
        target: { type: "note", noteId: asNoteId(primary.note.id) },
        instrumentId: primary.instrumentId,
        voiceId: primary.voiceId,
        time,
        measureIndex,
        writtenBeats,
        noteIds,
      });
      continue;
    }

    const sameOnset = sorted.every(
      (entry) =>
        Math.abs(entry.note.time - primary.note.time) <= TIME_EPS &&
        entry.voiceId === primary.voiceId
    );
    if (!sameOnset) {
      for (const entry of sorted) {
        events.push({
          target: { type: "note", noteId: asNoteId(entry.note.id) },
          instrumentId: entry.instrumentId,
          voiceId: entry.voiceId,
          time: entry.note.time,
          measureIndex: measureIndexForNote(entry.note, measureBeats),
          writtenBeats: writtenBeatsForNote(entry.note, measureBeats),
          noteIds: [String(entry.note.id)],
        });
      }
      continue;
    }
    events.push({
      target: normalizeArticulationTarget({
        type: "chord",
        noteIds: sorted.map((entry) => asNoteId(entry.note.id)),
      }),
      instrumentId: primary.instrumentId,
      voiceId: primary.voiceId,
      time,
      measureIndex,
      writtenBeats,
      noteIds,
    });
  }

  events.sort((a, b) => {
    if (Math.abs(a.time - b.time) > TIME_EPS) return a.time - b.time;
    return targetKey(a.target).localeCompare(targetKey(b.target));
  });

  return { events, diagnostics };
}

function markIntersectsNoteIds(
  mark: TremoloMark,
  noteIds: ReadonlySet<string>
): boolean {
  if (mark.mark === "singleTremolo") {
    for (const id of pitchedEventTargetNoteIds(mark.target)) {
      if (noteIds.has(id)) return true;
    }
    return false;
  }
  for (const id of [
    ...pitchedEventTargetNoteIds(mark.firstTarget),
    ...pitchedEventTargetNoteIds(mark.secondTarget),
  ]) {
    if (noteIds.has(id)) return true;
  }
  return false;
}

function targetsEqual(a: PitchedEventTarget, b: PitchedEventTarget): boolean {
  return targetKey(a) === targetKey(b);
}

/** Locate an existing single-tremolo whose target overlaps this selection. */
export function findSingleTremoloForSelection(
  performanceMarks: PerformanceMarkState,
  noteIds: readonly string[]
): SingleEventTremolo | null {
  if (noteIds.length === 0) return null;
  const set = new Set(noteIds.map(String));
  for (const mark of Object.values(performanceMarks.tremolos)) {
    if (mark.mark !== "singleTremolo") continue;
    const covered = pitchedEventTargetNoteIds(mark.target);
    if (covered.every((id) => set.has(id))) return mark;
    if (covered.some((id) => set.has(id))) return mark;
  }
  return null;
}

/** Locate an existing between-tremolo whose endpoints overlap this selection. */
export function findBetweenTremoloForSelection(
  performanceMarks: PerformanceMarkState,
  noteIds: readonly string[]
): BetweenEventTremolo | null {
  if (noteIds.length === 0) return null;
  const set = new Set(noteIds.map(String));
  for (const mark of Object.values(performanceMarks.tremolos)) {
    if (mark.mark !== "betweenTremolo") continue;
    const covered = [
      ...pitchedEventTargetNoteIds(mark.firstTarget),
      ...pitchedEventTargetNoteIds(mark.secondTarget),
    ];
    if (covered.some((id) => set.has(id))) return mark;
  }
  return null;
}

function emptyResult(state: PerformanceMarkState): TremoloCommandResult {
  return {
    performanceMarks: state,
    changedTremoloIds: [],
    diagnostics: [],
    changed: false,
    selectedTremoloId: null,
  };
}

function failWith(
  state: PerformanceMarkState,
  diagnostics: PerformanceMarkDiagnostic[]
): TremoloCommandResult {
  return {
    performanceMarks: state,
    changedTremoloIds: [],
    diagnostics,
    changed: false,
    selectedTremoloId: null,
  };
}

export function addSingleEventTremolo(
  input: AddSingleEventTremoloInput
): TremoloCommandResult {
  if (!isSupportedTremoloStrokes(input.strokes)) {
    return failWith(input.performanceMarks, [
      {
        code: "TREMOLO_STROKES_INVALID",
        message: `Unsupported tremolo strokes: ${String(input.strokes)}`,
      },
    ]);
  }

  const { events, diagnostics: resolveDiagnostics } =
    resolveTremoloTargetsFromSelection({
      noteIds: input.noteIds,
      instrumentId: input.instrumentId,
      tracks: input.tracks,
      noteRouting: input.noteRouting,
      voiceRouting: input.voiceRouting,
      voiceDefinitions: input.voiceDefinitions,
      document: input.document,
      measureBeats: input.measureBeats,
    });

  if (events.length !== 1) {
    const diagnostics: PerformanceMarkDiagnostic[] = [...resolveDiagnostics];
    diagnostics.push({
      code: "TREMOLO_SELECTION_INVALID",
      message:
        events.length === 0
          ? "Single tremolo requires exactly one pitched event"
          : "Single tremolo requires exactly one pitched event (got multiple)",
    });
    return failWith(input.performanceMarks, diagnostics);
  }

  const event = events[0]!;
  const canonicalInstrumentId = event.instrumentId;

  // Duplicate detection — any existing single tremolo on the same target rejects.
  for (const mark of Object.values(input.performanceMarks.tremolos)) {
    if (mark.mark !== "singleTremolo") continue;
    if (targetsEqual(mark.target, event.target)) {
      return {
        performanceMarks: input.performanceMarks,
        changedTremoloIds: [],
        diagnostics: [
          {
            code: "TREMOLO_DUPLICATE",
            markId: String(mark.id),
            message: "Single tremolo already exists on this target",
          },
        ],
        changed: false,
        selectedTremoloId: String(mark.id),
      };
    }
  }

  const id = buildStableSingleTremoloId(
    canonicalInstrumentId,
    event.voiceId,
    event.target,
    input.strokes
  );
  if (input.performanceMarks.tremolos[String(id)]) {
    return {
      performanceMarks: input.performanceMarks,
      changedTremoloIds: [],
      diagnostics: [
        {
          code: "TREMOLO_DUPLICATE",
          markId: String(id),
          message: "Single tremolo already exists on this target",
        },
      ],
      changed: false,
      selectedTremoloId: String(id),
    };
  }

  const mark: SingleEventTremolo = {
    mark: "singleTremolo",
    id,
    instrumentId: asInstrumentId(canonicalInstrumentId),
    voiceId: asVoiceId(event.voiceId),
    target: normalizeArticulationTarget(event.target),
    strokes: input.strokes,
    origin: "explicit",
  };

  const next = clonePerformanceMarkState(input.performanceMarks);
  next.tremolos[String(id)] = mark;

  return {
    performanceMarks: next,
    changedTremoloIds: [String(id)],
    diagnostics: resolveDiagnostics,
    changed: true,
    selectedTremoloId: String(id),
  };
}

export function removeSingleEventTremolo(
  input: RemoveSingleEventTremoloInput
): TremoloCommandResult {
  const id = input.tremoloId ? String(input.tremoloId) : null;
  if (id) {
    const mark = input.performanceMarks.tremolos[id];
    if (!mark || mark.mark !== "singleTremolo") {
      return emptyResult(input.performanceMarks);
    }
    const next = clonePerformanceMarkState(input.performanceMarks);
    delete next.tremolos[id];
    return {
      performanceMarks: next,
      changedTremoloIds: [id],
      diagnostics: [],
      changed: true,
      selectedTremoloId: null,
    };
  }

  const noteIds = input.noteIds ?? [];
  if (noteIds.length === 0) return emptyResult(input.performanceMarks);
  const selected = new Set(noteIds.map(String));
  const removed: string[] = [];
  const next = clonePerformanceMarkState(input.performanceMarks);
  for (const [markId, mark] of Object.entries(next.tremolos)) {
    if (mark.mark !== "singleTremolo") continue;
    if (!markIntersectsNoteIds(mark, selected)) continue;
    delete next.tremolos[markId];
    removed.push(markId);
  }
  if (removed.length === 0) return emptyResult(input.performanceMarks);
  return {
    performanceMarks: next,
    changedTremoloIds: removed,
    diagnostics: [],
    changed: true,
    selectedTremoloId: null,
  };
}

export function setSingleEventTremoloStrokes(
  input: SetSingleEventTremoloStrokesInput
): TremoloCommandResult {
  if (!isSupportedTremoloStrokes(input.strokes)) {
    return failWith(input.performanceMarks, [
      {
        code: "TREMOLO_STROKES_INVALID",
        message: `Unsupported tremolo strokes: ${String(input.strokes)}`,
      },
    ]);
  }

  const targetMark = resolveSingleTremoloTarget(input);
  if (!targetMark) return emptyResult(input.performanceMarks);
  if (targetMark.strokes === input.strokes) {
    return {
      performanceMarks: input.performanceMarks,
      changedTremoloIds: [],
      diagnostics: [],
      changed: false,
      selectedTremoloId: String(targetMark.id),
    };
  }

  const nextId = buildStableSingleTremoloId(
    targetMark.instrumentId,
    targetMark.voiceId,
    targetMark.target,
    input.strokes
  );
  const next = clonePerformanceMarkState(input.performanceMarks);
  delete next.tremolos[String(targetMark.id)];
  next.tremolos[String(nextId)] = {
    ...targetMark,
    id: nextId,
    strokes: input.strokes,
  };
  return {
    performanceMarks: next,
    changedTremoloIds: [String(targetMark.id), String(nextId)],
    diagnostics: [],
    changed: true,
    selectedTremoloId: String(nextId),
  };
}

function resolveSingleTremoloTarget(
  input: SetSingleEventTremoloStrokesInput
): SingleEventTremolo | null {
  if (input.tremoloId) {
    const mark = input.performanceMarks.tremolos[String(input.tremoloId)];
    if (mark && mark.mark === "singleTremolo") return mark;
    return null;
  }
  const noteIds = input.noteIds ?? [];
  if (noteIds.length === 0) return null;
  const set = new Set(noteIds.map(String));
  for (const mark of Object.values(input.performanceMarks.tremolos)) {
    if (mark.mark !== "singleTremolo") continue;
    if (markIntersectsNoteIds(mark, set)) return mark;
  }
  return null;
}

function resolveBetweenTremoloTarget(
  input: SetBetweenEventTremoloStrokesInput
): BetweenEventTremolo | null {
  if (input.tremoloId) {
    const mark = input.performanceMarks.tremolos[String(input.tremoloId)];
    if (mark && mark.mark === "betweenTremolo") return mark;
    return null;
  }
  const noteIds = input.noteIds ?? [];
  if (noteIds.length === 0) return null;
  const set = new Set(noteIds.map(String));
  for (const mark of Object.values(input.performanceMarks.tremolos)) {
    if (mark.mark !== "betweenTremolo") continue;
    if (markIntersectsNoteIds(mark, set)) return mark;
  }
  return null;
}

export function createBetweenEventTremolo(
  input: CreateBetweenEventTremoloInput
): TremoloCommandResult {
  if (!isSupportedTremoloStrokes(input.strokes)) {
    return failWith(input.performanceMarks, [
      {
        code: "TREMOLO_STROKES_INVALID",
        message: `Unsupported tremolo strokes: ${String(input.strokes)}`,
      },
    ]);
  }

  const measureBeats = input.measureBeats ?? 4;
  const { events, diagnostics: resolveDiagnostics } =
    resolveTremoloTargetsFromSelection({
      noteIds: input.noteIds,
      instrumentId: input.instrumentId,
      tracks: input.tracks,
      noteRouting: input.noteRouting,
      voiceRouting: input.voiceRouting,
      voiceDefinitions: input.voiceDefinitions,
      document: input.document,
      measureBeats,
    });

  if (events.length !== 2) {
    const diagnostics: PerformanceMarkDiagnostic[] = [...resolveDiagnostics];
    diagnostics.push({
      code: "TREMOLO_SELECTION_INVALID",
      message:
        events.length < 2
          ? "Between-event tremolo requires exactly two pitched events"
          : "Between-event tremolo requires exactly two pitched events (got more)",
    });
    return failWith(input.performanceMarks, diagnostics);
  }

  const [first, second] = events;
  if (!first || !second) {
    return failWith(input.performanceMarks, [
      {
        code: "TREMOLO_SELECTION_INVALID",
        message: "Between-event tremolo could not resolve both endpoints",
      },
    ]);
  }

  if (first.instrumentId !== second.instrumentId) {
    return failWith(input.performanceMarks, [
      {
        code: "TREMOLO_VOICE_MISMATCH",
        message: "Between-event tremolo endpoints must share instrument",
      },
    ]);
  }

  if (first.voiceId !== second.voiceId) {
    return failWith(input.performanceMarks, [
      {
        code: "TREMOLO_VOICE_MISMATCH",
        message: "Between-event tremolo endpoints must share voice",
      },
    ]);
  }

  if (targetsEqual(first.target, second.target)) {
    return failWith(input.performanceMarks, [
      {
        code: "TREMOLO_SELECTION_INVALID",
        message: "Between-event tremolo requires two distinct pitched events",
      },
    ]);
  }

  if (Math.abs(first.writtenBeats - second.writtenBeats) > DURATION_EPS) {
    return failWith(input.performanceMarks, [
      {
        code: "TREMOLO_DURATION_INCOMPATIBLE",
        message: "Between-event tremolo endpoints must share the same duration",
      },
    ]);
  }

  if (first.measureIndex !== second.measureIndex) {
    return failWith(input.performanceMarks, [
      {
        code: "TREMOLO_MEASURE_CONFLICT",
        message: "Between-event tremolo endpoints must share a measure",
      },
    ]);
  }

  // Reject if a between-tremolo already spans this exact endpoint pair
  // (irrespective of strokes — one canonical mark per ordered pair).
  const firstKey = targetKey(first.target);
  const secondKey = targetKey(second.target);
  for (const mark of Object.values(input.performanceMarks.tremolos)) {
    if (mark.mark !== "betweenTremolo") continue;
    const existingFirst = targetKey(mark.firstTarget);
    const existingSecond = targetKey(mark.secondTarget);
    if (existingFirst === firstKey && existingSecond === secondKey) {
      return {
        performanceMarks: input.performanceMarks,
        changedTremoloIds: [],
        diagnostics: [
          {
            code: "TREMOLO_DUPLICATE",
            markId: String(mark.id),
            message: "Between-event tremolo already exists on these events",
          },
        ],
        changed: false,
        selectedTremoloId: String(mark.id),
      };
    }
  }

  const id = buildStableBetweenTremoloId(
    first.instrumentId,
    first.voiceId,
    first.target,
    second.target,
    input.strokes
  );
  if (input.performanceMarks.tremolos[String(id)]) {
    return {
      performanceMarks: input.performanceMarks,
      changedTremoloIds: [],
      diagnostics: [
        {
          code: "TREMOLO_DUPLICATE",
          markId: String(id),
          message: "Between-event tremolo already exists on these events",
        },
      ],
      changed: false,
      selectedTremoloId: String(id),
    };
  }

  const mark: BetweenEventTremolo = {
    mark: "betweenTremolo",
    id,
    instrumentId: asInstrumentId(first.instrumentId),
    voiceId: asVoiceId(first.voiceId),
    firstTarget: normalizeArticulationTarget(first.target),
    secondTarget: normalizeArticulationTarget(second.target),
    strokes: input.strokes,
    origin: "explicit",
  };

  const next = clonePerformanceMarkState(input.performanceMarks);
  next.tremolos[String(id)] = mark;
  return {
    performanceMarks: next,
    changedTremoloIds: [String(id)],
    diagnostics: resolveDiagnostics,
    changed: true,
    selectedTremoloId: String(id),
  };
}

export function removeBetweenEventTremolo(
  input: RemoveBetweenEventTremoloInput
): TremoloCommandResult {
  const id = input.tremoloId ? String(input.tremoloId) : null;
  if (id) {
    const mark = input.performanceMarks.tremolos[id];
    if (!mark || mark.mark !== "betweenTremolo") {
      return emptyResult(input.performanceMarks);
    }
    const next = clonePerformanceMarkState(input.performanceMarks);
    delete next.tremolos[id];
    return {
      performanceMarks: next,
      changedTremoloIds: [id],
      diagnostics: [],
      changed: true,
      selectedTremoloId: null,
    };
  }

  const noteIds = input.noteIds ?? [];
  if (noteIds.length === 0) return emptyResult(input.performanceMarks);
  const selected = new Set(noteIds.map(String));
  const removed: string[] = [];
  const next = clonePerformanceMarkState(input.performanceMarks);
  for (const [markId, mark] of Object.entries(next.tremolos)) {
    if (mark.mark !== "betweenTremolo") continue;
    if (!markIntersectsNoteIds(mark, selected)) continue;
    delete next.tremolos[markId];
    removed.push(markId);
  }
  if (removed.length === 0) return emptyResult(input.performanceMarks);
  return {
    performanceMarks: next,
    changedTremoloIds: removed,
    diagnostics: [],
    changed: true,
    selectedTremoloId: null,
  };
}

export function setBetweenEventTremoloStrokes(
  input: SetBetweenEventTremoloStrokesInput
): TremoloCommandResult {
  if (!isSupportedTremoloStrokes(input.strokes)) {
    return failWith(input.performanceMarks, [
      {
        code: "TREMOLO_STROKES_INVALID",
        message: `Unsupported tremolo strokes: ${String(input.strokes)}`,
      },
    ]);
  }
  const targetMark = resolveBetweenTremoloTarget(input);
  if (!targetMark) return emptyResult(input.performanceMarks);
  if (targetMark.strokes === input.strokes) {
    return {
      performanceMarks: input.performanceMarks,
      changedTremoloIds: [],
      diagnostics: [],
      changed: false,
      selectedTremoloId: String(targetMark.id),
    };
  }

  const nextId = buildStableBetweenTremoloId(
    targetMark.instrumentId,
    targetMark.voiceId,
    targetMark.firstTarget,
    targetMark.secondTarget,
    input.strokes
  );
  const next = clonePerformanceMarkState(input.performanceMarks);
  delete next.tremolos[String(targetMark.id)];
  next.tremolos[String(nextId)] = {
    ...targetMark,
    id: nextId,
    strokes: input.strokes,
  };
  return {
    performanceMarks: next,
    changedTremoloIds: [String(targetMark.id), String(nextId)],
    diagnostics: [],
    changed: true,
    selectedTremoloId: String(nextId),
  };
}

export function emptyTremoloCommandResult(
  state?: PerformanceMarkState
): TremoloCommandResult {
  return emptyResult(
    state ?? {
      pedals: {},
      ottavas: {},
      tremolos: {},
      arpeggios: {},
      glissandos: {},
    }
  );
}

/**
 * Remove tremolos whose targets include any deleted note.
 * Single-event: remove when any target note is deleted.
 * Between-event: remove when either endpoint note is deleted.
 */
export function normalizeTremolosAfterNoteDeletion(
  performanceMarks: PerformanceMarkState,
  deletedNoteIds: readonly string[]
): PerformanceMarkState {
  if (deletedNoteIds.length === 0) return performanceMarks;
  const deleted = new Set(deletedNoteIds.map(String));
  let changed = false;
  const next = clonePerformanceMarkState(performanceMarks);
  for (const [markId, mark] of Object.entries(next.tremolos)) {
    if (mark.mark === "singleTremolo") {
      const covered = pitchedEventTargetNoteIds(mark.target);
      if (covered.some((id) => deleted.has(id))) {
        delete next.tremolos[markId];
        changed = true;
      }
      continue;
    }
    const covered = [
      ...pitchedEventTargetNoteIds(mark.firstTarget),
      ...pitchedEventTargetNoteIds(mark.secondTarget),
    ];
    if (covered.some((id) => deleted.has(id))) {
      delete next.tremolos[markId];
      changed = true;
    }
  }
  return changed ? next : performanceMarks;
}
