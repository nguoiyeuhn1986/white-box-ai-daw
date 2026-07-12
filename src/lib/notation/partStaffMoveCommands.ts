import type { Note, NotationStaffClef, Tracks, TrackFamily } from "@/types/music";
import type { NoteRoutingState, NoteStaffAssignment } from "@/types/noteRouting";
import type {
  OrchestralScoreDocument,
  StaffDefinition,
  StaffId,
} from "@/types/orchestralScore";
import { asNoteId } from "@/types/orchestralScore";
import { resolveCanonicalInstrumentId } from "@/lib/instrumentRegistry/canonicalInstruments";
import {
  findStaffForLegacyInstrument,
  isTwoStaffInstrument,
  resolveStaffForNote,
} from "@/lib/orchestralScore/routing/noteStaffRouting";
import { TWO_STAFF_TEMPLATE_KEYS } from "@/lib/orchestralScore/templates/instrumentStaffTemplates";

/**
 * Phase 2F.2A — pure paired-staff move commands (Current Part Piano/Harp).
 *
 * Audit (editing path today):
 * - New notes: hit clef / MIDI threshold → `staffClef` + explicit `assignNoteToPartStaff`.
 * - Chords: routing is per-note (`resolveStaffClefForPartNote`), never per-chord.
 * - Re-pitch: does not rewrite explicit assignments; resolve order protects them.
 * - Selection/caret/hit: store clef / staffIndex, not `staffId`.
 * - `NotationHistorySnapshot` clones full `noteRouting` with tracks.
 * - System content hash fingerprints `staffClef`; render revision includes routing.
 *
 * This module only produces immutable track + routing patches. No UI wiring.
 */

export type StaffMoveDiagnosticCode =
  | "STAFF_MOVE_UNSUPPORTED_INSTRUMENT"
  | "STAFF_MOVE_NOTE_NOT_FOUND"
  | "STAFF_MOVE_WRONG_INSTRUMENT"
  | "STAFF_MOVE_TARGET_NOT_FOUND"
  | "STAFF_MOVE_ALREADY_ASSIGNED";

export type StaffMoveDiagnostic = {
  code: StaffMoveDiagnosticCode;
  noteId?: string;
  message: string;
};

export type StaffMoveResult = {
  tracks: Tracks;
  noteRouting: NoteRoutingState;
  movedNoteIds: string[];
  diagnostics: StaffMoveDiagnostic[];
  changed: boolean;
};

export type MoveNotesToPartStaffInput = {
  noteIds: readonly string[];
  instrumentId: string;
  targetStaffId: StaffId;
  tracks: Tracks;
  noteRouting: NoteRoutingState;
  document: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "staffTrackMappings"
  >;
};

const TRACK_FAMILIES: TrackFamily[] = [
  "strings",
  "woodwinds",
  "brass",
  "percussion",
];

function cloneTracksShallow(tracks: Tracks): Tracks {
  return {
    strings: tracks.strings.map((note) => ({ ...note })),
    woodwinds: tracks.woodwinds.map((note) => ({ ...note })),
    brass: tracks.brass.map((note) => ({ ...note })),
    percussion: tracks.percussion.map((note) => ({ ...note })),
  };
}

function cloneNoteRouting(routing: NoteRoutingState): NoteRoutingState {
  const assignments: Record<string, NoteStaffAssignment> = {};
  for (const [noteId, assignment] of Object.entries(routing.assignments)) {
    assignments[noteId] = { ...assignment };
  }
  return {
    assignments,
    contentFingerprint: routing.contentFingerprint,
    staleHeuristicNoteIds: [...routing.staleHeuristicNoteIds],
  };
}

function findNoteLocation(
  tracks: Tracks,
  noteId: string
): { family: TrackFamily; index: number; note: Note } | null {
  for (const family of TRACK_FAMILIES) {
    const index = tracks[family].findIndex((note) => note.id === noteId);
    if (index >= 0) {
      return { family, index, note: tracks[family][index]! };
    }
  }
  return null;
}

function findInstrumentDefinition(
  document: MoveNotesToPartStaffInput["document"],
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
  document: MoveNotesToPartStaffInput["document"],
  instrumentId: string
): boolean {
  const instrument = findInstrumentDefinition(document, instrumentId);
  if (isTwoStaffInstrument(instrument)) return true;
  const canonical = resolveCanonicalInstrumentId(instrumentId);
  return (
    TWO_STAFF_TEMPLATE_KEYS.has(instrumentId) ||
    TWO_STAFF_TEMPLATE_KEYS.has(canonical)
  );
}

function resolveTargetStaff(
  document: MoveNotesToPartStaffInput["document"],
  instrumentId: string,
  targetStaffId: StaffId
): StaffDefinition | undefined {
  const instrument = findInstrumentDefinition(document, instrumentId);
  const staff = document.staves.find((slot) => slot.id === targetStaffId);
  if (!staff) return undefined;
  if (instrument && staff.instrumentId !== instrument.id) return undefined;
  if (!instrument) {
    // Fallback: staff must still belong to a two-staff legacy id via mapping.
    const mapped = findStaffForLegacyInstrument(document, instrumentId, staff.staffIndex);
    if (mapped !== targetStaffId) return undefined;
  }
  return staff;
}

function asPartStaffClef(clef: StaffDefinition["defaultClef"]): NotationStaffClef {
  return clef as NotationStaffClef;
}

function noteBelongsToInstrument(note: Note, instrumentId: string): boolean {
  const canonical = resolveCanonicalInstrumentId(instrumentId);
  const noteCanonical = resolveCanonicalInstrumentId(note.instrument);
  return (
    note.instrument === instrumentId ||
    note.instrument === canonical ||
    noteCanonical === instrumentId ||
    noteCanonical === canonical
  );
}

function currentStaffIdForNote(
  note: Note,
  instrumentId: string,
  noteRouting: NoteRoutingState,
  document: MoveNotesToPartStaffInput["document"]
): StaffId | undefined {
  const assignment = noteRouting.assignments[note.id];
  if (assignment) return assignment.staffId;

  if (note.staffClef) {
    const instrument = findInstrumentDefinition(document, instrumentId);
    if (instrument) {
      const byClef = document.staves.find(
        (staff) =>
          staff.instrumentId === instrument.id &&
          staff.defaultClef === note.staffClef
      );
      if (byClef) return byClef.id;
    }
  }

  return resolveStaffForNote(note, document, noteRouting);
}

/**
 * Move selected Current Part notes onto an explicit paired-staff slot.
 * Pure: never mutates inputs; returns diagnostics instead of throwing.
 */
export function moveNotesToPartStaff(
  input: MoveNotesToPartStaffInput
): StaffMoveResult {
  const diagnostics: StaffMoveDiagnostic[] = [];
  const movedNoteIds: string[] = [];

  if (!isPairedPartInstrument(input.document, input.instrumentId)) {
    diagnostics.push({
      code: "STAFF_MOVE_UNSUPPORTED_INSTRUMENT",
      message: `Instrument "${input.instrumentId}" is not a paired-staff Current Part target.`,
    });
    return {
      tracks: input.tracks,
      noteRouting: input.noteRouting,
      movedNoteIds,
      diagnostics,
      changed: false,
    };
  }

  const targetStaff = resolveTargetStaff(
    input.document,
    input.instrumentId,
    input.targetStaffId
  );
  if (!targetStaff) {
    diagnostics.push({
      code: "STAFF_MOVE_TARGET_NOT_FOUND",
      message: `Target staff "${input.targetStaffId}" is not a valid staff for "${input.instrumentId}".`,
    });
    return {
      tracks: input.tracks,
      noteRouting: input.noteRouting,
      movedNoteIds,
      diagnostics,
      changed: false,
    };
  }

  const nextTracks = cloneTracksShallow(input.tracks);
  const nextRouting = cloneNoteRouting(input.noteRouting);
  const targetClef = asPartStaffClef(targetStaff.defaultClef);

  for (const noteId of input.noteIds) {
    const location = findNoteLocation(nextTracks, noteId);
    if (!location) {
      diagnostics.push({
        code: "STAFF_MOVE_NOTE_NOT_FOUND",
        noteId,
        message: `Note "${noteId}" was not found in tracks.`,
      });
      continue;
    }

    const { family, index, note } = location;
    if (!noteBelongsToInstrument(note, input.instrumentId)) {
      diagnostics.push({
        code: "STAFF_MOVE_WRONG_INSTRUMENT",
        noteId,
        message: `Note "${noteId}" belongs to "${note.instrument}", not "${input.instrumentId}".`,
      });
      continue;
    }

    const currentStaffId = currentStaffIdForNote(
      note,
      input.instrumentId,
      nextRouting,
      input.document
    );
    if (currentStaffId === input.targetStaffId) {
      diagnostics.push({
        code: "STAFF_MOVE_ALREADY_ASSIGNED",
        noteId,
        message: `Note "${noteId}" is already on the target staff.`,
      });
      continue;
    }

    const typedNoteId = asNoteId(noteId);
    nextRouting.assignments[noteId] = {
      noteId: typedNoteId,
      staffId: input.targetStaffId,
      origin: "explicit",
    };
    nextRouting.staleHeuristicNoteIds = nextRouting.staleHeuristicNoteIds.filter(
      (id) => id !== typedNoteId
    );

    // Compatibility field for Current Part layout / system content hash.
    if (note.staffClef !== targetClef) {
      nextTracks[family][index] = { ...note, staffClef: targetClef };
    }

    movedNoteIds.push(noteId);
  }

  const changed = movedNoteIds.length > 0;
  if (!changed) {
    return {
      tracks: input.tracks,
      noteRouting: input.noteRouting,
      movedNoteIds,
      diagnostics,
      changed: false,
    };
  }

  return {
    tracks: nextTracks,
    noteRouting: nextRouting,
    movedNoteIds,
    diagnostics,
    changed: true,
  };
}
