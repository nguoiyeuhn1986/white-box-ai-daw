/**
 * Phase 2F.4B — Pure explicit tie create / remove / placement commands.
 * Never mutates tracks, noteRouting, voiceRouting, pitch, time, or duration.
 * Never infers ties from proximity or entry-mode flags.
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
  RelationPlacement,
  TieRelation,
  TieRelationDiagnostic,
  TieRelationState,
} from "@/types/notationTie";
import { cloneTieRelationState } from "@/types/notationTie";
import { buildStableTieRelationId } from "@/lib/notation/relations/relationIds";

export type TieCommandResult = {
  ties: TieRelationState;
  changedTieIds: string[];
  diagnostics: TieRelationDiagnostic[];
  changed: boolean;
};

export type CreateTieRelationInput = {
  noteIds: readonly string[];
  instrumentId: string;
  tracks: Tracks;
  noteRouting: NoteRoutingState;
  voiceRouting: VoiceRoutingState;
  voiceDefinitions: readonly NotationVoiceDefinition[];
  ties: TieRelationState;
  document: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "staffTrackMappings"
  >;
  placement?: RelationPlacement;
};

export type RemoveTieRelationsInput = {
  noteIds: readonly string[];
  ties: TieRelationState;
};

export type SetTiePlacementInput = {
  noteIds: readonly string[];
  ties: TieRelationState;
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
 * Create one explicit tie from exactly two selected notes.
 * Orders endpoints by onset; requires contiguous onset and identical pitch spelling.
 */
export function createTieRelation(
  input: CreateTieRelationInput
): TieCommandResult {
  const diagnostics: TieRelationDiagnostic[] = [];
  const uniqueIds = [...new Set(input.noteIds.map(String))];

  if (uniqueIds.length !== 2) {
    return {
      ties: input.ties,
      changedTieIds: [],
      diagnostics: [
        {
          code: "TIE_REQUIRES_TWO_NOTES",
          message: "Tie requires exactly two notes",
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
        code: "TIE_ENDPOINT_MISSING",
        noteId,
        message: `Note ${noteId} was not found`,
      });
      continue;
    }
    if (note.velocity <= 0) {
      diagnostics.push({
        code: "TIE_ENDPOINT_MISSING",
        noteId,
        message: `Note ${noteId} is a rest and cannot be tied`,
      });
      continue;
    }
    if (!noteBelongsToInstrument(note, input.instrumentId)) {
      diagnostics.push({
        code: "TIE_INSTRUMENT_MISMATCH",
        noteId,
        message: `Note ${noteId} does not belong to ${input.instrumentId}`,
      });
      continue;
    }
    notes.push(note);
  }

  if (notes.length !== 2) {
    return {
      ties: input.ties,
      changedTieIds: [],
      diagnostics: [
        ...diagnostics,
        {
          code: "TIE_REQUIRES_TWO_NOTES",
          message: "Tie requires exactly two eligible notes",
        },
      ],
      changed: false,
    };
  }

  const [a, b] = notes;
  if (!a || !b) {
    return {
      ties: input.ties,
      changedTieIds: [],
      diagnostics: [
        {
          code: "TIE_REQUIRES_TWO_NOTES",
          message: "Tie requires exactly two notes",
        },
      ],
      changed: false,
    };
  }

  // Stable endpoint order by onset, then note id.
  const ordered =
    a.time < b.time - TIME_EPS ||
    (Math.abs(a.time - b.time) <= TIME_EPS &&
      String(a.id).localeCompare(String(b.id)) <= 0)
      ? [a, b]
      : [b, a];
  const from = ordered[0]!;
  const to = ordered[1]!;

  if (from.pitch !== to.pitch) {
    return {
      ties: input.ties,
      changedTieIds: [],
      diagnostics: [
        {
          code: "TIE_PITCH_MISMATCH",
          message: "Tie members must share the same pitch spelling",
        },
      ],
      changed: false,
    };
  }

  const fromEnd = from.time + from.duration;
  if (Math.abs(fromEnd - to.time) > TIME_EPS) {
    return {
      ties: input.ties,
      changedTieIds: [],
      diagnostics: [
        {
          code: "TIE_TIME_NOT_CONTIGUOUS",
          message:
            "Source note must end exactly when the target note begins",
        },
      ],
      changed: false,
    };
  }

  if (to.time <= from.time + TIME_EPS) {
    return {
      ties: input.ties,
      changedTieIds: [],
      diagnostics: [
        {
          code: "TIE_TIME_NOT_CONTIGUOUS",
          message: "Target note must occur after the source note",
        },
      ],
      changed: false,
    };
  }

  const voiceIds = new Set<string>();
  let instrumentId: InstrumentId | null = null;

  for (const note of [from, to]) {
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
        code: "TIE_VOICE_MISMATCH",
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
      ties: input.ties,
      changedTieIds: [],
      diagnostics: [
        ...diagnostics,
        {
          code: "TIE_VOICE_MISMATCH",
          message: "Tied notes must belong to the same semantic voice",
        },
      ],
      changed: false,
    };
  }

  const voiceId = asVoiceId([...voiceIds][0]!);
  const resolvedInstrumentId =
    instrumentId ?? asInstrumentId(String(input.instrumentId));
  const fromNoteId = asNoteId(from.id);
  const toNoteId = asNoteId(to.id);
  const tieId = buildStableTieRelationId(
    resolvedInstrumentId,
    voiceId,
    fromNoteId,
    toNoteId
  );

  // Reject if either endpoint already participates in a different tie.
  for (const existing of Object.values(input.ties.ties)) {
    if (String(existing.id) === String(tieId)) continue;
    const overlap =
      String(existing.fromNoteId) === String(fromNoteId) ||
      String(existing.fromNoteId) === String(toNoteId) ||
      String(existing.toNoteId) === String(fromNoteId) ||
      String(existing.toNoteId) === String(toNoteId);
    if (overlap) {
      return {
        ties: input.ties,
        changedTieIds: [],
        diagnostics: [
          {
            code: "TIE_VOICE_MISMATCH",
            tieId: String(existing.id),
            message: "Selected notes already belong to another explicit tie",
          },
        ],
        changed: false,
      };
    }
  }

  const existing = input.ties.ties[String(tieId)];
  const placement = input.placement ?? "auto";
  if (
    existing &&
    String(existing.fromNoteId) === String(fromNoteId) &&
    String(existing.toNoteId) === String(toNoteId) &&
    existing.placement === placement
  ) {
    return {
      ties: input.ties,
      changedTieIds: [],
      diagnostics: [],
      changed: false,
    };
  }

  const tie: TieRelation = {
    relation: "tie",
    id: tieId,
    instrumentId: resolvedInstrumentId,
    voiceId,
    fromNoteId,
    toNoteId,
    placement,
    origin: "explicit",
  };

  const next = cloneTieRelationState(input.ties);
  next.ties[String(tieId)] = tie;

  return {
    ties: next,
    changedTieIds: [String(tieId)],
    diagnostics,
    changed: true,
  };
}

/** Remove every explicit tie that contains any of the selected notes. */
export function removeTieRelationsForNotes(
  input: RemoveTieRelationsInput
): TieCommandResult {
  if (input.noteIds.length === 0) {
    return {
      ties: input.ties,
      changedTieIds: [],
      diagnostics: [],
      changed: false,
    };
  }

  const selected = new Set(input.noteIds.map(String));
  const next = cloneTieRelationState(input.ties);
  const changedTieIds: string[] = [];

  for (const [id, tie] of Object.entries(input.ties.ties)) {
    if (
      selected.has(String(tie.fromNoteId)) ||
      selected.has(String(tie.toNoteId))
    ) {
      delete next.ties[id];
      changedTieIds.push(id);
    }
  }

  return {
    ties: changedTieIds.length > 0 ? next : input.ties,
    changedTieIds,
    diagnostics: [],
    changed: changedTieIds.length > 0,
  };
}

/** Set placement on every tie intersecting the selection. */
export function setTiePlacementForNotes(
  input: SetTiePlacementInput
): TieCommandResult {
  if (input.noteIds.length === 0) {
    return {
      ties: input.ties,
      changedTieIds: [],
      diagnostics: [],
      changed: false,
    };
  }

  const selected = new Set(input.noteIds.map(String));
  const next = cloneTieRelationState(input.ties);
  const changedTieIds: string[] = [];

  for (const [id, tie] of Object.entries(input.ties.ties)) {
    if (
      selected.has(String(tie.fromNoteId)) ||
      selected.has(String(tie.toNoteId))
    ) {
      if (tie.placement === input.placement) continue;
      next.ties[id] = { ...tie, placement: input.placement };
      changedTieIds.push(id);
    }
  }

  return {
    ties: changedTieIds.length > 0 ? next : input.ties,
    changedTieIds,
    diagnostics: [],
    changed: changedTieIds.length > 0,
  };
}
