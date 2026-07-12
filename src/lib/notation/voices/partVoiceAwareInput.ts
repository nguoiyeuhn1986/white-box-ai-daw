/**
 * Phase 2F.3D — Voice-aware Current Part note / chord input (pure).
 *
 * Staff and voice are independent:
 * - Physical staff from NoteStaffAssignment / PartVoiceInputContext.staffId
 * - Voice from PartVoiceInputContext.voiceId (never chosen by pitch)
 *
 * Note + staff routing + voice routing succeed or fail atomically.
 */

import type { Note, Tracks, TrackFamily, NotationDuration } from "@/types/music";
import type { NoteRoutingState } from "@/types/noteRouting";
import type {
  InstrumentId,
  StaffId,
  VoiceId,
  OrchestralScoreDocument,
} from "@/types/orchestralScore";
import { asInstrumentId, asNoteId, asStaffId, asVoiceId } from "@/types/orchestralScore";
import { CROSS_STAFF_SUPPORTED } from "@/lib/orchestralScore/routing/noteStaffRouting";
import type { LegacyPartStaffLayout } from "@/lib/notation/legacyPartStaffLayout";
import {
  createStaffAwarePartNote,
  insertStaffAwareChordNotes,
  type CreateStaffAwarePartNoteInput,
  type ResolvedPartInputStaff,
  type StaffAwareChordNoteInput,
  type StaffAwareInputDocument,
} from "@/lib/notation/partStaffAwareInput";
import type {
  NotationVoiceDefinition,
  NoteVoiceAssignment,
  VoiceOrdinal,
  VoiceRoutingState,
} from "@/lib/notation/voices/types";
import { emptyVoiceRoutingState } from "@/lib/notation/voices/buildDefaultVoices";
import { resolveNoteVoice } from "@/lib/notation/voices/resolveNoteVoice";
import { DEFAULT_VOICE_ORDINAL } from "@/lib/notation/voices/types";

export type PartVoiceInputContext = {
  instrumentId: InstrumentId;
  staffId: StaffId;
  voiceId: VoiceId;
};

export type VoiceAwareChordNoteInput = StaffAwareChordNoteInput & {
  /** Optional per-note voice override (exact id). */
  targetVoiceId?: VoiceId | string;
  /** Optional per-note voice override by ordinal on the member's resolved staff. */
  targetVoiceOrdinal?: VoiceOrdinal;
};

export type ResolvePartVoiceInputContextInput = {
  instrumentId: string;
  staffId: StaffId | string;
  voiceOrdinal: VoiceOrdinal;
  voiceDefinitions: readonly NotationVoiceDefinition[];
};

export type ResolvePartVoiceInputContextResult =
  | { ok: true; context: PartVoiceInputContext; voice: NotationVoiceDefinition }
  | {
      ok: false;
      code: "VOICE_INPUT_CONTEXT_MISSING";
      message: string;
    };

export type CreateVoiceAwarePartNoteInput = CreateStaffAwarePartNoteInput & {
  voiceRouting: VoiceRoutingState;
  voiceDefinitions: readonly NotationVoiceDefinition[];
  /** Active input voice ordinal (default Voice 1). */
  voiceOrdinal: VoiceOrdinal;
  /** Exact override — wins over voiceOrdinal when present. */
  targetVoiceId?: VoiceId | string;
};

export type CreateVoiceAwarePartNoteResult =
  | {
      ok: true;
      note: Note;
      noteRouting: NoteRoutingState;
      voiceRouting: VoiceRoutingState;
      context: PartVoiceInputContext | null;
      resolvedStaff: ResolvedPartInputStaff;
    }
  | {
      ok: false;
      code:
        | "STAFF_AWARE_INPUT_ROUTING_FAILED"
        | "VOICE_INPUT_CONTEXT_MISSING"
        | "VOICE_INPUT_ASSIGNMENT_FAILED";
      message: string;
    };

export type InsertVoiceAwareChordInput = {
  notes: readonly VoiceAwareChordNoteInput[];
  onsetTime: number;
  instrumentId: string;
  track: TrackFamily;
  velocity: number;
  chordDefaultStaffId?: StaffId;
  caretStaffId?: StaffId;
  caretClef?: CreateStaffAwarePartNoteInput["caretClef"];
  writtenDuration?: NotationDuration;
  dotted?: boolean;
  dynamic?: string;
  tracks: Tracks;
  noteRouting: NoteRoutingState;
  voiceRouting: VoiceRoutingState;
  voiceDefinitions: readonly NotationVoiceDefinition[];
  /** Active chord voice ordinal (members without override inherit this). */
  voiceOrdinal: VoiceOrdinal;
  layout: LegacyPartStaffLayout;
  document: StaffAwareInputDocument | null;
};

export type InsertVoiceAwareChordResult =
  | {
      ok: true;
      tracks: Tracks;
      noteRouting: NoteRoutingState;
      voiceRouting: VoiceRoutingState;
      createdNotes: Note[];
      createdNoteIds: string[];
    }
  | {
      ok: false;
      code:
        | "STAFF_AWARE_CHORD_ROUTING_FAILED"
        | "STAFF_AWARE_CHORD_EMPTY"
        | "VOICE_INPUT_CONTEXT_MISSING"
        | "VOICE_INPUT_ASSIGNMENT_FAILED";
      message: string;
      tracks: Tracks;
      noteRouting: NoteRoutingState;
      voiceRouting: VoiceRoutingState;
    };

function cloneVoiceRouting(routing: VoiceRoutingState): VoiceRoutingState {
  const assignments: Record<string, NoteVoiceAssignment> = {};
  for (const [noteId, assignment] of Object.entries(routing.assignments)) {
    assignments[noteId] = { ...assignment };
  }
  return { assignments };
}

/**
 * Resolve active input voice on a physical staff.
 * Pitch never participates — only staffId + ordinal.
 */
export function resolvePartVoiceInputContext(
  input: ResolvePartVoiceInputContextInput
): ResolvePartVoiceInputContextResult {
  const instrumentId = asInstrumentId(String(input.instrumentId));
  const staffId = asStaffId(String(input.staffId));
  // Staff identity scopes the instrument — match homeStaffId + ordinal.
  const voice =
    input.voiceDefinitions.find(
      (entry) =>
        entry.enabled &&
        String(entry.homeStaffId) === String(staffId) &&
        entry.ordinal === input.voiceOrdinal &&
        (String(entry.instrumentId) === String(instrumentId) ||
          String(entry.instrumentId) === String(input.instrumentId))
    ) ??
    input.voiceDefinitions.find(
      (entry) =>
        entry.enabled &&
        String(entry.homeStaffId) === String(staffId) &&
        entry.ordinal === input.voiceOrdinal
    );
  if (!voice) {
    return {
      ok: false,
      code: "VOICE_INPUT_CONTEXT_MISSING",
      message: `No enabled Voice ${input.voiceOrdinal} on staff ${staffId}`,
    };
  }
  return {
    ok: true,
    context: {
      instrumentId: voice.instrumentId,
      staffId,
      voiceId: voice.id,
    },
    voice,
  };
}

/**
 * Keep the caret voice ordinal when changing staff, unless the target staff
 * has no matching enabled voice — then fall back to Voice 1.
 */
export function reconcileVoiceOrdinalForStaff(input: {
  ordinal: VoiceOrdinal;
  staffId: StaffId | string;
  voiceDefinitions: readonly NotationVoiceDefinition[];
}): VoiceOrdinal {
  const staffId = String(input.staffId);
  const stillValid = input.voiceDefinitions.some(
    (voice) =>
      voice.enabled &&
      String(voice.homeStaffId) === staffId &&
      voice.ordinal === input.ordinal
  );
  if (stillValid) return input.ordinal;
  const voice1 = input.voiceDefinitions.find(
    (voice) =>
      voice.enabled &&
      String(voice.homeStaffId) === staffId &&
      voice.ordinal === DEFAULT_VOICE_ORDINAL
  );
  return voice1?.ordinal ?? DEFAULT_VOICE_ORDINAL;
}

export function withInputContextVoiceAssignment(
  voiceRouting: VoiceRoutingState,
  noteId: string,
  voiceId: VoiceId
): VoiceRoutingState {
  const next = cloneVoiceRouting(voiceRouting);
  next.assignments[noteId] = {
    noteId: asNoteId(noteId),
    voiceId: asVoiceId(String(voiceId)),
    origin: "inputContext",
  };
  return next;
}

/**
 * Notes that collide for placement within the active notation voice.
 * Unassigned notes resolve via Voice 1 fallback (same staff preference).
 */
export function notesCollidingInActiveVoice(input: {
  notes: readonly Note[];
  instrumentId: string;
  voiceId: VoiceId | string;
  voiceRouting: VoiceRoutingState;
  voiceDefinitions: readonly NotationVoiceDefinition[];
  preferredHomeStaffId?: StaffId | string;
}): Note[] {
  const target = String(input.voiceId);
  return input.notes.filter((note) => {
    if (note.velocity === 0) return false;
    if (note.instrument !== input.instrumentId) return false;
    const resolved = resolveNoteVoice({
      noteId: note.id,
      voiceRouting: input.voiceRouting,
      voices: input.voiceDefinitions,
      preferredHomeStaffId: input.preferredHomeStaffId,
    });
    if (!resolved) return false;
    return String(resolved.voice.id) === target;
  });
}

function resolveVoiceIdForStaffOrdinal(
  voiceDefinitions: readonly NotationVoiceDefinition[],
  instrumentId: string,
  staffId: StaffId,
  ordinal: VoiceOrdinal
): VoiceId | null {
  const resolved = resolvePartVoiceInputContext({
    instrumentId,
    staffId,
    voiceOrdinal: ordinal,
    voiceDefinitions,
  });
  return resolved.ok ? resolved.context.voiceId : null;
}

/**
 * Create one note with explicit staff + voice assignment atomically.
 * Rests skip both routing maps (placement still uses resolved clef).
 */
export function createVoiceAwarePartNote(
  input: CreateVoiceAwarePartNoteInput
): CreateVoiceAwarePartNoteResult {
  const staffResult = createStaffAwarePartNote(input);
  if (!staffResult.ok) {
    return {
      ok: false,
      code: staffResult.code,
      message: staffResult.message,
    };
  }

  if (input.isRest || !staffResult.resolved.staffId) {
    return {
      ok: true,
      note: staffResult.note,
      noteRouting: staffResult.noteRouting,
      voiceRouting: input.voiceRouting,
      context: null,
      resolvedStaff: staffResult.resolved,
    };
  }

  // No voice catalog (legacy / missing document) — staff-only routing.
  if (input.voiceDefinitions.length === 0) {
    return {
      ok: true,
      note: staffResult.note,
      noteRouting: staffResult.noteRouting,
      voiceRouting: input.voiceRouting,
      context: null,
      resolvedStaff: staffResult.resolved,
    };
  }

  let voiceId: VoiceId | null = null;
  if (input.targetVoiceId) {
    const exact = input.voiceDefinitions.find(
      (voice) =>
        voice.enabled && String(voice.id) === String(input.targetVoiceId)
    );
    voiceId = exact ? exact.id : null;
  } else {
    voiceId = resolveVoiceIdForStaffOrdinal(
      input.voiceDefinitions,
      input.instrumentId,
      staffResult.resolved.staffId,
      input.voiceOrdinal
    );
  }

  if (!voiceId) {
    return {
      ok: false,
      code: "VOICE_INPUT_CONTEXT_MISSING",
      message: `Could not resolve Voice ${input.voiceOrdinal} for staff ${staffResult.resolved.staffId}`,
    };
  }

  return {
    ok: true,
    note: staffResult.note,
    noteRouting: staffResult.noteRouting,
    voiceRouting: withInputContextVoiceAssignment(
      input.voiceRouting,
      staffResult.note.id,
      voiceId
    ),
    context: {
      instrumentId: asInstrumentId(input.instrumentId),
      staffId: staffResult.resolved.staffId,
      voiceId,
    },
    resolvedStaff: staffResult.resolved,
  };
}

/**
 * Insert a chord in one transaction: all staff + voice assignments or none.
 * Default voice = active input ordinal; per-note overrides allowed.
 * Existing notes keep their voice assignments. No cross-staff beam metadata.
 */
export function insertVoiceAwareChordNotes(
  input: InsertVoiceAwareChordInput
): InsertVoiceAwareChordResult {
  void CROSS_STAFF_SUPPORTED;

  if (input.notes.length === 0) {
    return {
      ok: false,
      code: "STAFF_AWARE_CHORD_EMPTY",
      message: "Chord input requires at least one note.",
      tracks: input.tracks,
      noteRouting: input.noteRouting,
      voiceRouting: input.voiceRouting,
    };
  }

  // Build staff routing first (all-or-none).
  const staffInserted = insertStaffAwareChordNotes({
    notes: input.notes.map((member) => ({
      pitch: member.pitch,
      duration: member.duration,
      targetStaffId: member.targetStaffId,
    })),
    onsetTime: input.onsetTime,
    instrumentId: input.instrumentId,
    track: input.track,
    velocity: input.velocity,
    chordDefaultStaffId: input.chordDefaultStaffId,
    caretStaffId: input.caretStaffId,
    caretClef: input.caretClef,
    writtenDuration: input.writtenDuration,
    dotted: input.dotted,
    dynamic: input.dynamic,
    tracks: input.tracks,
    noteRouting: input.noteRouting,
    layout: input.layout,
    document: input.document,
  });

  if (!staffInserted.ok) {
    return {
      ok: false,
      code: staffInserted.code,
      message: staffInserted.message,
      tracks: input.tracks,
      noteRouting: input.noteRouting,
      voiceRouting: input.voiceRouting,
    };
  }

  if (input.voiceDefinitions.length === 0) {
    return {
      ok: true,
      tracks: staffInserted.tracks,
      noteRouting: staffInserted.noteRouting,
      voiceRouting: input.voiceRouting,
      createdNotes: staffInserted.createdNotes,
      createdNoteIds: staffInserted.createdNoteIds,
    };
  }

  let voiceRouting = input.voiceRouting;
  for (let i = 0; i < staffInserted.createdNotes.length; i++) {
    const note = staffInserted.createdNotes[i]!;
    const member = input.notes[i]!;
    const staffId = staffInserted.noteRouting.assignments[note.id]?.staffId;
    if (!staffId) {
      return {
        ok: false,
        code: "VOICE_INPUT_ASSIGNMENT_FAILED",
        message: `Missing staff assignment for chord member ${note.id}`,
        tracks: input.tracks,
        noteRouting: input.noteRouting,
        voiceRouting: input.voiceRouting,
      };
    }

    let voiceId: VoiceId | null = null;
    if (member.targetVoiceId) {
      const exact = input.voiceDefinitions.find(
        (voice) =>
          voice.enabled && String(voice.id) === String(member.targetVoiceId)
      );
      voiceId = exact ? exact.id : null;
    } else {
      const ordinal = member.targetVoiceOrdinal ?? input.voiceOrdinal;
      voiceId = resolveVoiceIdForStaffOrdinal(
        input.voiceDefinitions,
        input.instrumentId,
        staffId,
        ordinal
      );
    }

    if (!voiceId) {
      return {
        ok: false,
        code: "VOICE_INPUT_CONTEXT_MISSING",
        message: `Could not resolve voice for chord member ${note.id}`,
        tracks: input.tracks,
        noteRouting: input.noteRouting,
        voiceRouting: input.voiceRouting,
      };
    }

    voiceRouting = withInputContextVoiceAssignment(
      voiceRouting,
      note.id,
      voiceId
    );
  }

  return {
    ok: true,
    tracks: staffInserted.tracks,
    noteRouting: staffInserted.noteRouting,
    voiceRouting,
    createdNotes: staffInserted.createdNotes,
    createdNoteIds: staffInserted.createdNoteIds,
  };
}

/** Valid Voice 1–4 ordinals enabled on a physical staff. */
export function listValidVoiceOrdinalsForStaff(input: {
  staffId: StaffId | string;
  voiceDefinitions: readonly NotationVoiceDefinition[];
}): VoiceOrdinal[] {
  const staffId = String(input.staffId);
  const ordinals = input.voiceDefinitions
    .filter(
      (voice) => voice.enabled && String(voice.homeStaffId) === staffId
    )
    .map((voice) => voice.ordinal);
  return [...new Set(ordinals)].sort((a, b) => a - b) as VoiceOrdinal[];
}

export function buildPartVoiceInputContextFromCaret(input: {
  instrumentId: string;
  staffId?: StaffId | string | null;
  voiceOrdinal: VoiceOrdinal;
  voiceDefinitions: readonly NotationVoiceDefinition[];
  document?: Pick<
    OrchestralScoreDocument,
    "instruments" | "staves" | "staffTrackMappings"
  > | null;
}): ResolvePartVoiceInputContextResult {
  if (!input.staffId) {
    return {
      ok: false,
      code: "VOICE_INPUT_CONTEXT_MISSING",
      message: "Active voice context requires a physical staffId",
    };
  }
  return resolvePartVoiceInputContext({
    instrumentId: input.instrumentId,
    staffId: input.staffId,
    voiceOrdinal: input.voiceOrdinal,
    voiceDefinitions: input.voiceDefinitions,
  });
}

export { emptyVoiceRoutingState };
