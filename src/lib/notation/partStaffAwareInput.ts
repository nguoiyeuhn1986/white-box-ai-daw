import type {
  Note,
  NotationDuration,
  NotationStaffClef,
  TrackFamily,
  Tracks,
} from "@/types/music";
import { createNote } from "@/types/music";
import type { NoteRoutingState, NoteStaffAssignment } from "@/types/noteRouting";
import type {
  OrchestralScoreDocument,
  StaffId,
} from "@/types/orchestralScore";
import { asNoteId } from "@/types/orchestralScore";
import {
  findStaffForLegacyInstrument,
  pianoSplitStaffIndex,
} from "@/lib/orchestralScore/routing/noteStaffRouting";
import { CROSS_STAFF_SUPPORTED } from "@/lib/orchestralScore/routing/noteStaffRouting";
import type { LegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";

/**
 * Phase 2F.2C — staff-aware Current Part note / chord input.
 *
 * Routing precedence for new Piano/Harp notes:
 * 1. Explicit input targetStaffId (or input staff clef → staff)
 * 2. Current valid caret / sticky staff
 * 3. Existing valid routing (when reusing a note id)
 * 4. Pitch split
 * 5. Primary staff fallback
 *
 * Note creation and explicit routing assignment are atomic: either both
 * succeed or neither is returned. Cross-staff beams remain unsupported.
 */

export type Pitch = string;
export type NoteDuration = number;

export type StaffAwareChordNoteInput = {
  pitch: Pitch;
  duration: NoteDuration;
  targetStaffId?: StaffId;
};

export type StaffAwareInputDocument = Pick<
  OrchestralScoreDocument,
  "instruments" | "staves" | "staffTrackMappings"
>;

export type PartInputStaffSource =
  | "explicit"
  | "caret"
  | "routing"
  | "pitchSplit"
  | "primary"
  | "singleStaff";

export type ResolvedPartInputStaff = {
  staffId: StaffId | null;
  staffIndex: number;
  staffClef: NotationStaffClef;
  source: PartInputStaffSource;
};

export type ResolvePartInputStaffInput = {
  instrumentId: string;
  layout: LegacyPartStaffLayout;
  document: StaffAwareInputDocument | null;
  noteRouting: NoteRoutingState;
  pitch: Pitch;
  velocity?: number;
  /** 1. Explicit staff for this input event. */
  targetStaffId?: StaffId;
  /** 1b. Explicit clef from pointer / MIDI (mapped to staff). */
  inputStaffClef?: NotationStaffClef;
  /** 2. Sticky caret staff id when available. */
  caretStaffId?: StaffId;
  /** 2b. Sticky caret clef. */
  caretClef?: NotationStaffClef;
  /** 3. Existing note id whose routing may already be valid. */
  existingNoteId?: string;
};

export type StaffAwareNoteDraft = {
  pitch: Pitch;
  duration: NoteDuration;
  time: number;
  instrumentId: string;
  track: TrackFamily;
  velocity: number;
  writtenDuration?: NotationDuration;
  dotted?: boolean;
  dynamic?: string;
  accent?: boolean;
  isRest?: boolean;
  noteId?: string;
  targetStaffId?: StaffId;
  inputStaffClef?: NotationStaffClef;
  caretStaffId?: StaffId;
  caretClef?: NotationStaffClef;
};

export type CreateStaffAwarePartNoteInput = StaffAwareNoteDraft & {
  layout: LegacyPartStaffLayout;
  document: StaffAwareInputDocument | null;
  noteRouting: NoteRoutingState;
};

export type CreateStaffAwarePartNoteResult =
  | {
      ok: true;
      note: Note;
      noteRouting: NoteRoutingState;
      resolved: ResolvedPartInputStaff;
    }
  | {
      ok: false;
      code: "STAFF_AWARE_INPUT_ROUTING_FAILED";
      message: string;
    };

export type InsertStaffAwareChordInput = {
  notes: readonly StaffAwareChordNoteInput[];
  onsetTime: number;
  instrumentId: string;
  track: TrackFamily;
  velocity: number;
  /** Default staff for members without per-note targetStaffId. */
  chordDefaultStaffId?: StaffId;
  caretStaffId?: StaffId;
  caretClef?: NotationStaffClef;
  writtenDuration?: NotationDuration;
  dotted?: boolean;
  dynamic?: string;
  tracks: Tracks;
  noteRouting: NoteRoutingState;
  layout: LegacyPartStaffLayout;
  document: StaffAwareInputDocument | null;
};

export type InsertStaffAwareChordResult =
  | {
      ok: true;
      tracks: Tracks;
      noteRouting: NoteRoutingState;
      createdNotes: Note[];
      createdNoteIds: string[];
    }
  | {
      ok: false;
      code: "STAFF_AWARE_CHORD_ROUTING_FAILED" | "STAFF_AWARE_CHORD_EMPTY";
      message: string;
      tracks: Tracks;
      noteRouting: NoteRoutingState;
    };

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

function cloneTracksShallow(tracks: Tracks): Tracks {
  return {
    strings: tracks.strings.map((note) => ({ ...note })),
    woodwinds: tracks.woodwinds.map((note) => ({ ...note })),
    brass: tracks.brass.map((note) => ({ ...note })),
    percussion: tracks.percussion.map((note) => ({ ...note })),
  };
}

function staffBelongsToInstrument(
  document: StaffAwareInputDocument,
  instrumentId: string,
  staffId: StaffId
): boolean {
  const expected = findStaffForLegacyInstrument(document, instrumentId, 0);
  const staff = document.staves.find((slot) => slot.id === staffId);
  if (!staff) return false;
  if (!expected) {
    return document.staffTrackMappings.some(
      (mapping) =>
        mapping.legacyInstrumentId === instrumentId && mapping.staffId === staffId
    );
  }
  const instrument = document.instruments.find(
    (entry) =>
      entry.legacyTrackId === instrumentId || entry.templateKey === instrumentId
  );
  return instrument ? staff.instrumentId === instrument.id : false;
}

function clefForStaffIndex(
  layout: LegacyPartStaffLayout,
  staffIndex: number
): NotationStaffClef {
  return (
    layout.staves.find((slot) => slot.staffIndex === staffIndex)?.clef ??
    layout.staves[0]?.clef ??
    "treble"
  );
}

function staffIndexForClef(
  layout: LegacyPartStaffLayout,
  clef: NotationStaffClef
): number | undefined {
  return layout.staves.find((slot) => slot.clef === clef)?.staffIndex;
}

function resolveStaffIdForIndex(
  document: StaffAwareInputDocument | null,
  instrumentId: string,
  staffIndex: number
): StaffId | null {
  if (!document) return null;
  return findStaffForLegacyInstrument(document, instrumentId, staffIndex) ?? null;
}

function resolveFromStaffId(
  document: StaffAwareInputDocument | null,
  instrumentId: string,
  layout: LegacyPartStaffLayout,
  staffId: StaffId,
  source: PartInputStaffSource
): ResolvedPartInputStaff | null {
  if (!document || !staffBelongsToInstrument(document, instrumentId, staffId)) {
    return null;
  }
  const staff = document.staves.find((slot) => slot.id === staffId);
  if (!staff) return null;
  return {
    staffId,
    staffIndex: staff.staffIndex,
    staffClef: clefForStaffIndex(layout, staff.staffIndex),
    source,
  };
}

function resolveFromClef(
  document: StaffAwareInputDocument | null,
  instrumentId: string,
  layout: LegacyPartStaffLayout,
  clef: NotationStaffClef,
  source: PartInputStaffSource
): ResolvedPartInputStaff | null {
  const staffIndex = staffIndexForClef(layout, clef);
  if (staffIndex === undefined) return null;
  const staffId = resolveStaffIdForIndex(document, instrumentId, staffIndex);
  return {
    staffId,
    staffIndex,
    staffClef: clefForStaffIndex(layout, staffIndex),
    source,
  };
}

/**
 * Resolve the staff a new (or reused) Current Part note should occupy.
 */
export function resolvePartInputStaff(
  input: ResolvePartInputStaffInput
): ResolvedPartInputStaff {
  const primaryIndex = input.layout.staves[0]?.staffIndex ?? 0;
  const primaryClef = clefForStaffIndex(input.layout, primaryIndex);

  if (!input.layout.isPaired) {
    return {
      staffId: resolveStaffIdForIndex(input.document, input.instrumentId, primaryIndex),
      staffIndex: primaryIndex,
      staffClef: primaryClef,
      source: "singleStaff",
    };
  }

  if (input.targetStaffId) {
    const explicit = resolveFromStaffId(
      input.document,
      input.instrumentId,
      input.layout,
      input.targetStaffId,
      "explicit"
    );
    if (explicit) return explicit;
  }

  if (input.inputStaffClef) {
    const fromInputClef = resolveFromClef(
      input.document,
      input.instrumentId,
      input.layout,
      input.inputStaffClef,
      "explicit"
    );
    if (fromInputClef) return fromInputClef;
  }

  if (input.caretStaffId) {
    const fromCaretId = resolveFromStaffId(
      input.document,
      input.instrumentId,
      input.layout,
      input.caretStaffId,
      "caret"
    );
    if (fromCaretId) return fromCaretId;
  }

  if (input.caretClef) {
    const fromCaretClef = resolveFromClef(
      input.document,
      input.instrumentId,
      input.layout,
      input.caretClef,
      "caret"
    );
    if (fromCaretClef) return fromCaretClef;
  }

  if (input.existingNoteId) {
    const assignment = input.noteRouting.assignments[input.existingNoteId];
    if (assignment) {
      const fromRouting = resolveFromStaffId(
        input.document,
        input.instrumentId,
        input.layout,
        assignment.staffId,
        "routing"
      );
      if (fromRouting) return fromRouting;
    }
  }

  const splitIndex = pianoSplitStaffIndex({
    id: input.existingNoteId ?? "split",
    pitch: input.pitch,
    duration: 1,
    velocity: input.velocity ?? 1,
    time: 0,
    instrument: input.instrumentId,
  });
  const splitClef = clefForStaffIndex(input.layout, splitIndex);
  if (input.layout.staves.some((slot) => slot.staffIndex === splitIndex)) {
    return {
      staffId: resolveStaffIdForIndex(input.document, input.instrumentId, splitIndex),
      staffIndex: splitIndex,
      staffClef: splitClef,
      source: "pitchSplit",
    };
  }

  return {
    staffId: resolveStaffIdForIndex(input.document, input.instrumentId, primaryIndex),
    staffIndex: primaryIndex,
    staffClef: primaryClef,
    source: "primary",
  };
}

function withExplicitAssignment(
  noteRouting: NoteRoutingState,
  noteId: string,
  staffId: StaffId
): NoteRoutingState {
  const next = cloneNoteRouting(noteRouting);
  const typedNoteId = asNoteId(noteId);
  next.assignments[noteId] = {
    noteId: typedNoteId,
    staffId,
    origin: "explicit",
  };
  next.staleHeuristicNoteIds = next.staleHeuristicNoteIds.filter(
    (id) => id !== typedNoteId
  );
  return next;
}

/**
 * Create one note + explicit staff assignment atomically.
 * Paired instruments require a resolvable staffId; otherwise nothing is created.
 * Rests skip routing assignment (placement still uses resolved clef).
 */
export function createStaffAwarePartNote(
  input: CreateStaffAwarePartNoteInput
): CreateStaffAwarePartNoteResult {
  const resolved = resolvePartInputStaff({
    instrumentId: input.instrumentId,
    layout: input.layout,
    document: input.document,
    noteRouting: input.noteRouting,
    pitch: input.pitch,
    velocity: input.isRest ? 0 : input.velocity,
    targetStaffId: input.targetStaffId,
    inputStaffClef: input.inputStaffClef,
    caretStaffId: input.caretStaffId,
    caretClef: input.caretClef,
    existingNoteId: input.noteId,
  });

  if (input.layout.isPaired && !input.isRest && !resolved.staffId) {
    return {
      ok: false,
      code: "STAFF_AWARE_INPUT_ROUTING_FAILED",
      message: `Could not resolve a staff for paired instrument "${input.instrumentId}".`,
    };
  }

  const note = createNote({
    id: input.noteId,
    pitch: input.pitch,
    duration: input.duration,
    velocity: input.isRest ? 0 : input.velocity,
    time: input.time,
    instrument: input.instrumentId,
    track: input.track,
    staffClef: resolved.staffClef,
    writtenDuration: input.writtenDuration,
    dotted: input.dotted,
    dynamic: input.dynamic,
    accent: input.accent,
  });

  if (input.isRest || !resolved.staffId) {
    return {
      ok: true,
      note,
      noteRouting: input.noteRouting,
      resolved,
    };
  }

  return {
    ok: true,
    note,
    noteRouting: withExplicitAssignment(input.noteRouting, note.id, resolved.staffId),
    resolved,
  };
}

/**
 * Insert a chord as one pure transaction: all members succeed or none apply.
 * Members resolve staff independently; chordDefaultStaffId is the per-chord default.
 * Existing track notes (and their assignments) are preserved untouched.
 * Does not attach cross-staff beam metadata (`CROSS_STAFF_SUPPORTED` stays false).
 */
export function insertStaffAwareChordNotes(
  input: InsertStaffAwareChordInput
): InsertStaffAwareChordResult {
  if (input.notes.length === 0) {
    return {
      ok: false,
      code: "STAFF_AWARE_CHORD_EMPTY",
      message: "Chord input requires at least one note.",
      tracks: input.tracks,
      noteRouting: input.noteRouting,
    };
  }

  // Cross-staff beams are intentionally unsupported for Current Part chords.
  void CROSS_STAFF_SUPPORTED;

  let noteRouting = input.noteRouting;
  const createdNotes: Note[] = [];

  for (const member of input.notes) {
    const created = createStaffAwarePartNote({
      pitch: member.pitch,
      duration: member.duration,
      time: input.onsetTime,
      instrumentId: input.instrumentId,
      track: input.track,
      velocity: input.velocity,
      writtenDuration: input.writtenDuration,
      dotted: input.dotted,
      dynamic: input.dynamic,
      targetStaffId: member.targetStaffId ?? input.chordDefaultStaffId,
      caretStaffId: input.caretStaffId,
      caretClef: input.caretClef,
      layout: input.layout,
      document: input.document,
      noteRouting,
    });

    if (!created.ok) {
      return {
        ok: false,
        code: "STAFF_AWARE_CHORD_ROUTING_FAILED",
        message: created.message,
        tracks: input.tracks,
        noteRouting: input.noteRouting,
      };
    }

    createdNotes.push(created.note);
    noteRouting = created.noteRouting;
  }

  const tracks = cloneTracksShallow(input.tracks);
  tracks[input.track] = [...tracks[input.track], ...createdNotes];

  return {
    ok: true,
    tracks,
    noteRouting,
    createdNotes,
    createdNoteIds: createdNotes.map((note) => note.id),
  };
}
