/**
 * Phase 2F.6F — Pure explicit glissando / portamento notation commands.
 * Never mutates pitch, onset, duration, staff, voice, MIDI, playback, or routing.
 * Never generates intermediate pitches.
 */

import type { Note, Tracks, TrackFamily } from "@/types/music";
import type { NoteRoutingState } from "@/types/noteRouting";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import { asInstrumentId, asNoteId, asVoiceId } from "@/types/orchestralScore";
import { resolveCanonicalInstrumentId } from "@/lib/instrumentRegistry/canonicalInstruments";
import { buildStableGlissandoId } from "@/lib/notation/performance/performanceMarkIds";
import { resolveDocumentPedalInstrumentId } from "@/lib/notation/performance/pedalCapability";
import type {
  NotationVoiceDefinition,
  VoiceRoutingState,
} from "@/lib/notation/voices/types";
import { resolveNoteVoice } from "@/lib/notation/voices/resolveNoteVoice";
import {
  clonePerformanceMarkState,
  isSupportedGlissandoKind,
  isSupportedGlissandoLineStyle,
  isSupportedGlissandoText,
  type GlissandoKind,
  type GlissandoLineStyle,
  type GlissandoRelation,
  type GlissandoText,
  type PerformanceMarkDiagnostic,
  type PerformanceMarkState,
} from "@/types/performanceMarks";

const TIME_EPS = 1e-6;

const TRACK_FAMILIES: TrackFamily[] = [
  "strings",
  "woodwinds",
  "brass",
  "percussion",
];

export type GlissandoCommandResult = {
  performanceMarks: PerformanceMarkState;
  changedGlissandoIds: string[];
  diagnostics: PerformanceMarkDiagnostic[];
  changed: boolean;
  selectedGlissandoId: string | null;
};

type ResolvedGlissandoNote = {
  note: Note;
  instrumentId: string;
  voiceId: string;
};

export type CreateGlissandoRelationInput = {
  noteIds: readonly string[];
  kind: GlissandoKind;
  lineStyle?: GlissandoLineStyle;
  text?: GlissandoText;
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
};

export type RemoveGlissandoRelationInput = {
  glissandoId?: string | null;
  noteIds?: readonly string[];
  performanceMarks: PerformanceMarkState;
};

export type SetGlissandoKindInput = {
  kind: GlissandoKind;
  performanceMarks: PerformanceMarkState;
  glissandoId?: string | null;
  noteIds?: readonly string[];
};

export type SetGlissandoLineStyleInput = {
  lineStyle: GlissandoLineStyle;
  performanceMarks: PerformanceMarkState;
  glissandoId?: string | null;
  noteIds?: readonly string[];
};

export type SetGlissandoTextInput = {
  text: GlissandoText;
  performanceMarks: PerformanceMarkState;
  glissandoId?: string | null;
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

function defaultLineStyleForKind(kind: GlissandoKind): GlissandoLineStyle {
  return kind === "portamento" ? "straight" : "wavy";
}

function defaultTextForKind(kind: GlissandoKind): GlissandoText {
  return kind === "portamento" ? "port." : "gliss.";
}

function endpointKey(fromNoteId: string, toNoteId: string): string {
  return `${fromNoteId}->${toNoteId}`;
}

function emptyResult(state: PerformanceMarkState): GlissandoCommandResult {
  return {
    performanceMarks: state,
    changedGlissandoIds: [],
    diagnostics: [],
    changed: false,
    selectedGlissandoId: null,
  };
}

function failWith(
  state: PerformanceMarkState,
  diagnostics: PerformanceMarkDiagnostic[]
): GlissandoCommandResult {
  return {
    performanceMarks: state,
    changedGlissandoIds: [],
    diagnostics,
    changed: false,
    selectedGlissandoId: null,
  };
}

function buildGlissandoMark(input: {
  instrumentId: string;
  voiceId: string;
  fromNoteId: string;
  toNoteId: string;
  kind: GlissandoKind;
  lineStyle: GlissandoLineStyle;
  text: GlissandoText;
}): GlissandoRelation {
  const id = buildStableGlissandoId(
    input.instrumentId,
    input.fromNoteId,
    input.toNoteId,
    input.kind,
    input.lineStyle
  );
  return {
    mark: "glissando",
    id,
    instrumentId: asInstrumentId(input.instrumentId),
    voiceId: asVoiceId(input.voiceId),
    fromNoteId: asNoteId(input.fromNoteId),
    toNoteId: asNoteId(input.toNoteId),
    kind: input.kind,
    lineStyle: input.lineStyle,
    text: input.text,
    origin: "explicit",
  };
}

function replaceGlissandoMark(
  performanceMarks: PerformanceMarkState,
  previous: GlissandoRelation,
  next: GlissandoRelation
): GlissandoCommandResult {
  if (String(previous.id) === String(next.id)) {
    const state = clonePerformanceMarkState(performanceMarks);
    state.glissandos[String(next.id)] = next;
    const changed =
      previous.kind !== next.kind ||
      previous.lineStyle !== next.lineStyle ||
      previous.text !== next.text;
    return {
      performanceMarks: state,
      changedGlissandoIds: changed ? [String(next.id)] : [],
      diagnostics: [],
      changed,
      selectedGlissandoId: String(next.id),
    };
  }
  const state = clonePerformanceMarkState(performanceMarks);
  delete state.glissandos[String(previous.id)];
  state.glissandos[String(next.id)] = next;
  return {
    performanceMarks: state,
    changedGlissandoIds: [String(previous.id), String(next.id)],
    diagnostics: [],
    changed: true,
    selectedGlissandoId: String(next.id),
  };
}

function findDuplicateByEndpoints(
  performanceMarks: PerformanceMarkState,
  fromNoteId: string,
  toNoteId: string
): GlissandoRelation | null {
  const key = endpointKey(fromNoteId, toNoteId);
  for (const mark of Object.values(performanceMarks.glissandos)) {
    if (endpointKey(String(mark.fromNoteId), String(mark.toNoteId)) === key) {
      return mark;
    }
  }
  return null;
}

function markIntersectsNoteIds(
  mark: GlissandoRelation,
  noteIds: ReadonlySet<string>
): boolean {
  return (
    noteIds.has(String(mark.fromNoteId)) || noteIds.has(String(mark.toNoteId))
  );
}

function resolveGlissandoTarget(
  performanceMarks: PerformanceMarkState,
  glissandoId?: string | null,
  noteIds?: readonly string[]
): GlissandoRelation | null {
  if (glissandoId) {
    const mark = performanceMarks.glissandos[String(glissandoId)];
    return mark ?? null;
  }
  const ids = noteIds ?? [];
  if (ids.length === 0) return null;
  return findGlissandoForSelection(performanceMarks, ids);
}

/**
 * Resolve ordered from/to endpoints from a note selection by time.
 */
export function resolveGlissandoEndpointsFromSelection(input: {
  noteIds: readonly string[];
  instrumentId: string;
  tracks: Tracks;
  noteRouting: NoteRoutingState;
  voiceRouting: VoiceRoutingState;
  voiceDefinitions: readonly NotationVoiceDefinition[];
  document?: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "staffTrackMappings" | "timeline"
  > | null;
}): {
  fromNoteId: string | null;
  toNoteId: string | null;
  instrumentId: string;
  voiceId: string | null;
  diagnostics: PerformanceMarkDiagnostic[];
} {
  void input.noteRouting;
  const diagnostics: PerformanceMarkDiagnostic[] = [];
  const uniqueIds = [...new Set(input.noteIds.map(String))];
  const canonical = canonicalInstrumentIdFor(input.document, input.instrumentId);

  if (uniqueIds.length !== 2) {
    diagnostics.push({
      code: "GLISSANDO_REQUIRES_TWO_NOTES",
      message: "Glissando requires exactly two pitched notes",
    });
    return {
      fromNoteId: null,
      toNoteId: null,
      instrumentId: canonical,
      voiceId: null,
      diagnostics,
    };
  }

  const resolved: ResolvedGlissandoNote[] = [];
  for (const noteId of uniqueIds) {
    const note = findNoteInTracks(input.tracks, noteId);
    if (!note) {
      diagnostics.push({
        code: "GLISSANDO_ENDPOINT_MISSING",
        noteId,
        message: `Note ${noteId} was not found`,
      });
      continue;
    }
    if (note.velocity <= 0) {
      diagnostics.push({
        code: "GLISSANDO_REQUIRES_TWO_NOTES",
        noteId,
        message: `Note ${noteId} is a rest and cannot take a glissando`,
      });
      continue;
    }
    if (!noteBelongsToInstrument(note, input.instrumentId, canonical)) {
      diagnostics.push({
        code: "GLISSANDO_INSTRUMENT_MISMATCH",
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
        code: "GLISSANDO_ENDPOINT_MISSING",
        noteId,
        message: `Could not resolve voice for note ${noteId}`,
      });
      continue;
    }
    resolved.push({
      note,
      instrumentId: canonical,
      voiceId: String(voice.voice.id),
    });
  }

  if (resolved.length !== 2) {
    if (!diagnostics.some((d) => d.code === "GLISSANDO_REQUIRES_TWO_NOTES")) {
      diagnostics.push({
        code: "GLISSANDO_REQUIRES_TWO_NOTES",
        message: "Glissando requires exactly two pitched notes",
      });
    }
    return {
      fromNoteId: null,
      toNoteId: null,
      instrumentId: canonical,
      voiceId: null,
      diagnostics,
    };
  }

  const [a, b] = resolved;
  if (a!.voiceId !== b!.voiceId) {
    diagnostics.push({
      code: "GLISSANDO_VOICE_MISMATCH",
      message: "Glissando endpoints must share the same voice",
    });
    return {
      fromNoteId: null,
      toNoteId: null,
      instrumentId: canonical,
      voiceId: null,
      diagnostics,
    };
  }

  if (a!.note.pitch === b!.note.pitch) {
    diagnostics.push({
      code: "GLISSANDO_PITCH_CONFLICT",
      message: "Glissando endpoints must have different pitch",
    });
    return {
      fromNoteId: null,
      toNoteId: null,
      instrumentId: canonical,
      voiceId: null,
      diagnostics,
    };
  }

  const sorted =
    a!.note.time + TIME_EPS < b!.note.time
      ? [a!, b!]
      : b!.note.time + TIME_EPS < a!.note.time
        ? [b!, a!]
        : null;

  if (!sorted) {
    diagnostics.push({
      code: "GLISSANDO_ORDER_INVALID",
      message: "Glissando source must strictly precede target by time",
    });
    return {
      fromNoteId: null,
      toNoteId: null,
      instrumentId: canonical,
      voiceId: null,
      diagnostics,
    };
  }

  return {
    fromNoteId: sorted[0]!.note.id,
    toNoteId: sorted[1]!.note.id,
    instrumentId: canonical,
    voiceId: sorted[0]!.voiceId,
    diagnostics,
  };
}

export function findGlissandoForSelection(
  performanceMarks: PerformanceMarkState,
  noteIds: readonly string[]
): GlissandoRelation | null {
  if (noteIds.length === 0) return null;
  const selected = new Set(noteIds.map(String));
  for (const mark of Object.values(performanceMarks.glissandos)) {
    const from = String(mark.fromNoteId);
    const to = String(mark.toNoteId);
    if (selected.has(from) && selected.has(to)) return mark;
    if (selected.has(from) || selected.has(to)) return mark;
  }
  return null;
}

export function createGlissandoRelation(
  input: CreateGlissandoRelationInput
): GlissandoCommandResult {
  if (!isSupportedGlissandoKind(input.kind)) {
    return failWith(input.performanceMarks, [
      {
        code: "GLISSANDO_ORDER_INVALID",
        message: `Unsupported glissando kind: ${String(input.kind)}`,
      },
    ]);
  }

  const lineStyle =
    input.lineStyle ?? defaultLineStyleForKind(input.kind);
  if (!isSupportedGlissandoLineStyle(lineStyle)) {
    return failWith(input.performanceMarks, [
      {
        code: "GLISSANDO_ORDER_INVALID",
        message: `Unsupported glissando line style: ${String(lineStyle)}`,
      },
    ]);
  }

  const text = input.text ?? defaultTextForKind(input.kind);
  if (!isSupportedGlissandoText(text)) {
    return failWith(input.performanceMarks, [
      {
        code: "GLISSANDO_ORDER_INVALID",
        message: `Unsupported glissando text: ${String(text)}`,
      },
    ]);
  }

  const resolved = resolveGlissandoEndpointsFromSelection({
    noteIds: input.noteIds,
    instrumentId: input.instrumentId,
    tracks: input.tracks,
    noteRouting: input.noteRouting,
    voiceRouting: input.voiceRouting,
    voiceDefinitions: input.voiceDefinitions,
    document: input.document,
  });

  if (!resolved.fromNoteId || !resolved.toNoteId || !resolved.voiceId) {
    return failWith(input.performanceMarks, resolved.diagnostics);
  }

  const duplicate = findDuplicateByEndpoints(
    input.performanceMarks,
    resolved.fromNoteId,
    resolved.toNoteId
  );
  if (duplicate) {
    return {
      performanceMarks: input.performanceMarks,
      changedGlissandoIds: [],
      diagnostics: [
        {
          code: "GLISSANDO_ORDER_INVALID",
          markId: String(duplicate.id),
          message: "Glissando already exists between these endpoints",
        },
        ...resolved.diagnostics,
      ],
      changed: false,
      selectedGlissandoId: String(duplicate.id),
    };
  }

  const mark = buildGlissandoMark({
    instrumentId: resolved.instrumentId,
    voiceId: resolved.voiceId,
    fromNoteId: resolved.fromNoteId,
    toNoteId: resolved.toNoteId,
    kind: input.kind,
    lineStyle,
    text,
  });

  if (input.performanceMarks.glissandos[String(mark.id)]) {
    return {
      performanceMarks: input.performanceMarks,
      changedGlissandoIds: [],
      diagnostics: [
        {
          code: "GLISSANDO_ORDER_INVALID",
          markId: String(mark.id),
          message: "Glissando already exists between these endpoints",
        },
      ],
      changed: false,
      selectedGlissandoId: String(mark.id),
    };
  }

  const next = clonePerformanceMarkState(input.performanceMarks);
  next.glissandos[String(mark.id)] = mark;
  return {
    performanceMarks: next,
    changedGlissandoIds: [String(mark.id)],
    diagnostics: resolved.diagnostics,
    changed: true,
    selectedGlissandoId: String(mark.id),
  };
}

export function removeGlissandoRelation(
  input: RemoveGlissandoRelationInput
): GlissandoCommandResult {
  const id = input.glissandoId ? String(input.glissandoId) : null;
  if (id) {
    const mark = input.performanceMarks.glissandos[id];
    if (!mark) return emptyResult(input.performanceMarks);
    const next = clonePerformanceMarkState(input.performanceMarks);
    delete next.glissandos[id];
    return {
      performanceMarks: next,
      changedGlissandoIds: [id],
      diagnostics: [],
      changed: true,
      selectedGlissandoId: null,
    };
  }

  const noteIds = input.noteIds ?? [];
  if (noteIds.length === 0) return emptyResult(input.performanceMarks);
  const selected = new Set(noteIds.map(String));
  const removed: string[] = [];
  const next = clonePerformanceMarkState(input.performanceMarks);
  for (const [markId, mark] of Object.entries(next.glissandos)) {
    if (!markIntersectsNoteIds(mark, selected)) continue;
    delete next.glissandos[markId];
    removed.push(markId);
  }
  if (removed.length === 0) return emptyResult(input.performanceMarks);
  return {
    performanceMarks: next,
    changedGlissandoIds: removed,
    diagnostics: [],
    changed: true,
    selectedGlissandoId: null,
  };
}

export function setGlissandoKind(
  input: SetGlissandoKindInput
): GlissandoCommandResult {
  if (!isSupportedGlissandoKind(input.kind)) {
    return failWith(input.performanceMarks, [
      {
        code: "GLISSANDO_ORDER_INVALID",
        message: `Unsupported glissando kind: ${String(input.kind)}`,
      },
    ]);
  }
  const targetMark = resolveGlissandoTarget(
    input.performanceMarks,
    input.glissandoId,
    input.noteIds
  );
  if (!targetMark) return emptyResult(input.performanceMarks);
  if (targetMark.kind === input.kind) {
    return {
      performanceMarks: input.performanceMarks,
      changedGlissandoIds: [],
      diagnostics: [],
      changed: false,
      selectedGlissandoId: String(targetMark.id),
    };
  }

  let text = targetMark.text;
  if (
    (targetMark.kind === "glissando" && text === "gliss.") ||
    (targetMark.kind === "portamento" && text === "port.")
  ) {
    text = defaultTextForKind(input.kind);
  }

  const nextMark = buildGlissandoMark({
    instrumentId: String(targetMark.instrumentId),
    voiceId: String(targetMark.voiceId ?? ""),
    fromNoteId: String(targetMark.fromNoteId),
    toNoteId: String(targetMark.toNoteId),
    kind: input.kind,
    lineStyle: targetMark.lineStyle,
    text,
  });
  return replaceGlissandoMark(input.performanceMarks, targetMark, nextMark);
}

export function setGlissandoLineStyle(
  input: SetGlissandoLineStyleInput
): GlissandoCommandResult {
  if (!isSupportedGlissandoLineStyle(input.lineStyle)) {
    return failWith(input.performanceMarks, [
      {
        code: "GLISSANDO_ORDER_INVALID",
        message: `Unsupported glissando line style: ${String(input.lineStyle)}`,
      },
    ]);
  }
  const targetMark = resolveGlissandoTarget(
    input.performanceMarks,
    input.glissandoId,
    input.noteIds
  );
  if (!targetMark) return emptyResult(input.performanceMarks);
  if (targetMark.lineStyle === input.lineStyle) {
    return {
      performanceMarks: input.performanceMarks,
      changedGlissandoIds: [],
      diagnostics: [],
      changed: false,
      selectedGlissandoId: String(targetMark.id),
    };
  }
  const nextMark = buildGlissandoMark({
    instrumentId: String(targetMark.instrumentId),
    voiceId: String(targetMark.voiceId ?? ""),
    fromNoteId: String(targetMark.fromNoteId),
    toNoteId: String(targetMark.toNoteId),
    kind: targetMark.kind,
    lineStyle: input.lineStyle,
    text: targetMark.text,
  });
  return replaceGlissandoMark(input.performanceMarks, targetMark, nextMark);
}

export function setGlissandoText(
  input: SetGlissandoTextInput
): GlissandoCommandResult {
  if (!isSupportedGlissandoText(input.text)) {
    return failWith(input.performanceMarks, [
      {
        code: "GLISSANDO_ORDER_INVALID",
        message: `Unsupported glissando text: ${String(input.text)}`,
      },
    ]);
  }
  const targetMark = resolveGlissandoTarget(
    input.performanceMarks,
    input.glissandoId,
    input.noteIds
  );
  if (!targetMark) return emptyResult(input.performanceMarks);
  if (targetMark.text === input.text) {
    return {
      performanceMarks: input.performanceMarks,
      changedGlissandoIds: [],
      diagnostics: [],
      changed: false,
      selectedGlissandoId: String(targetMark.id),
    };
  }
  const nextMark = buildGlissandoMark({
    instrumentId: String(targetMark.instrumentId),
    voiceId: String(targetMark.voiceId ?? ""),
    fromNoteId: String(targetMark.fromNoteId),
    toNoteId: String(targetMark.toNoteId),
    kind: targetMark.kind,
    lineStyle: targetMark.lineStyle,
    text: input.text,
  });
  return replaceGlissandoMark(input.performanceMarks, targetMark, nextMark);
}

export function normalizeGlissandosAfterNoteDeletion(
  performanceMarks: PerformanceMarkState,
  deletedNoteIds: readonly string[]
): PerformanceMarkState {
  if (deletedNoteIds.length === 0) return performanceMarks;
  const deleted = new Set(deletedNoteIds.map(String));
  const next = clonePerformanceMarkState(performanceMarks);
  for (const [markId, mark] of Object.entries(next.glissandos)) {
    if (
      deleted.has(String(mark.fromNoteId)) ||
      deleted.has(String(mark.toNoteId))
    ) {
      delete next.glissandos[markId];
    }
  }
  return next;
}

export function emptyGlissandoCommandResult(
  state?: PerformanceMarkState
): GlissandoCommandResult {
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
