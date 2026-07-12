/**
 * Phase 2F.3A — Canonical multi-voice notation model (data only).
 *
 * Invariants:
 * - staffId = physical engraved staff
 * - voiceId = independent rhythmic voice
 * - clef / stem direction do not identify a voice
 * - staff moves must not silently change voice; voice changes must not silently move staff
 * - cross-staff notation stays explicit (homeStaffId ≠ engraved staff is allowed later)
 */

import type {
  InstrumentId,
  NoteId,
  StaffId,
  VoiceId,
} from "@/types/orchestralScore";

/** MuseScore-style voice slot on a physical staff (initial architecture). */
export type VoiceOrdinal = 1 | 2 | 3 | 4;

export type VoiceStemPolicy = "auto" | "up" | "down";

export type NoteVoiceAssignmentOrigin =
  | "explicit"
  | "inputContext"
  | "migration"
  | "fallback";

export type NotationVoiceDefinition = {
  id: VoiceId;
  instrumentId: InstrumentId;
  /** Physical staff this voice is at home on (not identity — cross-staff may diverge later). */
  homeStaffId: StaffId;
  ordinal: VoiceOrdinal;
  stemPolicy: VoiceStemPolicy;
  enabled: boolean;
};

/**
 * Voice membership for a note — kept separate from NoteStaffAssignment.
 * Does not live on the Note object; never requires mutating Note to assign a voice.
 */
export type NoteVoiceAssignment = {
  noteId: NoteId;
  voiceId: VoiceId;
  origin: NoteVoiceAssignmentOrigin;
};

export type VoiceRoutingState = {
  assignments: Record<string, NoteVoiceAssignment>;
};

/** Catalog of voices belonging to one instrument / Current Part layout. */
export type PartVoiceCatalog = {
  instrumentId: InstrumentId;
  voices: NotationVoiceDefinition[];
};

export type VoiceValidationCode =
  | "VOICE_ASSIGNMENT_NOTE_MISSING"
  | "VOICE_ASSIGNMENT_VOICE_MISSING"
  | "VOICE_INSTRUMENT_MISMATCH"
  | "VOICE_HOME_STAFF_MISSING"
  | "DUPLICATE_VOICE_ORDINAL"
  | "TOO_MANY_VOICES_PER_STAFF";

export type VoiceValidationIssue = {
  code: VoiceValidationCode;
  message: string;
  noteId?: NoteId;
  voiceId?: VoiceId;
  staffId?: StaffId;
  instrumentId?: InstrumentId;
  ordinal?: VoiceOrdinal;
};

export const MAX_VOICES_PER_STAFF = 4 as const;

export const DEFAULT_VOICE_ORDINAL: VoiceOrdinal = 1;
