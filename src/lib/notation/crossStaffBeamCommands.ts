/**
 * Phase 2F.3F — Pure explicit cross-staff beam create/remove commands.
 * Never mutates tracks, noteRouting, voiceRouting, placements, pitch, time, or duration.
 * Never infers beams from pitch or staff crossing.
 */

import type { Note, Tracks, TrackFamily, NotationDuration } from "@/types/music";
import type { NoteRoutingState } from "@/types/noteRouting";
import type {
  InstrumentId,
  NoteId,
  OrchestralScoreDocument,
  StaffId,
} from "@/types/orchestralScore";
import { asInstrumentId, asNoteId, asStaffId, asVoiceId } from "@/types/orchestralScore";
import { resolveCanonicalInstrumentId } from "@/lib/instrumentRegistry/canonicalInstruments";
import {
  isTwoStaffInstrument,
  resolveStaffForNote,
} from "@/lib/orchestralScore/routing/noteStaffRouting";
import { TWO_STAFF_TEMPLATE_KEYS } from "@/lib/orchestralScore/templates/instrumentStaffTemplates";
import {
  beatsToNotationDuration,
  durationToBeats,
  noteNotatedDurationBeats,
} from "@/lib/notationUtils";
import type {
  NotationVoiceDefinition,
  VoiceRoutingState,
} from "@/lib/notation/voices/types";
import { resolveNoteVoice } from "@/lib/notation/voices/resolveNoteVoice";
import type { CrossStaffPlacementState } from "@/types/crossStaffPlacement";
import { emptyCrossStaffPlacementState } from "@/types/crossStaffPlacement";
import { resolveDisplayStaffForNote } from "@/lib/notation/crossStaffPlacement";
import type {
  CrossStaffBeamDiagnostic,
  CrossStaffBeamGroup,
  CrossStaffBeamState,
  CrossStaffBeamStemDirection,
} from "@/types/crossStaffBeam";
import {
  cloneCrossStaffBeamState,
  emptyCrossStaffBeamState,
} from "@/types/crossStaffBeam";
import { buildStableCrossStaffBeamGroupId } from "@/lib/notation/crossStaffBeamIds";

export type CrossStaffBeamCommandResult = {
  crossStaffBeams: CrossStaffBeamState;
  changedGroupIds: string[];
  diagnostics: CrossStaffBeamDiagnostic[];
  changed: boolean;
};

export type CreateCrossStaffBeamInput = {
  noteIds: readonly string[];
  instrumentId: string;
  tracks: Tracks;
  noteRouting: NoteRoutingState;
  voiceRouting: VoiceRoutingState;
  voiceDefinitions: readonly NotationVoiceDefinition[];
  crossStaffPlacements: CrossStaffPlacementState;
  crossStaffBeams: CrossStaffBeamState;
  document: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "staffTrackMappings"
  >;
  measureBeats: number;
  stemDirection?: CrossStaffBeamStemDirection;
};

export type RemoveCrossStaffBeamsInput = {
  noteIds: readonly string[];
  crossStaffBeams: CrossStaffBeamState;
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

function findInstrumentDefinition(
  document: CreateCrossStaffBeamInput["document"],
  instrumentId: string
) {
  const canonical = resolveCanonicalInstrumentId(instrumentId);
  return document.instruments.find(
    (instrument) =>
      instrument.legacyTrackId === instrumentId ||
      instrument.templateKey === instrumentId ||
      instrument.legacyTrackId === canonical ||
      instrument.templateKey === canonical
  );
}

function isPairedPartInstrument(
  document: CreateCrossStaffBeamInput["document"],
  instrumentId: string
): boolean {
  const instrument = findInstrumentDefinition(document, instrumentId);
  if (!instrument) return false;
  if (isTwoStaffInstrument(instrument)) return true;
  if (TWO_STAFF_TEMPLATE_KEYS.has(instrument.templateKey)) return true;
  return (
    document.staves.filter((staff) => staff.instrumentId === instrument.id)
      .length >= 2
  );
}

function isBeamableNote(note: Note, measureBeats: number): boolean {
  if (note.velocity === 0) return false;
  const duration =
    note.writtenDuration ??
    beatsToNotationDuration(note.duration, measureBeats);
  // Dotted eighth/sixteenth remain beamable; whole/half/quarter are not.
  if (duration === "w" || duration === "h" || duration === "q") return false;
  if (BEAMABLE_DURATIONS.has(duration)) return true;
  const beats = noteNotatedDurationBeats(note, measureBeats);
  return beats <= 0.5 + 1e-6;
}

function measureIndexForNote(note: Note, measureBeats: number): number {
  return Math.max(0, Math.floor(note.time / measureBeats + 1e-9));
}

/**
 * Create one explicit cross-staff beam group from the selection.
 * Rejects rather than silently merging or replacing conflicting membership.
 */
export function createCrossStaffBeam(
  input: CreateCrossStaffBeamInput
): CrossStaffBeamCommandResult {
  const diagnostics: CrossStaffBeamDiagnostic[] = [];
  const uniqueIds = [...new Set(input.noteIds.map(String))];

  if (uniqueIds.length < 2) {
    return {
      crossStaffBeams: input.crossStaffBeams,
      changedGroupIds: [],
      diagnostics: [
        {
          code: "CROSS_STAFF_BEAM_TOO_FEW_NOTES",
          message: "Cross-staff beam requires at least two eligible notes",
        },
      ],
      changed: false,
    };
  }

  if (!isPairedPartInstrument(input.document, input.instrumentId)) {
    return {
      crossStaffBeams: input.crossStaffBeams,
      changedGroupIds: [],
      diagnostics: [
        {
          code: "CROSS_STAFF_BEAM_INSTRUMENT_MISMATCH",
          message:
            "Cross-staff beams require a paired-staff instrument (Piano/Harp)",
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
        code: "CROSS_STAFF_BEAM_INSTRUMENT_MISMATCH",
        noteId,
        message: `Note ${noteId} was not found`,
      });
      continue;
    }
    if (!noteBelongsToInstrument(note, input.instrumentId)) {
      diagnostics.push({
        code: "CROSS_STAFF_BEAM_INSTRUMENT_MISMATCH",
        noteId,
        message: `Note ${noteId} does not belong to ${input.instrumentId}`,
      });
      continue;
    }
    notes.push(note);
  }

  if (notes.length < 2) {
    return {
      crossStaffBeams: input.crossStaffBeams,
      changedGroupIds: [],
      diagnostics: [
        ...diagnostics,
        {
          code: "CROSS_STAFF_BEAM_TOO_FEW_NOTES",
          message: "Cross-staff beam requires at least two eligible notes",
        },
      ],
      changed: false,
    };
  }

  // Resolve voices — all must share one VoiceId.
  const voiceIds = new Set<string>();
  const homeStaffIds = new Set<string>();
  const measureIndexes = new Set<number>();
  const displayStaffIds = new Set<string>();
  let instrumentId: InstrumentId | null = null;

  for (const note of notes) {
    if (!isBeamableNote(note, input.measureBeats)) {
      diagnostics.push({
        code: "CROSS_STAFF_BEAM_DURATION_UNSUPPORTED",
        noteId: note.id,
        message: `Note ${note.id} duration is not beamable`,
      });
      continue;
    }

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
        code: "CROSS_STAFF_BEAM_VOICE_MISMATCH",
        noteId: note.id,
        message: `Could not resolve voice for note ${note.id}`,
      });
      continue;
    }

    voiceIds.add(String(resolved.voice.id));
    homeStaffIds.add(String(resolved.voice.homeStaffId));
    measureIndexes.add(measureIndexForNote(note, input.measureBeats));
    instrumentId = asInstrumentId(String(resolved.voice.instrumentId));

    const display = resolveDisplayStaffForNote({
      note,
      document: input.document,
      noteRouting: input.noteRouting,
      crossStaffPlacements:
        input.crossStaffPlacements ?? emptyCrossStaffPlacementState(),
    });
    displayStaffIds.add(String(display.staffId));
  }

  const eligible = notes.filter((note) =>
    isBeamableNote(note, input.measureBeats)
  );
  if (eligible.length < 2) {
    return {
      crossStaffBeams: input.crossStaffBeams,
      changedGroupIds: [],
      diagnostics: [
        ...diagnostics,
        {
          code: "CROSS_STAFF_BEAM_TOO_FEW_NOTES",
          message: "Cross-staff beam requires at least two beamable notes",
        },
      ],
      changed: false,
    };
  }

  if (voiceIds.size !== 1) {
    return {
      crossStaffBeams: input.crossStaffBeams,
      changedGroupIds: [],
      diagnostics: [
        ...diagnostics,
        {
          code: "CROSS_STAFF_BEAM_VOICE_MISMATCH",
          message: "All beamed notes must belong to the same voice",
        },
      ],
      changed: false,
    };
  }

  if (measureIndexes.size !== 1) {
    return {
      crossStaffBeams: input.crossStaffBeams,
      changedGroupIds: [],
      diagnostics: [
        ...diagnostics,
        {
          code: "CROSS_STAFF_BEAM_MEASURE_CONFLICT",
          message: "Cross-staff beams must stay within a single measure",
        },
      ],
      changed: false,
    };
  }

  // Stable rhythmic order: onset, then note id.
  const ordered = [...eligible].sort(
    (a, b) => a.time - b.time || String(a.id).localeCompare(String(b.id))
  );
  const orderedIds = ordered.map((note) => asNoteId(note.id));
  const voiceId = asVoiceId([...voiceIds][0]!);
  const homeStaffId = asStaffId([...homeStaffIds][0]!);
  const resolvedInstrumentId =
    instrumentId ?? asInstrumentId(String(input.instrumentId));

  const groupId = buildStableCrossStaffBeamGroupId(
    resolvedInstrumentId,
    voiceId,
    orderedIds
  );

  // Reject if any member already belongs to a different explicit group.
  for (const existing of Object.values(input.crossStaffBeams.groups)) {
    if (String(existing.id) === String(groupId)) continue;
    const overlap = existing.noteIds.some((noteId) =>
      orderedIds.some((id) => String(id) === String(noteId))
    );
    if (overlap) {
      return {
        crossStaffBeams: input.crossStaffBeams,
        changedGroupIds: [],
        diagnostics: [
          {
            code: "CROSS_STAFF_BEAM_VOICE_MISMATCH",
            groupId: String(existing.id),
            message:
              "Selected notes already belong to another explicit beam group",
          },
        ],
        changed: false,
      };
    }
  }

  const existing = input.crossStaffBeams.groups[String(groupId)];
  if (
    existing &&
    existing.noteIds.map(String).join(",") === orderedIds.map(String).join(",")
  ) {
    return {
      crossStaffBeams: input.crossStaffBeams,
      changedGroupIds: [],
      diagnostics: [],
      changed: false,
    };
  }

  const group: CrossStaffBeamGroup = {
    id: groupId,
    instrumentId: resolvedInstrumentId,
    voiceId,
    noteIds: orderedIds,
    homeStaffId,
    stemDirection: input.stemDirection ?? "auto",
    origin: "explicit",
  };

  const next = cloneCrossStaffBeamState(input.crossStaffBeams);
  next.groups[String(groupId)] = group;

  // displayStaffIds may span one or both staves — both are valid for an explicit group.
  void displayStaffIds;
  void durationToBeats;

  return {
    crossStaffBeams: next,
    changedGroupIds: [String(groupId)],
    diagnostics,
    changed: true,
  };
}

/**
 * Remove every explicit beam group that contains any of the selected notes.
 */
export function removeCrossStaffBeamsForNotes(
  input: RemoveCrossStaffBeamsInput
): CrossStaffBeamCommandResult {
  if (input.noteIds.length === 0) {
    return {
      crossStaffBeams: input.crossStaffBeams,
      changedGroupIds: [],
      diagnostics: [],
      changed: false,
    };
  }

  const selected = new Set(input.noteIds.map(String));
  const next = cloneCrossStaffBeamState(input.crossStaffBeams);
  const changedGroupIds: string[] = [];

  for (const [id, group] of Object.entries(input.crossStaffBeams.groups)) {
    if (group.noteIds.some((noteId) => selected.has(String(noteId)))) {
      delete next.groups[id];
      changedGroupIds.push(id);
    }
  }

  return {
    crossStaffBeams: changedGroupIds.length > 0 ? next : input.crossStaffBeams,
    changedGroupIds,
    diagnostics: [],
    changed: changedGroupIds.length > 0,
  };
}

export { emptyCrossStaffBeamState };
