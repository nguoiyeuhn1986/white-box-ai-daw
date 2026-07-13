/**
 * Phase 2F.4C — Pure explicit slur create / remove / placement commands.
 * Never mutates tracks, pitch, time, or duration.
 * Never infers slurs from legato / articulation / proximity.
 * Independent from TieRelation — different pitches are allowed.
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
import type { RelationPlacement } from "@/types/notationTie";
import type {
  SlurRelation,
  SlurRelationDiagnostic,
  SlurRelationState,
} from "@/types/notationSlur";
import { cloneSlurRelationState } from "@/types/notationSlur";
import { buildStableSlurRelationId } from "@/lib/notation/relations/relationIds";

export type SlurCommandResult = {
  slurs: SlurRelationState;
  changedSlurIds: string[];
  diagnostics: SlurRelationDiagnostic[];
  changed: boolean;
};

export type CreateSlurRelationInput = {
  noteIds: readonly string[];
  instrumentId: string;
  tracks: Tracks;
  noteRouting: NoteRoutingState;
  voiceRouting: VoiceRoutingState;
  voiceDefinitions: readonly NotationVoiceDefinition[];
  slurs: SlurRelationState;
  document: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "staffTrackMappings"
  >;
  placement?: RelationPlacement;
};

export type RemoveSlurRelationsInput = {
  noteIds: readonly string[];
  slurs: SlurRelationState;
};

export type SetSlurPlacementInput = {
  noteIds: readonly string[];
  slurs: SlurRelationState;
  placement: RelationPlacement;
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

/**
 * Create one explicit slur from a selected note range (≥2 notes).
 * Canonical endpoints are earliest/latest by onset; intermediates are not stored.
 */
export function createSlurRelation(
  input: CreateSlurRelationInput
): SlurCommandResult {
  const diagnostics: SlurRelationDiagnostic[] = [];
  const uniqueIds = [...new Set(input.noteIds.map(String))];

  if (uniqueIds.length < 2) {
    return {
      slurs: input.slurs,
      changedSlurIds: [],
      diagnostics: [
        {
          code: "SLUR_REQUIRES_NOTE_RANGE",
          message: "Slur requires a range of at least two notes",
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
        code: "SLUR_ENDPOINT_MISSING",
        noteId,
        message: `Note ${noteId} was not found`,
      });
      continue;
    }
    if (note.velocity <= 0) {
      diagnostics.push({
        code: "SLUR_ENDPOINT_MISSING",
        noteId,
        message: `Note ${noteId} is a rest and cannot anchor a slur`,
      });
      continue;
    }
    if (!noteBelongsToInstrument(note, input.instrumentId)) {
      diagnostics.push({
        code: "SLUR_INSTRUMENT_MISMATCH",
        noteId,
        message: `Note ${noteId} does not belong to ${input.instrumentId}`,
      });
      continue;
    }
    notes.push(note);
  }

  if (notes.length < 2) {
    return {
      slurs: input.slurs,
      changedSlurIds: [],
      diagnostics: [
        ...diagnostics,
        {
          code: "SLUR_REQUIRES_NOTE_RANGE",
          message: "Slur requires at least two eligible notes",
        },
      ],
      changed: false,
    };
  }

  const ordered = [...notes].sort(
    (a, b) => a.time - b.time || String(a.id).localeCompare(String(b.id))
  );
  const start = ordered[0]!;
  const end = ordered[ordered.length - 1]!;

  if (String(start.id) === String(end.id)) {
    return {
      slurs: input.slurs,
      changedSlurIds: [],
      diagnostics: [
        {
          code: "SLUR_ORDER_INVALID",
          message: "Slur start and end resolve to the same note",
        },
      ],
      changed: false,
    };
  }

  if (end.time <= start.time + TIME_EPS) {
    return {
      slurs: input.slurs,
      changedSlurIds: [],
      diagnostics: [
        {
          code: "SLUR_ORDER_INVALID",
          message:
            "Slur end must occur after the start note (ambiguous reversed range)",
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
        code: "SLUR_VOICE_MISMATCH",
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
      slurs: input.slurs,
      changedSlurIds: [],
      diagnostics: [
        ...diagnostics,
        {
          code: "SLUR_VOICE_MISMATCH",
          message: "Slurred notes must belong to the same semantic voice",
        },
      ],
      changed: false,
    };
  }

  const voiceId = asVoiceId([...voiceIds][0]!);
  const resolvedInstrumentId =
    instrumentId ?? asInstrumentId(String(input.instrumentId));
  const startNoteId = asNoteId(start.id);
  const endNoteId = asNoteId(end.id);
  const slurId = buildStableSlurRelationId(
    resolvedInstrumentId,
    voiceId,
    startNoteId,
    endNoteId
  );

  // Reject overlapping different slur on either endpoint.
  for (const existing of Object.values(input.slurs.slurs)) {
    if (String(existing.id) === String(slurId)) continue;
    const overlap =
      String(existing.startNoteId) === String(startNoteId) ||
      String(existing.startNoteId) === String(endNoteId) ||
      String(existing.endNoteId) === String(startNoteId) ||
      String(existing.endNoteId) === String(endNoteId);
    if (overlap) {
      return {
        slurs: input.slurs,
        changedSlurIds: [],
        diagnostics: [
          {
            code: "SLUR_VOICE_MISMATCH",
            slurId: String(existing.id),
            message: "Selected notes already belong to another explicit slur",
          },
        ],
        changed: false,
      };
    }
  }

  const existing = input.slurs.slurs[String(slurId)];
  const placement = input.placement ?? "auto";
  if (
    existing &&
    String(existing.startNoteId) === String(startNoteId) &&
    String(existing.endNoteId) === String(endNoteId) &&
    existing.placement === placement
  ) {
    return {
      slurs: input.slurs,
      changedSlurIds: [],
      diagnostics: [],
      changed: false,
    };
  }

  const slur: SlurRelation = {
    relation: "slur",
    id: slurId,
    instrumentId: resolvedInstrumentId,
    voiceId,
    startNoteId,
    endNoteId,
    placement,
    origin: "explicit",
  };

  const next = cloneSlurRelationState(input.slurs);
  next.slurs[String(slurId)] = slur;

  return {
    slurs: next,
    changedSlurIds: [String(slurId)],
    diagnostics,
    changed: true,
  };
}

/** Remove every explicit slur that contains any of the selected notes. */
export function removeSlurRelationsForNotes(
  input: RemoveSlurRelationsInput
): SlurCommandResult {
  if (input.noteIds.length === 0) {
    return {
      slurs: input.slurs,
      changedSlurIds: [],
      diagnostics: [],
      changed: false,
    };
  }

  const selected = new Set(input.noteIds.map(String));
  const next = cloneSlurRelationState(input.slurs);
  const changedSlurIds: string[] = [];

  for (const [id, slur] of Object.entries(input.slurs.slurs)) {
    if (
      selected.has(String(slur.startNoteId)) ||
      selected.has(String(slur.endNoteId))
    ) {
      delete next.slurs[id];
      changedSlurIds.push(id);
    }
  }

  return {
    slurs: changedSlurIds.length > 0 ? next : input.slurs,
    changedSlurIds,
    diagnostics: [],
    changed: changedSlurIds.length > 0,
  };
}

/** Set placement on every slur intersecting the selection. */
export function setSlurPlacementForNotes(
  input: SetSlurPlacementInput
): SlurCommandResult {
  if (input.noteIds.length === 0) {
    return {
      slurs: input.slurs,
      changedSlurIds: [],
      diagnostics: [],
      changed: false,
    };
  }

  const selected = new Set(input.noteIds.map(String));
  const next = cloneSlurRelationState(input.slurs);
  const changedSlurIds: string[] = [];

  for (const [id, slur] of Object.entries(input.slurs.slurs)) {
    if (
      selected.has(String(slur.startNoteId)) ||
      selected.has(String(slur.endNoteId))
    ) {
      if (slur.placement === input.placement) continue;
      next.slurs[id] = { ...slur, placement: input.placement };
      changedSlurIds.push(id);
    }
  }

  return {
    slurs: changedSlurIds.length > 0 ? next : input.slurs,
    changedSlurIds,
    diagnostics: [],
    changed: changedSlurIds.length > 0,
  };
}
