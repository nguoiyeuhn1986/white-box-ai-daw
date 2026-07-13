/**
 * Phase 2F.6E — Pure explicit arpeggio / rolled-chord notation commands.
 * Never mutates pitch, duration, velocity, MIDI, playback, tracks, or routing.
 */

import type { Note, Tracks, TrackFamily } from "@/types/music";
import type { NoteRoutingState } from "@/types/noteRouting";
import type {
  InstrumentId,
  OrchestralScoreDocument,
  StaffId,
} from "@/types/orchestralScore";
import { asInstrumentId } from "@/types/orchestralScore";
import { resolveCanonicalInstrumentId } from "@/lib/instrumentRegistry/canonicalInstruments";
import { resolveLegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";
import { buildStableArpeggioId } from "@/lib/notation/performance/performanceMarkIds";
import { resolveDocumentPedalInstrumentId } from "@/lib/notation/performance/pedalCapability";
import { resolveStaffForNote } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { TWO_STAFF_TEMPLATE_KEYS } from "@/lib/orchestralScore/templates/instrumentStaffTemplates";
import type {
  NotationVoiceDefinition,
  VoiceRoutingState,
} from "@/lib/notation/voices/types";
import { resolveNoteVoice } from "@/lib/notation/voices/resolveNoteVoice";
import {
  clonePerformanceMarkState,
  isSupportedArpeggioDirection,
  isSupportedArpeggioStyle,
  normalizeArpeggioNoteIds,
  type ArpeggioDirection,
  type ArpeggioMark,
  type ArpeggioStyle,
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

export type ArpeggioCommandResult = {
  performanceMarks: PerformanceMarkState;
  changedArpeggioIds: string[];
  diagnostics: PerformanceMarkDiagnostic[];
  changed: boolean;
  selectedArpeggioId: string | null;
};

type ResolvedArpeggioNote = {
  note: Note;
  instrumentId: string;
  staffId: StaffId | undefined;
  voiceId: string;
};

export type AddArpeggioMarkInput = {
  noteIds: readonly string[];
  style: ArpeggioStyle;
  direction?: ArpeggioDirection;
  spansStaves?: boolean;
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

export type RemoveArpeggioMarkInput = {
  noteIds?: readonly string[];
  arpeggioId?: string | null;
  performanceMarks: PerformanceMarkState;
};

export type SetArpeggioDirectionInput = {
  direction: ArpeggioDirection;
  performanceMarks: PerformanceMarkState;
  arpeggioId?: string | null;
  noteIds?: readonly string[];
};

export type SetArpeggioStyleInput = {
  style: ArpeggioStyle;
  performanceMarks: PerformanceMarkState;
  arpeggioId?: string | null;
  noteIds?: readonly string[];
};

export type SetArpeggioSpansStavesInput = {
  spansStaves: boolean;
  performanceMarks: PerformanceMarkState;
  arpeggioId?: string | null;
  noteIds?: readonly string[];
  document?: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "staffTrackMappings" | "timeline"
  > | null;
  tracks?: Tracks;
  noteRouting?: NoteRoutingState;
  instrumentId?: string;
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

function findInstrumentDefinition(
  document: Pick<OrchestralScoreDocument, "instruments" | "staves"> | null | undefined,
  instrumentId: string
) {
  if (!document) return null;
  const canonical = resolveCanonicalInstrumentId(instrumentId);
  return (
    document.instruments.find(
      (entry) =>
        String(entry.id) === instrumentId ||
        String(entry.id) === canonical ||
        entry.templateKey === instrumentId ||
        entry.templateKey === canonical
    ) ?? null
  );
}

function isPairedPartInstrument(
  document: Pick<OrchestralScoreDocument, "instruments" | "staves"> | null | undefined,
  instrumentId: string
): boolean {
  if (!document) {
    const canonical = resolveCanonicalInstrumentId(instrumentId);
    return (
      TWO_STAFF_TEMPLATE_KEYS.has(instrumentId) ||
      TWO_STAFF_TEMPLATE_KEYS.has(canonical)
    );
  }
  const instrument = findInstrumentDefinition(document, instrumentId);
  if (!instrument) return false;
  if (TWO_STAFF_TEMPLATE_KEYS.has(instrument.templateKey)) return true;
  const staffCount = document.staves.filter(
    (staff) => String(staff.instrumentId) === String(instrument.id)
  ).length;
  if (staffCount >= 2) return true;
  return resolveLegacyPartStaffLayout({
    activeInstrument: instrumentId,
    orchestralDocument: document as OrchestralScoreDocument,
  }).isPaired;
}

function targetKey(noteIds: readonly string[]): string {
  return normalizeArpeggioNoteIds(noteIds).join(",");
}

function emptyResult(state: PerformanceMarkState): ArpeggioCommandResult {
  return {
    performanceMarks: state,
    changedArpeggioIds: [],
    diagnostics: [],
    changed: false,
    selectedArpeggioId: null,
  };
}

function failWith(
  state: PerformanceMarkState,
  diagnostics: PerformanceMarkDiagnostic[]
): ArpeggioCommandResult {
  return {
    performanceMarks: state,
    changedArpeggioIds: [],
    diagnostics,
    changed: false,
    selectedArpeggioId: null,
  };
}

function resolveStaffForResolvedNote(
  note: Note,
  document:
    | Pick<OrchestralScoreDocument, "instruments" | "staves" | "staffTrackMappings">
    | null
    | undefined,
  noteRouting: NoteRoutingState
): StaffId | undefined {
  if (!document) return undefined;
  return resolveStaffForNote(note, document, noteRouting);
}

/**
 * Resolve a chord target from the current note selection.
 * Requires ≥2 pitched notes on one instrument with a shared onset.
 */
export function resolveArpeggioTargetFromSelection(input: {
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
  measureBeats?: number;
}): {
  targetNoteIds: string[];
  instrumentId: string;
  spansStavesSuggested: boolean;
  diagnostics: PerformanceMarkDiagnostic[];
} {
  void input.measureBeats;
  const diagnostics: PerformanceMarkDiagnostic[] = [];
  const uniqueIds = [...new Set(input.noteIds.map(String))];
  const canonical = canonicalInstrumentIdFor(input.document, input.instrumentId);

  if (uniqueIds.length < 2) {
    diagnostics.push({
      code: "ARPEGGIO_TOO_FEW_NOTES",
      message: "Arpeggio requires at least two pitched notes",
    });
    return {
      targetNoteIds: [],
      instrumentId: canonical,
      spansStavesSuggested: false,
      diagnostics,
    };
  }

  const resolved: ResolvedArpeggioNote[] = [];
  for (const noteId of uniqueIds) {
    const note = findNoteInTracks(input.tracks, noteId);
    if (!note) {
      diagnostics.push({
        code: "ARPEGGIO_TARGET_INVALID",
        noteId,
        message: `Note ${noteId} was not found`,
      });
      continue;
    }
    if (note.velocity <= 0) {
      diagnostics.push({
        code: "ARPEGGIO_TARGET_INVALID",
        noteId,
        message: `Note ${noteId} is a rest and cannot take an arpeggio`,
      });
      continue;
    }
    if (!noteBelongsToInstrument(note, input.instrumentId, canonical)) {
      diagnostics.push({
        code: "ARPEGGIO_INSTRUMENT_MISMATCH",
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
        code: "ARPEGGIO_TARGET_INVALID",
        noteId,
        message: `Could not resolve voice for note ${noteId}`,
      });
      continue;
    }
    resolved.push({
      note,
      instrumentId: canonical,
      staffId: resolveStaffForResolvedNote(
        note,
        input.document,
        input.noteRouting
      ),
      voiceId: String(voice.voice.id),
    });
  }

  if (resolved.length < 2) {
    if (!diagnostics.some((d) => d.code === "ARPEGGIO_TOO_FEW_NOTES")) {
      diagnostics.push({
        code: "ARPEGGIO_TOO_FEW_NOTES",
        message: "Arpeggio requires at least two pitched notes",
      });
    }
    return {
      targetNoteIds: [],
      instrumentId: canonical,
      spansStavesSuggested: false,
      diagnostics,
    };
  }

  const onsetGroups = new Map<string, ResolvedArpeggioNote[]>();
  for (const entry of resolved) {
    const key = entry.note.time.toFixed(6);
    const bucket = onsetGroups.get(key) ?? [];
    bucket.push(entry);
    onsetGroups.set(key, bucket);
  }

  if (onsetGroups.size > 1) {
    diagnostics.push({
      code: "ARPEGGIO_ONSET_MISMATCH",
      message: "Arpeggio targets must share one simultaneous onset",
    });
    diagnostics.push({
      code: "ARPEGGIO_VOICE_AMBIGUOUS",
      message: "Selection spans multiple onsets and cannot form one arpeggio",
    });
    return {
      targetNoteIds: [],
      instrumentId: canonical,
      spansStavesSuggested: false,
      diagnostics,
    };
  }

  const bucket = [...onsetGroups.values()][0]!;
  const sorted = [...bucket].sort((a, b) =>
    String(a.note.id).localeCompare(String(b.note.id))
  );
  const targetNoteIds = normalizeArpeggioNoteIds(
    sorted.map((entry) => entry.note.id)
  ).map(String);
  const staffIds = new Set(
    sorted
      .map((entry) => entry.staffId)
      .filter((staffId): staffId is StaffId => staffId != null)
      .map(String)
  );
  const paired = isPairedPartInstrument(input.document, canonical);
  const spansStavesSuggested = paired && staffIds.size >= 2;

  return {
    targetNoteIds,
    instrumentId: canonical,
    spansStavesSuggested,
    diagnostics,
  };
}

export function findArpeggioForSelection(
  performanceMarks: PerformanceMarkState,
  noteIds: readonly string[]
): ArpeggioMark | null {
  if (noteIds.length === 0) return null;
  const selected = new Set(noteIds.map(String));
  for (const mark of Object.values(performanceMarks.arpeggios)) {
    const covered = mark.targetNoteIds.map(String);
    if (covered.every((id) => selected.has(id))) return mark;
    if (covered.some((id) => selected.has(id))) return mark;
  }
  return null;
}

function findDuplicateArpeggio(
  performanceMarks: PerformanceMarkState,
  targetNoteIds: readonly string[]
): ArpeggioMark | null {
  const key = targetKey(targetNoteIds);
  for (const mark of Object.values(performanceMarks.arpeggios)) {
    if (targetKey(mark.targetNoteIds) === key) return mark;
  }
  return null;
}

function resolveArpeggioTarget(
  performanceMarks: PerformanceMarkState,
  arpeggioId?: string | null,
  noteIds?: readonly string[]
): ArpeggioMark | null {
  if (arpeggioId) {
    const mark = performanceMarks.arpeggios[String(arpeggioId)];
    return mark ?? null;
  }
  const ids = noteIds ?? [];
  if (ids.length === 0) return null;
  return findArpeggioForSelection(performanceMarks, ids);
}

function markIntersectsNoteIds(
  mark: ArpeggioMark,
  noteIds: ReadonlySet<string>
): boolean {
  return mark.targetNoteIds.some((id) => noteIds.has(String(id)));
}

function buildArpeggioMark(
  instrumentId: string,
  targetNoteIds: readonly string[],
  direction: ArpeggioDirection,
  style: ArpeggioStyle,
  spansStaves: boolean
): ArpeggioMark {
  const normalized = normalizeArpeggioNoteIds(targetNoteIds);
  const id = buildStableArpeggioId(
    instrumentId,
    normalized,
    direction,
    style,
    spansStaves
  );
  return {
    mark: "arpeggio",
    id,
    instrumentId: asInstrumentId(instrumentId),
    targetNoteIds: normalized,
    direction,
    style,
    spansStaves,
    origin: "explicit",
  };
}

function replaceArpeggioMark(
  performanceMarks: PerformanceMarkState,
  previous: ArpeggioMark,
  next: ArpeggioMark
): ArpeggioCommandResult {
  if (String(previous.id) === String(next.id)) {
    return {
      performanceMarks,
      changedArpeggioIds: [],
      diagnostics: [],
      changed: false,
      selectedArpeggioId: String(next.id),
    };
  }
  const state = clonePerformanceMarkState(performanceMarks);
  delete state.arpeggios[String(previous.id)];
  state.arpeggios[String(next.id)] = next;
  return {
    performanceMarks: state,
    changedArpeggioIds: [String(previous.id), String(next.id)],
    diagnostics: [],
    changed: true,
    selectedArpeggioId: String(next.id),
  };
}

export function addArpeggioMark(
  input: AddArpeggioMarkInput
): ArpeggioCommandResult {
  if (!isSupportedArpeggioStyle(input.style)) {
    return failWith(input.performanceMarks, [
      {
        code: "ARPEGGIO_TARGET_INVALID",
        message: `Unsupported arpeggio style: ${String(input.style)}`,
      },
    ]);
  }
  const direction = input.direction ?? "none";
  if (!isSupportedArpeggioDirection(direction)) {
    return failWith(input.performanceMarks, [
      {
        code: "ARPEGGIO_TARGET_INVALID",
        message: `Unsupported arpeggio direction: ${String(direction)}`,
      },
    ]);
  }

  const resolved = resolveArpeggioTargetFromSelection({
    noteIds: input.noteIds,
    instrumentId: input.instrumentId,
    tracks: input.tracks,
    noteRouting: input.noteRouting,
    voiceRouting: input.voiceRouting,
    voiceDefinitions: input.voiceDefinitions,
    document: input.document,
    measureBeats: input.measureBeats,
  });

  if (resolved.targetNoteIds.length < 2) {
    return failWith(input.performanceMarks, resolved.diagnostics);
  }

  const duplicate = findDuplicateArpeggio(
    input.performanceMarks,
    resolved.targetNoteIds
  );
  if (duplicate) {
    return {
      performanceMarks: input.performanceMarks,
      changedArpeggioIds: [],
      diagnostics: [
        {
          code: "ARPEGGIO_TARGET_DUPLICATE",
          markId: String(duplicate.id),
          message: "Arpeggio already exists on this chord target",
        },
      ],
      changed: false,
      selectedArpeggioId: String(duplicate.id),
    };
  }

  let spansStaves =
    input.spansStaves ?? resolved.spansStavesSuggested;
  const paired = isPairedPartInstrument(
    input.document,
    resolved.instrumentId
  );
  if (spansStaves && !paired) {
    return failWith(input.performanceMarks, [
      {
        code: "ARPEGGIO_PAIRED_STAFF_REQUIRED",
        message: "Cross-staff arpeggio requires a paired-staff instrument",
      },
      ...resolved.diagnostics,
    ]);
  }
  if (!spansStaves && resolved.spansStavesSuggested) {
    spansStaves = true;
  }

  const mark = buildArpeggioMark(
    resolved.instrumentId,
    resolved.targetNoteIds,
    direction,
    input.style,
    spansStaves
  );
  if (input.performanceMarks.arpeggios[String(mark.id)]) {
    return {
      performanceMarks: input.performanceMarks,
      changedArpeggioIds: [],
      diagnostics: [
        {
          code: "ARPEGGIO_TARGET_DUPLICATE",
          markId: String(mark.id),
          message: "Arpeggio already exists on this chord target",
        },
      ],
      changed: false,
      selectedArpeggioId: String(mark.id),
    };
  }

  const next = clonePerformanceMarkState(input.performanceMarks);
  next.arpeggios[String(mark.id)] = mark;
  return {
    performanceMarks: next,
    changedArpeggioIds: [String(mark.id)],
    diagnostics: resolved.diagnostics,
    changed: true,
    selectedArpeggioId: String(mark.id),
  };
}

export function removeArpeggioMark(
  input: RemoveArpeggioMarkInput
): ArpeggioCommandResult {
  const id = input.arpeggioId ? String(input.arpeggioId) : null;
  if (id) {
    const mark = input.performanceMarks.arpeggios[id];
    if (!mark) return emptyResult(input.performanceMarks);
    const next = clonePerformanceMarkState(input.performanceMarks);
    delete next.arpeggios[id];
    return {
      performanceMarks: next,
      changedArpeggioIds: [id],
      diagnostics: [],
      changed: true,
      selectedArpeggioId: null,
    };
  }

  const noteIds = input.noteIds ?? [];
  if (noteIds.length === 0) return emptyResult(input.performanceMarks);
  const selected = new Set(noteIds.map(String));
  const removed: string[] = [];
  const next = clonePerformanceMarkState(input.performanceMarks);
  for (const [markId, mark] of Object.entries(next.arpeggios)) {
    if (!markIntersectsNoteIds(mark, selected)) continue;
    delete next.arpeggios[markId];
    removed.push(markId);
  }
  if (removed.length === 0) return emptyResult(input.performanceMarks);
  return {
    performanceMarks: next,
    changedArpeggioIds: removed,
    diagnostics: [],
    changed: true,
    selectedArpeggioId: null,
  };
}

export function setArpeggioDirection(
  input: SetArpeggioDirectionInput
): ArpeggioCommandResult {
  if (!isSupportedArpeggioDirection(input.direction)) {
    return failWith(input.performanceMarks, [
      {
        code: "ARPEGGIO_TARGET_INVALID",
        message: `Unsupported arpeggio direction: ${String(input.direction)}`,
      },
    ]);
  }
  const targetMark = resolveArpeggioTarget(
    input.performanceMarks,
    input.arpeggioId,
    input.noteIds
  );
  if (!targetMark) return emptyResult(input.performanceMarks);
  if (targetMark.direction === input.direction) {
    return {
      performanceMarks: input.performanceMarks,
      changedArpeggioIds: [],
      diagnostics: [],
      changed: false,
      selectedArpeggioId: String(targetMark.id),
    };
  }
  const nextMark = buildArpeggioMark(
    targetMark.instrumentId,
    targetMark.targetNoteIds,
    input.direction,
    targetMark.style,
    targetMark.spansStaves
  );
  return replaceArpeggioMark(input.performanceMarks, targetMark, nextMark);
}

export function setArpeggioStyle(
  input: SetArpeggioStyleInput
): ArpeggioCommandResult {
  if (!isSupportedArpeggioStyle(input.style)) {
    return failWith(input.performanceMarks, [
      {
        code: "ARPEGGIO_TARGET_INVALID",
        message: `Unsupported arpeggio style: ${String(input.style)}`,
      },
    ]);
  }
  const targetMark = resolveArpeggioTarget(
    input.performanceMarks,
    input.arpeggioId,
    input.noteIds
  );
  if (!targetMark) return emptyResult(input.performanceMarks);
  if (targetMark.style === input.style) {
    return {
      performanceMarks: input.performanceMarks,
      changedArpeggioIds: [],
      diagnostics: [],
      changed: false,
      selectedArpeggioId: String(targetMark.id),
    };
  }
  const nextMark = buildArpeggioMark(
    targetMark.instrumentId,
    targetMark.targetNoteIds,
    targetMark.direction,
    input.style,
    targetMark.spansStaves
  );
  return replaceArpeggioMark(input.performanceMarks, targetMark, nextMark);
}

export function setArpeggioSpansStaves(
  input: SetArpeggioSpansStavesInput
): ArpeggioCommandResult {
  const targetMark = resolveArpeggioTarget(
    input.performanceMarks,
    input.arpeggioId,
    input.noteIds
  );
  if (!targetMark) return emptyResult(input.performanceMarks);
  if (targetMark.spansStaves === input.spansStaves) {
    return {
      performanceMarks: input.performanceMarks,
      changedArpeggioIds: [],
      diagnostics: [],
      changed: false,
      selectedArpeggioId: String(targetMark.id),
    };
  }

  const instrumentId = String(targetMark.instrumentId);
  if (
    input.spansStaves &&
    !isPairedPartInstrument(input.document, instrumentId)
  ) {
    return failWith(input.performanceMarks, [
      {
        code: "ARPEGGIO_PAIRED_STAFF_REQUIRED",
        markId: String(targetMark.id),
        message: "Cross-staff arpeggio requires a paired-staff instrument",
      },
    ]);
  }

  const nextMark = buildArpeggioMark(
    instrumentId,
    targetMark.targetNoteIds,
    targetMark.direction,
    targetMark.style,
    input.spansStaves
  );
  return replaceArpeggioMark(input.performanceMarks, targetMark, nextMark);
}

export function normalizeArpeggioMarksAfterNoteDeletion(
  performanceMarks: PerformanceMarkState,
  deletedNoteIds: readonly string[],
  tracks?: Tracks,
  noteRouting?: NoteRoutingState,
  document?: Pick<OrchestralScoreDocument, "staves"> | null
): PerformanceMarkState {
  if (deletedNoteIds.length === 0) return performanceMarks;
  const deleted = new Set(deletedNoteIds.map(String));
  const next = clonePerformanceMarkState(performanceMarks);
  const removedIds: string[] = [];
  const replacements: ArpeggioMark[] = [];

  for (const [markId, mark] of Object.entries(next.arpeggios)) {
    const remaining = mark.targetNoteIds
      .map(String)
      .filter((id) => !deleted.has(id));
    if (remaining.length === mark.targetNoteIds.length) continue;
    delete next.arpeggios[markId];
    removedIds.push(markId);
    if (remaining.length < 2) continue;

    if (tracks) {
      const times = new Set<number>();
      for (const noteId of remaining) {
        const note = findNoteInTracks(tracks, noteId);
        if (note) times.add(note.time);
      }
      if (times.size > 1) continue;
    }

    replacements.push(
      buildArpeggioMark(
        mark.instrumentId,
        remaining,
        mark.direction,
        mark.style,
        mark.spansStaves
      )
    );
  }

  for (const mark of replacements) {
    next.arpeggios[String(mark.id)] = mark;
  }

  void noteRouting;
  void document;
  return next;
}

export function emptyArpeggioCommandResult(
  state?: PerformanceMarkState
): ArpeggioCommandResult {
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
