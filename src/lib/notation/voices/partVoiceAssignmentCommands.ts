import type { Note, Tracks, TrackFamily } from "@/types/music";
import type { NoteRoutingState } from "@/types/noteRouting";
import type {
  OrchestralScoreDocument,
  StaffId,
  VoiceId,
} from "@/types/orchestralScore";
import { asNoteId, asVoiceId } from "@/types/orchestralScore";
import { resolveCanonicalInstrumentId } from "@/lib/instrumentRegistry/canonicalInstruments";
import { resolveStaffForNote } from "@/lib/orchestralScore/routing/noteStaffRouting";
import type {
  NoteVoiceAssignment,
  NotationVoiceDefinition,
  VoiceOrdinal,
  VoiceRoutingState,
} from "@/lib/notation/voices/types";
import { emptyVoiceRoutingState } from "@/lib/notation/voices/buildDefaultVoices";
import { resolveNoteVoice } from "@/lib/notation/voices/resolveNoteVoice";

/**
 * Phase 2F.3B — explicit Voice 1–4 assignment (pure).
 * Never mutates tracks, noteRouting, pitch, time, duration, staff, or clef.
 */

export type VoiceEditingDiagnosticCode =
  | "VOICE_ASSIGNMENT_NOTE_NOT_FOUND"
  | "VOICE_ASSIGNMENT_WRONG_INSTRUMENT"
  | "VOICE_ASSIGNMENT_STAFF_NOT_FOUND"
  | "VOICE_ASSIGNMENT_TARGET_NOT_FOUND"
  | "VOICE_ASSIGNMENT_TARGET_DISABLED"
  | "VOICE_ASSIGNMENT_ALREADY_ASSIGNED"
  | "VOICE_ASSIGNMENT_UNSUPPORTED_INSTRUMENT";

export type VoiceEditingDiagnostic = {
  code: VoiceEditingDiagnosticCode;
  noteId?: string;
  message: string;
};

export type VoiceAssignmentResult = {
  voiceRouting: VoiceRoutingState;
  changedNoteIds: ReturnType<typeof asNoteId>[];
  unchangedNoteIds: ReturnType<typeof asNoteId>[];
  diagnostics: VoiceEditingDiagnostic[];
  changed: boolean;
};

export type AssignNotesToVoiceInput = {
  noteIds: readonly string[];
  /** Exact voice definition to assign (same id for every selected note). */
  targetVoiceId: VoiceId | string;
  instrumentId: string;
  tracks: Tracks;
  noteRouting: NoteRoutingState;
  voiceRouting: VoiceRoutingState;
  voiceDefinitions: readonly NotationVoiceDefinition[];
  document?: Pick<OrchestralScoreDocument, "instruments">;
};

export type AssignNotesToVoiceOrdinalInput = {
  noteIds: readonly string[];
  targetOrdinal: VoiceOrdinal;
  instrumentId: string;
  tracks: Tracks;
  noteRouting: NoteRoutingState;
  voiceRouting: VoiceRoutingState;
  voiceDefinitions: readonly NotationVoiceDefinition[];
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

function cloneVoiceRouting(routing: VoiceRoutingState): VoiceRoutingState {
  const assignments: Record<string, NoteVoiceAssignment> = {};
  for (const [noteId, assignment] of Object.entries(routing.assignments)) {
    assignments[noteId] = { ...assignment };
  }
  return { assignments };
}

function findNote(tracks: Tracks, noteId: string): Note | null {
  for (const family of TRACK_FAMILIES) {
    const hit = tracks[family].find((note) => note.id === noteId);
    if (hit) return hit;
  }
  return null;
}

function noteBelongsToInstrument(
  note: Note,
  instrumentId: string,
  document?: Pick<OrchestralScoreDocument, "instruments">
): boolean {
  const canonical = resolveCanonicalInstrumentId(instrumentId);
  const instrument = document?.instruments.find(
    (candidate) =>
      String(candidate.id) === instrumentId ||
      candidate.legacyTrackId === instrumentId ||
      candidate.templateKey === instrumentId ||
      candidate.legacyTrackId === canonical ||
      candidate.templateKey === canonical
  );
  return (
    note.instrument === instrumentId ||
    note.instrument === canonical ||
    resolveCanonicalInstrumentId(note.instrument) === canonical ||
    (instrument !== undefined &&
      (note.instrument === String(instrument.id) ||
        note.instrument === instrument.legacyTrackId ||
        note.instrument === instrument.templateKey))
  );
}

function findVoice(
  definitions: readonly NotationVoiceDefinition[],
  voiceId: VoiceId | string
): NotationVoiceDefinition | undefined {
  const id = String(voiceId);
  return definitions.find((voice) => String(voice.id) === id);
}

function findOrdinalVoiceOnStaff(
  definitions: readonly NotationVoiceDefinition[],
  staffId: StaffId,
  ordinal: VoiceOrdinal
): NotationVoiceDefinition | undefined {
  return definitions.find(
    (voice) =>
      voice.enabled &&
      voice.ordinal === ordinal &&
      String(voice.homeStaffId) === String(staffId)
  );
}

function emptyResult(
  voiceRouting: VoiceRoutingState,
  diagnostics: VoiceEditingDiagnostic[] = []
): VoiceAssignmentResult {
  return {
    voiceRouting,
    changedNoteIds: [],
    unchangedNoteIds: [],
    diagnostics,
    changed: false,
  };
}

/**
 * Assign selected notes to an exact VoiceId without changing staff/content.
 */
export function assignNotesToVoice(
  input: AssignNotesToVoiceInput
): VoiceAssignmentResult {
  const target = findVoice(input.voiceDefinitions, input.targetVoiceId);
  if (!target) {
    return emptyResult(input.voiceRouting, [
      {
        code: "VOICE_ASSIGNMENT_TARGET_NOT_FOUND",
        message: `Target voice ${input.targetVoiceId} is not in the part catalog`,
      },
    ]);
  }
  if (!target.enabled) {
    return emptyResult(input.voiceRouting, [
      {
        code: "VOICE_ASSIGNMENT_TARGET_DISABLED",
        message: `Target voice ${target.id} is disabled`,
      },
    ]);
  }

  const activeCanonical = resolveCanonicalInstrumentId(input.instrumentId);
  const catalogInstrument = String(target.instrumentId);
  const catalogCanonical = resolveCanonicalInstrumentId(catalogInstrument);
  // Target was already resolved from the caller-supplied part catalog.
  // Accept legacy/"piano" keys, canonical aliases, and OrchestralScoreDocument
  // instrument.id hashes used by resolvePartVoiceCatalog.
  const instrumentOk =
    catalogInstrument === input.instrumentId ||
    catalogInstrument === activeCanonical ||
    catalogCanonical === activeCanonical ||
    catalogCanonical === input.instrumentId ||
    input.voiceDefinitions.some(
      (voice) =>
        String(voice.instrumentId) === input.instrumentId ||
        String(voice.instrumentId) === activeCanonical ||
        resolveCanonicalInstrumentId(String(voice.instrumentId)) ===
          activeCanonical
    ) ||
    // Definitions set is the part scope: target membership is the gate when
    // ids are branded as document InstrumentIds rather than legacy track keys.
    input.voiceDefinitions.some(
      (voice) => String(voice.id) === String(target.id)
    );
  if (!instrumentOk) {
    return emptyResult(input.voiceRouting, [
      {
        code: "VOICE_ASSIGNMENT_UNSUPPORTED_INSTRUMENT",
        message: "Target voice does not belong to the active instrument",
      },
    ]);
  }

  // Deterministic order
  const noteIds = [...input.noteIds].sort((a, b) => a.localeCompare(b));
  const next = cloneVoiceRouting(input.voiceRouting);
  const changedNoteIds: ReturnType<typeof asNoteId>[] = [];
  const unchangedNoteIds: ReturnType<typeof asNoteId>[] = [];
  const diagnostics: VoiceEditingDiagnostic[] = [];
  const targetId = asVoiceId(String(target.id));

  for (const rawId of noteIds) {
    const noteId = asNoteId(rawId);
    const note = findNote(input.tracks, rawId);
    if (!note) {
      diagnostics.push({
        code: "VOICE_ASSIGNMENT_NOTE_NOT_FOUND",
        noteId: rawId,
        message: `Note ${rawId} not found`,
      });
      continue;
    }
    if (!noteBelongsToInstrument(note, input.instrumentId, input.document)) {
      diagnostics.push({
        code: "VOICE_ASSIGNMENT_WRONG_INSTRUMENT",
        noteId: rawId,
        message: `Note ${rawId} belongs to ${note.instrument}, not ${input.instrumentId}`,
      });
      unchangedNoteIds.push(noteId);
      continue;
    }

    const current = resolveNoteVoice({
      noteId,
      voiceRouting: input.voiceRouting,
      voices: input.voiceDefinitions,
      preferredHomeStaffId: target.homeStaffId,
    });
    if (
      current &&
      !current.synthesized &&
      String(current.assignment.voiceId) === String(targetId)
    ) {
      diagnostics.push({
        code: "VOICE_ASSIGNMENT_ALREADY_ASSIGNED",
        noteId: rawId,
        message: `Note ${rawId} already on voice ${targetId}`,
      });
      unchangedNoteIds.push(noteId);
      continue;
    }
    // Also treat synthesized Voice 1 matching target as no-op when already Voice 1
    if (
      current &&
      String(current.voice.id) === String(targetId) &&
      current.assignment.origin === "fallback" &&
      !input.voiceRouting.assignments[String(noteId)]
    ) {
      // Writing explicit assignment from implicit Voice 1 is still a change
      // only if we want explicit origin — product: moving to existing voice is no-op.
      diagnostics.push({
        code: "VOICE_ASSIGNMENT_ALREADY_ASSIGNED",
        noteId: rawId,
        message: `Note ${rawId} already resolves to voice ${targetId}`,
      });
      unchangedNoteIds.push(noteId);
      continue;
    }

    next.assignments[String(noteId)] = {
      noteId,
      voiceId: targetId,
      origin: "explicit",
    };
    changedNoteIds.push(noteId);
  }

  if (changedNoteIds.length === 0) {
    return {
      voiceRouting: input.voiceRouting,
      changedNoteIds: [],
      unchangedNoteIds,
      diagnostics,
      changed: false,
    };
  }

  return {
    voiceRouting: next,
    changedNoteIds,
    unchangedNoteIds,
    diagnostics,
    changed: true,
  };
}

/**
 * Assign each note to Voice N on its own physical staff (Current Part command).
 */
export function assignNotesToVoiceOrdinal(
  input: AssignNotesToVoiceOrdinalInput
): VoiceAssignmentResult {
  const noteIds = [...input.noteIds].sort((a, b) => a.localeCompare(b));
  const next = cloneVoiceRouting(input.voiceRouting);
  const changedNoteIds: ReturnType<typeof asNoteId>[] = [];
  const unchangedNoteIds: ReturnType<typeof asNoteId>[] = [];
  const diagnostics: VoiceEditingDiagnostic[] = [];

  let anyTargetMissing = false;

  for (const rawId of noteIds) {
    const noteId = asNoteId(rawId);
    const note = findNote(input.tracks, rawId);
    if (!note) {
      diagnostics.push({
        code: "VOICE_ASSIGNMENT_NOTE_NOT_FOUND",
        noteId: rawId,
        message: `Note ${rawId} not found`,
      });
      continue;
    }
    if (!noteBelongsToInstrument(note, input.instrumentId, input.document)) {
      diagnostics.push({
        code: "VOICE_ASSIGNMENT_WRONG_INSTRUMENT",
        noteId: rawId,
        message: `Note ${rawId} belongs to ${note.instrument}, not ${input.instrumentId}`,
      });
      unchangedNoteIds.push(noteId);
      continue;
    }

    const staffId = resolveStaffForNote(note, input.document, input.noteRouting);
    if (!staffId) {
      diagnostics.push({
        code: "VOICE_ASSIGNMENT_STAFF_NOT_FOUND",
        noteId: rawId,
        message: `Could not resolve physical staff for note ${rawId}`,
      });
      unchangedNoteIds.push(noteId);
      continue;
    }

    const target = findOrdinalVoiceOnStaff(
      input.voiceDefinitions,
      staffId,
      input.targetOrdinal
    );
    if (!target) {
      anyTargetMissing = true;
      diagnostics.push({
        code: "VOICE_ASSIGNMENT_TARGET_NOT_FOUND",
        noteId: rawId,
        message: `Voice ${input.targetOrdinal} is unavailable on staff ${staffId}`,
      });
      unchangedNoteIds.push(noteId);
      continue;
    }
    if (!target.enabled) {
      diagnostics.push({
        code: "VOICE_ASSIGNMENT_TARGET_DISABLED",
        noteId: rawId,
        message: `Voice ${input.targetOrdinal} is disabled`,
      });
      unchangedNoteIds.push(noteId);
      continue;
    }

    const targetId = asVoiceId(String(target.id));
    const current = resolveNoteVoice({
      noteId,
      voiceRouting: input.voiceRouting,
      voices: input.voiceDefinitions,
      preferredHomeStaffId: staffId,
    });
    if (current && String(current.voice.id) === String(targetId)) {
      diagnostics.push({
        code: "VOICE_ASSIGNMENT_ALREADY_ASSIGNED",
        noteId: rawId,
        message: `Note ${rawId} already on Voice ${input.targetOrdinal}`,
      });
      unchangedNoteIds.push(noteId);
      continue;
    }

    next.assignments[String(noteId)] = {
      noteId,
      voiceId: targetId,
      origin: "explicit",
    };
    changedNoteIds.push(noteId);
  }

  if (changedNoteIds.length === 0) {
    return {
      voiceRouting: input.voiceRouting,
      changedNoteIds: [],
      unchangedNoteIds,
      diagnostics: anyTargetMissing
        ? diagnostics
        : diagnostics.length > 0
          ? diagnostics
          : [],
      changed: false,
    };
  }

  return {
    voiceRouting: next,
    changedNoteIds,
    unchangedNoteIds,
    diagnostics,
    changed: true,
  };
}

export function pruneVoiceRoutingAssignments(
  routing: VoiceRoutingState,
  noteIds: readonly string[]
): VoiceRoutingState {
  if (noteIds.length === 0) return routing;
  const remove = new Set(noteIds.map(String));
  let changed = false;
  const assignments: Record<string, NoteVoiceAssignment> = {};
  for (const [noteId, assignment] of Object.entries(routing.assignments)) {
    if (remove.has(noteId)) {
      changed = true;
      continue;
    }
    assignments[noteId] = { ...assignment };
  }
  if (!changed) return routing;
  return { assignments };
}

export { emptyVoiceRoutingState };
