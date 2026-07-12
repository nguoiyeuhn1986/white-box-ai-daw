import {
  asInstrumentId,
  asNoteId,
  asStaffId,
  asVoiceId,
  type InstrumentId,
  type NoteId,
  type StaffId,
} from "@/types/orchestralScore";
import {
  MAX_VOICES_PER_STAFF,
  type NotationVoiceDefinition,
  type VoiceRoutingState,
  type VoiceValidationIssue,
} from "@/lib/notation/voices/types";

export type ValidateVoiceRoutingInput = {
  voices: readonly NotationVoiceDefinition[];
  voiceRouting: VoiceRoutingState;
  /** When provided, every assignment.noteId must appear here. */
  knownNoteIds?: ReadonlySet<NoteId | string> | readonly (NoteId | string)[];
  /** When provided, every voice.homeStaffId must appear here. */
  knownStaffIds?: ReadonlySet<StaffId | string> | readonly (StaffId | string)[];
  /** Expected instrument for all voices in this catalog. */
  expectedInstrumentId?: InstrumentId | string;
};

function toIdSet(
  values?: ReadonlySet<string> | readonly string[]
): Set<string> | null {
  if (values == null) return null;
  if (values instanceof Set) {
    return new Set([...values].map(String));
  }
  return new Set(Array.from(values, String));
}

/**
 * Validate voice definitions + routing. Pure; never mutates inputs or notes.
 */
export function validateVoiceRouting(
  input: ValidateVoiceRoutingInput
): VoiceValidationIssue[] {
  const issues: VoiceValidationIssue[] = [];
  const voices = input.voices;
  const voiceById = new Map(voices.map((v) => [String(v.id), v]));
  const noteIds = toIdSet(
    input.knownNoteIds as ReadonlySet<string> | readonly string[] | undefined
  );
  const staffIds = toIdSet(
    input.knownStaffIds as ReadonlySet<string> | readonly string[] | undefined
  );
  const expectedInstrument =
    input.expectedInstrumentId != null
      ? asInstrumentId(String(input.expectedInstrumentId))
      : null;

  // Catalog integrity
  const ordinalsByStaff = new Map<string, Set<number>>();
  const countByStaff = new Map<string, number>();

  for (const voice of voices) {
    if (expectedInstrument && voice.instrumentId !== expectedInstrument) {
      issues.push({
        code: "VOICE_INSTRUMENT_MISMATCH",
        message: `Voice ${voice.id} instrument ${voice.instrumentId} ≠ expected ${expectedInstrument}`,
        voiceId: voice.id,
        instrumentId: voice.instrumentId,
      });
    }

    if (staffIds && !staffIds.has(String(voice.homeStaffId))) {
      issues.push({
        code: "VOICE_HOME_STAFF_MISSING",
        message: `Voice ${voice.id} homeStaffId ${voice.homeStaffId} is not in known staff set`,
        voiceId: voice.id,
        staffId: voice.homeStaffId,
      });
    }

    const staffKey = String(voice.homeStaffId);
    const ordinals = ordinalsByStaff.get(staffKey) ?? new Set<number>();
    if (ordinals.has(voice.ordinal)) {
      issues.push({
        code: "DUPLICATE_VOICE_ORDINAL",
        message: `Duplicate ordinal ${voice.ordinal} on staff ${staffKey}`,
        voiceId: voice.id,
        staffId: asStaffId(staffKey),
        ordinal: voice.ordinal,
      });
    }
    ordinals.add(voice.ordinal);
    ordinalsByStaff.set(staffKey, ordinals);

    const nextCount = (countByStaff.get(staffKey) ?? 0) + 1;
    countByStaff.set(staffKey, nextCount);
    if (nextCount > MAX_VOICES_PER_STAFF) {
      issues.push({
        code: "TOO_MANY_VOICES_PER_STAFF",
        message: `Staff ${staffKey} has ${nextCount} voices (max ${MAX_VOICES_PER_STAFF})`,
        voiceId: voice.id,
        staffId: asStaffId(staffKey),
      });
    }
  }

  // Assignment integrity
  for (const raw of Object.values(input.voiceRouting.assignments)) {
    const noteId = asNoteId(String(raw.noteId));
    const voiceId = asVoiceId(String(raw.voiceId));

    if (noteIds && !noteIds.has(String(noteId))) {
      issues.push({
        code: "VOICE_ASSIGNMENT_NOTE_MISSING",
        message: `Voice assignment references missing note ${noteId}`,
        noteId,
        voiceId,
      });
    }

    if (!voiceById.has(String(voiceId))) {
      issues.push({
        code: "VOICE_ASSIGNMENT_VOICE_MISSING",
        message: `Voice assignment for note ${noteId} references missing voice ${voiceId}`,
        noteId,
        voiceId,
      });
      continue;
    }

    const voice = voiceById.get(String(voiceId))!;
    if (expectedInstrument && voice.instrumentId !== expectedInstrument) {
      issues.push({
        code: "VOICE_INSTRUMENT_MISMATCH",
        message: `Assigned voice ${voiceId} instrument mismatch for note ${noteId}`,
        noteId,
        voiceId,
        instrumentId: voice.instrumentId,
      });
    }
  }

  return issues;
}
