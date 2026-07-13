/**
 * Phase 2F.4D — Pure explicit tuplet create / remove / display commands.
 * Never mutates tracks, pitch, time, or duration.
 * Never infers tuplets from entry-mode tupletMode.
 * Nested tuplets are unsupported in this phase.
 */

import type { Note, Tracks, TrackFamily } from "@/types/music";
import type { NoteRoutingState } from "@/types/noteRouting";
import type {
  InstrumentId,
  OrchestralScoreDocument,
} from "@/types/orchestralScore";
import { asInstrumentId, asNoteId, asVoiceId } from "@/types/orchestralScore";
import { resolveCanonicalInstrumentId } from "@/lib/instrumentRegistry/canonicalInstruments";
import { resolveStaffForNote } from "@/lib/orchestralScore/routing/noteStaffRouting";
import type {
  NotationVoiceDefinition,
  VoiceRoutingState,
} from "@/lib/notation/voices/types";
import { resolveNoteVoice } from "@/lib/notation/voices/resolveNoteVoice";
import type {
  TupletBracketDisplay,
  TupletGroup,
  TupletGroupDiagnostic,
  TupletGroupState,
  TupletNumberDisplay,
} from "@/types/notationTuplet";
import { cloneTupletGroupState } from "@/types/notationTuplet";
import { buildStableTupletGroupId } from "@/lib/notation/relations/relationIds";
import {
  isValidTupletRatio,
  TRIPLET_RATIO,
  type TupletRatio,
} from "@/lib/notation/tupletRatios";
import { parseTimeSignature } from "@/lib/notationUtils";

export type TupletCommandResult = {
  tuplets: TupletGroupState;
  changedTupletIds: string[];
  diagnostics: TupletGroupDiagnostic[];
  changed: boolean;
};

export type CreateTupletGroupInput = {
  noteIds: readonly string[];
  instrumentId: string;
  tracks: Tracks;
  noteRouting: NoteRoutingState;
  voiceRouting: VoiceRoutingState;
  voiceDefinitions: readonly NotationVoiceDefinition[];
  tuplets: TupletGroupState;
  document: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "staffTrackMappings"
  >;
  ratio: TupletRatio;
  measureBeats: number;
  bracket?: TupletBracketDisplay;
  numberDisplay?: TupletNumberDisplay;
};

export type RemoveTupletGroupsInput = {
  noteIds: readonly string[];
  tuplets: TupletGroupState;
};

export type SetTupletBracketInput = {
  noteIds: readonly string[];
  tuplets: TupletGroupState;
  bracket: TupletBracketDisplay;
};

export type SetTupletNumberDisplayInput = {
  noteIds: readonly string[];
  tuplets: TupletGroupState;
  numberDisplay: TupletNumberDisplay;
};

const TRACK_FAMILIES: TrackFamily[] = [
  "strings",
  "woodwinds",
  "brass",
  "percussion",
];

const TIME_EPS = 1e-6;

function findNote(tracks: Tracks, noteId: string): Note | null {
  for (const family of TRACK_FAMILIES) {
    const hit = tracks[family].find((note) => note.id === noteId);
    if (hit) return hit;
  }
  return null;
}

function noteBelongsToInstrument(note: Note, instrumentId: string): boolean {
  const canonical = resolveCanonicalInstrumentId(instrumentId);
  return note.instrument === instrumentId || note.instrument === canonical;
}

function measureIndexFor(note: Note, measureBeats: number): number {
  return Math.max(0, Math.floor(note.time / measureBeats + 1e-9));
}

function membersAreContiguous(ordered: readonly Note[]): boolean {
  for (let i = 0; i < ordered.length - 1; i += 1) {
    const current = ordered[i]!;
    const next = ordered[i + 1]!;
    const expectedEnd = current.time + current.duration;
    if (Math.abs(expectedEnd - next.time) > TIME_EPS) {
      return false;
    }
  }
  return true;
}

function noteIdSet(noteIds: readonly (string | { toString(): string })[]): Set<string> {
  return new Set(noteIds.map(String));
}

function setsIntersect(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  for (const id of a) {
    if (b.has(id)) return true;
  }
  return false;
}

function isSubset(inner: ReadonlySet<string>, outer: ReadonlySet<string>): boolean {
  if (inner.size === 0) return false;
  for (const id of inner) {
    if (!outer.has(id)) return false;
  }
  return true;
}

/**
 * Create one explicit tuplet from selected note/rest events.
 * Members are ordered by onset; ratio is stored without rewriting note duration.
 */
export function createTupletGroup(
  input: CreateTupletGroupInput
): TupletCommandResult {
  const diagnostics: TupletGroupDiagnostic[] = [];
  const uniqueIds = [...new Set(input.noteIds.map(String))];

  if (uniqueIds.length < 2) {
    return {
      tuplets: input.tuplets,
      changedTupletIds: [],
      diagnostics: [
        {
          code: "TUPLET_TOO_FEW_MEMBERS",
          message: "Tuplet requires at least two note/rest events",
        },
      ],
      changed: false,
    };
  }

  if (!isValidTupletRatio(input.ratio)) {
    return {
      tuplets: input.tuplets,
      changedTupletIds: [],
      diagnostics: [
        {
          code: "TUPLET_RATIO_INVALID",
          message:
            "Tuplet ratio must use positive integers with actualNotes >= 2 and normalNotes >= 1",
        },
      ],
      changed: false,
    };
  }

  const notes: Note[] = [];
  for (const noteId of uniqueIds) {
    const note = findNote(input.tracks, noteId);
    if (!note) {
      diagnostics.push({
        code: "TUPLET_MISSING_NOTE",
        noteId,
        message: `Note ${noteId} was not found`,
      });
      continue;
    }
    if (!noteBelongsToInstrument(note, input.instrumentId)) {
      diagnostics.push({
        code: "TUPLET_INSTRUMENT_MISMATCH",
        noteId,
        message: `Note ${noteId} does not belong to ${input.instrumentId}`,
      });
      continue;
    }
    notes.push(note);
  }

  if (notes.length < 2) {
    return {
      tuplets: input.tuplets,
      changedTupletIds: [],
      diagnostics: [
        ...diagnostics,
        {
          code: "TUPLET_TOO_FEW_MEMBERS",
          message: "Tuplet requires at least two eligible note/rest events",
        },
      ],
      changed: false,
    };
  }

  const ordered = [...notes].sort(
    (a, b) => a.time - b.time || String(a.id).localeCompare(String(b.id))
  );

  const measures = new Set(
    ordered.map((note) => measureIndexFor(note, input.measureBeats))
  );
  if (measures.size !== 1) {
    return {
      tuplets: input.tuplets,
      changedTupletIds: [],
      diagnostics: [
        {
          code: "TUPLET_MEASURE_CONFLICT",
          message: "Tuplet members must belong to a single measure in this phase",
        },
      ],
      changed: false,
    };
  }

  if (!membersAreContiguous(ordered)) {
    return {
      tuplets: input.tuplets,
      changedTupletIds: [],
      diagnostics: [
        {
          code: "TUPLET_MEMBERS_NOT_CONTIGUOUS",
          message: "Tuplet members must be rhythmically contiguous",
        },
      ],
      changed: false,
    };
  }

  const voiceIds = new Set<string>();
  let instrumentId: InstrumentId | null = null;

  for (const note of ordered) {
    const baseline = resolveStaffForNote(
      note,
      input.document,
      input.noteRouting
    );
    const resolved = resolveNoteVoice({
      noteId: note.id,
      voiceRouting: input.voiceRouting,
      voices: input.voiceDefinitions,
      preferredHomeStaffId: baseline,
    });
    if (!resolved) {
      diagnostics.push({
        code: "TUPLET_VOICE_MISMATCH",
        noteId: note.id,
        message: `Could not resolve voice for note ${note.id}`,
      });
      continue;
    }
    voiceIds.add(String(resolved.voice.id));
    instrumentId = asInstrumentId(String(resolved.voice.instrumentId));
  }

  if (voiceIds.size !== 1) {
    return {
      tuplets: input.tuplets,
      changedTupletIds: [],
      diagnostics: [
        ...diagnostics,
        {
          code: "TUPLET_VOICE_MISMATCH",
          message: "Tuplet members must belong to the same semantic voice",
        },
      ],
      changed: false,
    };
  }

  const voiceId = asVoiceId([...voiceIds][0]!);
  const resolvedInstrumentId =
    instrumentId ?? asInstrumentId(String(input.instrumentId));
  const memberIds = ordered.map((note) => asNoteId(note.id));
  const memberSet = noteIdSet(memberIds);
  const tupletId = buildStableTupletGroupId(
    resolvedInstrumentId,
    voiceId,
    memberIds,
    input.ratio.actualNotes,
    input.ratio.normalNotes
  );

  for (const existing of Object.values(input.tuplets.tuplets)) {
    if (String(existing.id) === String(tupletId)) continue;
    const existingSet = noteIdSet(existing.noteIds);
    if (!setsIntersect(memberSet, existingSet)) continue;

    const nested =
      isSubset(memberSet, existingSet) || isSubset(existingSet, memberSet);
    return {
      tuplets: input.tuplets,
      changedTupletIds: [],
      diagnostics: [
        {
          code: nested
            ? "TUPLET_NESTING_UNSUPPORTED"
            : "TUPLET_OVERLAP_UNSUPPORTED",
          tupletId: String(existing.id),
          message: nested
            ? "Nested tuplets are not supported in this phase"
            : "Overlapping tuplet groups are not supported in this phase",
        },
      ],
      changed: false,
    };
  }

  const bracket = input.bracket ?? "auto";
  const numberDisplay = input.numberDisplay ?? "number";
  const existing = input.tuplets.tuplets[String(tupletId)];
  if (
    existing &&
    existing.actualNotes === input.ratio.actualNotes &&
    existing.normalNotes === input.ratio.normalNotes &&
    existing.bracket === bracket &&
    existing.numberDisplay === numberDisplay &&
    existing.noteIds.length === memberIds.length &&
    existing.noteIds.every((id, index) => String(id) === String(memberIds[index]))
  ) {
    return {
      tuplets: input.tuplets,
      changedTupletIds: [],
      diagnostics: [],
      changed: false,
    };
  }

  const tuplet: TupletGroup = {
    relation: "tuplet",
    id: tupletId,
    instrumentId: resolvedInstrumentId,
    voiceId,
    noteIds: memberIds,
    actualNotes: input.ratio.actualNotes,
    normalNotes: input.ratio.normalNotes,
    bracket,
    numberDisplay,
    origin: "explicit",
  };

  const next = cloneTupletGroupState(input.tuplets);
  next.tuplets[String(tupletId)] = tuplet;

  return {
    tuplets: next,
    changedTupletIds: [String(tupletId)],
    diagnostics,
    changed: true,
  };
}

/** Convenience: create a 3:2 triplet over the selection. */
export function createTripletGroup(
  input: Omit<CreateTupletGroupInput, "ratio">
): TupletCommandResult {
  return createTupletGroup({ ...input, ratio: TRIPLET_RATIO });
}

/** Remove every explicit tuplet that intersects the selection. */
export function removeTupletGroupsForNotes(
  input: RemoveTupletGroupsInput
): TupletCommandResult {
  if (input.noteIds.length === 0) {
    return {
      tuplets: input.tuplets,
      changedTupletIds: [],
      diagnostics: [],
      changed: false,
    };
  }

  const selected = new Set(input.noteIds.map(String));
  const next = cloneTupletGroupState(input.tuplets);
  const changedTupletIds: string[] = [];

  for (const [id, tuplet] of Object.entries(input.tuplets.tuplets)) {
    if (tuplet.noteIds.some((noteId) => selected.has(String(noteId)))) {
      delete next.tuplets[id];
      changedTupletIds.push(id);
    }
  }

  return {
    tuplets: changedTupletIds.length > 0 ? next : input.tuplets,
    changedTupletIds,
    diagnostics: [],
    changed: changedTupletIds.length > 0,
  };
}

/** Set bracket policy on every tuplet intersecting the selection. */
export function setTupletBracketForNotes(
  input: SetTupletBracketInput
): TupletCommandResult {
  if (input.noteIds.length === 0) {
    return {
      tuplets: input.tuplets,
      changedTupletIds: [],
      diagnostics: [],
      changed: false,
    };
  }

  const selected = new Set(input.noteIds.map(String));
  const next = cloneTupletGroupState(input.tuplets);
  const changedTupletIds: string[] = [];

  for (const [id, tuplet] of Object.entries(input.tuplets.tuplets)) {
    if (!tuplet.noteIds.some((noteId) => selected.has(String(noteId)))) {
      continue;
    }
    if (tuplet.bracket === input.bracket) continue;
    next.tuplets[id] = { ...tuplet, bracket: input.bracket };
    changedTupletIds.push(id);
  }

  return {
    tuplets: changedTupletIds.length > 0 ? next : input.tuplets,
    changedTupletIds,
    diagnostics: [],
    changed: changedTupletIds.length > 0,
  };
}

/** Set number vs ratio display on every tuplet intersecting the selection. */
export function setTupletNumberDisplayForNotes(
  input: SetTupletNumberDisplayInput
): TupletCommandResult {
  if (input.noteIds.length === 0) {
    return {
      tuplets: input.tuplets,
      changedTupletIds: [],
      diagnostics: [],
      changed: false,
    };
  }

  const selected = new Set(input.noteIds.map(String));
  const next = cloneTupletGroupState(input.tuplets);
  const changedTupletIds: string[] = [];

  for (const [id, tuplet] of Object.entries(input.tuplets.tuplets)) {
    if (!tuplet.noteIds.some((noteId) => selected.has(String(noteId)))) {
      continue;
    }
    if (tuplet.numberDisplay === input.numberDisplay) continue;
    next.tuplets[id] = { ...tuplet, numberDisplay: input.numberDisplay };
    changedTupletIds.push(id);
  }

  return {
    tuplets: changedTupletIds.length > 0 ? next : input.tuplets,
    changedTupletIds,
    diagnostics: [],
    changed: changedTupletIds.length > 0,
  };
}

/** Resolve measure beats from a time-signature string for callers. */
export function measureBeatsFromTimeSignature(timeSignature: string): number {
  return parseTimeSignature(timeSignature).measureBeats;
}
