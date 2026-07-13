/**
 * Phase 2F.4E — Pure explicit beam join / break / restore commands.
 * Never mutates tracks, pitch, time, or duration.
 * Never infers cross-staff beams; those stay on CrossStaffBeamGroup.
 */

import type { Note, Tracks, TrackFamily, NotationDuration } from "@/types/music";
import type { NoteRoutingState } from "@/types/noteRouting";
import type {
  InstrumentId,
  OrchestralScoreDocument,
} from "@/types/orchestralScore";
import { asInstrumentId, asNoteId, asVoiceId } from "@/types/orchestralScore";
import { resolveCanonicalInstrumentId } from "@/lib/instrumentRegistry/canonicalInstruments";
import { resolveStaffForNote } from "@/lib/orchestralScore/routing/noteStaffRouting";
import {
  beatsToNotationDuration,
  noteNotatedDurationBeats,
} from "@/lib/notationUtils";
import type {
  NotationVoiceDefinition,
  VoiceRoutingState,
} from "@/lib/notation/voices/types";
import { resolveNoteVoice } from "@/lib/notation/voices/resolveNoteVoice";
import type {
  BeamOverride,
  BeamOverrideDiagnostic,
  BeamOverrideState,
} from "@/types/beamOverride";
import { cloneBeamOverrideState } from "@/types/beamOverride";
import { buildStableBeamOverrideId } from "@/lib/notation/relations/relationIds";
import type { CrossStaffBeamState } from "@/types/crossStaffBeam";
import { emptyCrossStaffBeamState } from "@/types/crossStaffBeam";

export type BeamOverrideCommandResult = {
  beamOverrides: BeamOverrideState;
  changedOverrideIds: string[];
  diagnostics: BeamOverrideDiagnostic[];
  changed: boolean;
};

export type CreateBeamJoinInput = {
  noteIds: readonly string[];
  instrumentId: string;
  tracks: Tracks;
  noteRouting: NoteRoutingState;
  voiceRouting: VoiceRoutingState;
  voiceDefinitions: readonly NotationVoiceDefinition[];
  beamOverrides: BeamOverrideState;
  crossStaffBeams?: CrossStaffBeamState | null;
  document: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "staffTrackMappings"
  >;
  measureBeats: number;
};

export type CreateBeamBreakInput = {
  noteIds: readonly string[];
  instrumentId: string;
  tracks: Tracks;
  noteRouting: NoteRoutingState;
  voiceRouting: VoiceRoutingState;
  voiceDefinitions: readonly NotationVoiceDefinition[];
  beamOverrides: BeamOverrideState;
  crossStaffBeams?: CrossStaffBeamState | null;
  document: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "staffTrackMappings"
  >;
  measureBeats: number;
};

export type RemoveBeamOverridesInput = {
  noteIds: readonly string[];
  beamOverrides: BeamOverrideState;
};

const TRACK_FAMILIES: TrackFamily[] = [
  "strings",
  "woodwinds",
  "brass",
  "percussion",
];

const BEAMABLE_DURATIONS: ReadonlySet<NotationDuration> = new Set([
  "8",
  "16",
  "32",
]);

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

export function isBeamableDuration(
  note: Note,
  measureBeats: number
): boolean {
  if (note.velocity === 0) return false;
  const duration =
    note.writtenDuration ??
    beatsToNotationDuration(note.duration, measureBeats);
  if (duration === "w" || duration === "h" || duration === "q") return false;
  if (BEAMABLE_DURATIONS.has(duration)) return true;
  const beats = noteNotatedDurationBeats(note, measureBeats);
  return beats <= 0.5 + 1e-6;
}

function measureIndexFor(note: Note, measureBeats: number): number {
  return Math.max(0, Math.floor(note.time / measureBeats + 1e-9));
}

function noteIdSet(ids: readonly (string | { toString(): string })[]): Set<string> {
  return new Set(ids.map(String));
}

function setsIntersect(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  for (const id of a) {
    if (b.has(id)) return true;
  }
  return false;
}

function resolveMembers(input: {
  noteIds: readonly string[];
  instrumentId: string;
  tracks: Tracks;
  noteRouting: NoteRoutingState;
  voiceRouting: VoiceRoutingState;
  voiceDefinitions: readonly NotationVoiceDefinition[];
  document: CreateBeamJoinInput["document"];
  measureBeats: number;
  requireBeamable: boolean;
}): {
  notes: Note[];
  diagnostics: BeamOverrideDiagnostic[];
  voiceId: ReturnType<typeof asVoiceId> | null;
  instrumentId: InstrumentId | null;
} {
  const diagnostics: BeamOverrideDiagnostic[] = [];
  const uniqueIds = [...new Set(input.noteIds.map(String))];
  const notes: Note[] = [];

  for (const noteId of uniqueIds) {
    const note = findNote(input.tracks, noteId);
    if (!note) {
      diagnostics.push({
        code: "BEAM_OVERRIDE_MISSING_NOTE",
        noteId,
        message: `Note ${noteId} was not found`,
      });
      continue;
    }
    if (!noteBelongsToInstrument(note, input.instrumentId)) {
      diagnostics.push({
        code: "BEAM_OVERRIDE_INSTRUMENT_MISMATCH",
        noteId,
        message: `Note ${noteId} does not belong to ${input.instrumentId}`,
      });
      continue;
    }
    if (input.requireBeamable && !isBeamableDuration(note, input.measureBeats)) {
      diagnostics.push({
        code: "BEAM_NOTE_NOT_BEAMABLE",
        noteId,
        message: `Note ${noteId} duration is not beamable`,
      });
      continue;
    }
    notes.push(note);
  }

  const ordered = [...notes].sort(
    (a, b) => a.time - b.time || String(a.id).localeCompare(String(b.id))
  );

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
        code: "BEAM_VOICE_MISMATCH",
        noteId: note.id,
        message: `Could not resolve voice for note ${note.id}`,
      });
      continue;
    }
    voiceIds.add(String(resolved.voice.id));
    instrumentId = asInstrumentId(String(resolved.voice.instrumentId));
  }

  if (voiceIds.size > 1) {
    diagnostics.push({
      code: "BEAM_VOICE_MISMATCH",
      message: "Beamed notes must belong to the same semantic voice",
    });
  }

  return {
    notes: ordered,
    diagnostics,
    voiceId: voiceIds.size === 1 ? asVoiceId([...voiceIds][0]!) : null,
    instrumentId,
  };
}

function conflictsWithCrossStaff(
  memberSet: ReadonlySet<string>,
  crossStaffBeams: CrossStaffBeamState | null | undefined
): BeamOverrideDiagnostic | null {
  const beams = crossStaffBeams ?? emptyCrossStaffBeamState();
  for (const group of Object.values(beams.groups)) {
    if (setsIntersect(memberSet, noteIdSet(group.noteIds))) {
      return {
        code: "BEAM_OVERRIDE_CONFLICT",
        message:
          "Selection intersects an explicit cross-staff beam group (higher precedence)",
        overrideId: String(group.id),
      };
    }
  }
  return null;
}

function conflictsWithExistingOverrides(
  memberSet: ReadonlySet<string>,
  beamOverrides: BeamOverrideState,
  selfId: string,
  mode: "beam" | "break"
): BeamOverrideDiagnostic | null {
  for (const existing of Object.values(beamOverrides.overrides)) {
    if (String(existing.id) === selfId) continue;
    const existingSet = noteIdSet(existing.noteIds);
    if (!setsIntersect(memberSet, existingSet)) continue;
    if (existing.mode !== mode) {
      return {
        code: "BEAM_OVERRIDE_CONFLICT",
        overrideId: String(existing.id),
        message: "Selection intersects a conflicting beam override mode",
      };
    }
    return {
      code: "BEAM_GROUP_OVERLAP",
      overrideId: String(existing.id),
      message: "Selection overlaps another explicit beam override",
    };
  }
  return null;
}

/** Beam selected notes together (same-measure normal beam override). */
export function createBeamJoin(
  input: CreateBeamJoinInput
): BeamOverrideCommandResult {
  const uniqueIds = [...new Set(input.noteIds.map(String))];
  if (uniqueIds.length < 2) {
    return {
      beamOverrides: input.beamOverrides,
      changedOverrideIds: [],
      diagnostics: [
        {
          code: "BEAM_OVERRIDE_TOO_FEW_NOTES",
          message: "Beam join requires at least two notes",
        },
      ],
      changed: false,
    };
  }

  const resolved = resolveMembers({
    ...input,
    requireBeamable: true,
  });
  if (resolved.notes.length < 2 || resolved.voiceId == null) {
    return {
      beamOverrides: input.beamOverrides,
      changedOverrideIds: [],
      diagnostics: [
        ...resolved.diagnostics,
        ...(resolved.notes.length < 2
          ? [
              {
                code: "BEAM_OVERRIDE_TOO_FEW_NOTES" as const,
                message: "Beam join requires at least two beamable notes",
              },
            ]
          : []),
      ],
      changed: false,
    };
  }

  const measures = new Set(
    resolved.notes.map((note) => measureIndexFor(note, input.measureBeats))
  );
  if (measures.size !== 1) {
    return {
      beamOverrides: input.beamOverrides,
      changedOverrideIds: [],
      diagnostics: [
        {
          code: "BEAM_MEASURE_CONFLICT",
          message: "Normal beam overrides must stay within one measure",
        },
      ],
      changed: false,
    };
  }

  // Rhythmic ordering: require non-decreasing onsets (already sorted).
  for (let i = 0; i < resolved.notes.length - 1; i += 1) {
    if (resolved.notes[i + 1]!.time + TIME_EPS < resolved.notes[i]!.time) {
      return {
        beamOverrides: input.beamOverrides,
        changedOverrideIds: [],
        diagnostics: [
          {
            code: "BEAM_MEASURE_CONFLICT",
            message: "Beam members must be rhythmically ordered",
          },
        ],
        changed: false,
      };
    }
  }

  const memberIds = resolved.notes.map((note) => asNoteId(note.id));
  const memberSet = noteIdSet(memberIds);
  const crossConflict = conflictsWithCrossStaff(
    memberSet,
    input.crossStaffBeams
  );
  if (crossConflict) {
    return {
      beamOverrides: input.beamOverrides,
      changedOverrideIds: [],
      diagnostics: [crossConflict],
      changed: false,
    };
  }

  const instrumentId =
    resolved.instrumentId ?? asInstrumentId(String(input.instrumentId));
  const overrideId = buildStableBeamOverrideId(
    instrumentId,
    resolved.voiceId,
    memberIds,
    "beam"
  );

  const overlap = conflictsWithExistingOverrides(
    memberSet,
    input.beamOverrides,
    String(overrideId),
    "beam"
  );
  if (overlap) {
    return {
      beamOverrides: input.beamOverrides,
      changedOverrideIds: [],
      diagnostics: [overlap],
      changed: false,
    };
  }

  const existing = input.beamOverrides.overrides[String(overrideId)];
  if (
    existing &&
    existing.mode === "beam" &&
    existing.noteIds.length === memberIds.length &&
    existing.noteIds.every((id, index) => String(id) === String(memberIds[index]))
  ) {
    return {
      beamOverrides: input.beamOverrides,
      changedOverrideIds: [],
      diagnostics: [],
      changed: false,
    };
  }

  const override: BeamOverride = {
    relation: "beamOverride",
    id: overrideId,
    instrumentId,
    voiceId: resolved.voiceId,
    noteIds: memberIds,
    mode: "beam",
    origin: "explicit",
  };

  const next = cloneBeamOverrideState(input.beamOverrides);
  next.overrides[String(overrideId)] = override;
  return {
    beamOverrides: next,
    changedOverrideIds: [String(overrideId)],
    diagnostics: resolved.diagnostics,
    changed: true,
  };
}

/**
 * Break beam before each selected note (break markers).
 * Does not rewrite note data; auto beaming will not join across the marker.
 */
export function createBeamBreak(
  input: CreateBeamBreakInput
): BeamOverrideCommandResult {
  const uniqueIds = [...new Set(input.noteIds.map(String))];
  if (uniqueIds.length < 1) {
    return {
      beamOverrides: input.beamOverrides,
      changedOverrideIds: [],
      diagnostics: [
        {
          code: "BEAM_OVERRIDE_TOO_FEW_NOTES",
          message: "Beam break requires a selected note",
        },
      ],
      changed: false,
    };
  }

  const resolved = resolveMembers({
    ...input,
    requireBeamable: true,
  });
  if (resolved.notes.length < 1 || resolved.voiceId == null) {
    return {
      beamOverrides: input.beamOverrides,
      changedOverrideIds: [],
      diagnostics: [
        ...resolved.diagnostics,
        {
          code: "BEAM_NOTE_NOT_BEAMABLE",
          message: "No beamable notes available for beam break",
        },
      ],
      changed: false,
    };
  }

  const measures = new Set(
    resolved.notes.map((note) => measureIndexFor(note, input.measureBeats))
  );
  if (measures.size !== 1) {
    return {
      beamOverrides: input.beamOverrides,
      changedOverrideIds: [],
      diagnostics: [
        {
          code: "BEAM_MEASURE_CONFLICT",
          message: "Beam breaks must stay within one measure in this phase",
        },
      ],
      changed: false,
    };
  }

  const next = cloneBeamOverrideState(input.beamOverrides);
  const changedOverrideIds: string[] = [];
  const diagnostics = [...resolved.diagnostics];
  const instrumentId =
    resolved.instrumentId ?? asInstrumentId(String(input.instrumentId));

  for (const note of resolved.notes) {
    const memberIds = [asNoteId(note.id)];
    const memberSet = noteIdSet(memberIds);
    const crossConflict = conflictsWithCrossStaff(
      memberSet,
      input.crossStaffBeams
    );
    if (crossConflict) {
      diagnostics.push(crossConflict);
      continue;
    }

    const overrideId = buildStableBeamOverrideId(
      instrumentId,
      resolved.voiceId,
      memberIds,
      "break"
    );
    const overlap = conflictsWithExistingOverrides(
      memberSet,
      next,
      String(overrideId),
      "break"
    );
    if (overlap) {
      // Replacing a beam join that contains this note is a conflict; reject.
      diagnostics.push(overlap);
      continue;
    }

    const existing = next.overrides[String(overrideId)];
    if (existing && existing.mode === "break") continue;

    next.overrides[String(overrideId)] = {
      relation: "beamOverride",
      id: overrideId,
      instrumentId,
      voiceId: resolved.voiceId,
      noteIds: memberIds,
      mode: "break",
      origin: "explicit",
    };
    changedOverrideIds.push(String(overrideId));
  }

  return {
    beamOverrides: changedOverrideIds.length > 0 ? next : input.beamOverrides,
    changedOverrideIds,
    diagnostics,
    changed: changedOverrideIds.length > 0,
  };
}

/** Remove every explicit beam/break override intersecting the selection. */
export function removeBeamOverridesForNotes(
  input: RemoveBeamOverridesInput
): BeamOverrideCommandResult {
  if (input.noteIds.length === 0) {
    return {
      beamOverrides: input.beamOverrides,
      changedOverrideIds: [],
      diagnostics: [],
      changed: false,
    };
  }

  const selected = new Set(input.noteIds.map(String));
  const next = cloneBeamOverrideState(input.beamOverrides);
  const changedOverrideIds: string[] = [];

  for (const [id, override] of Object.entries(input.beamOverrides.overrides)) {
    if (override.noteIds.some((noteId) => selected.has(String(noteId)))) {
      delete next.overrides[id];
      changedOverrideIds.push(id);
    }
  }

  return {
    beamOverrides: changedOverrideIds.length > 0 ? next : input.beamOverrides,
    changedOverrideIds,
    diagnostics: [],
    changed: changedOverrideIds.length > 0,
  };
}

/** Restore automatic meter-based beaming by clearing intersecting overrides. */
export function restoreAutomaticBeaming(
  input: RemoveBeamOverridesInput
): BeamOverrideCommandResult {
  return removeBeamOverridesForNotes(input);
}
