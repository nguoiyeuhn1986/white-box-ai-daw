import {
  asNoteId,
  asVoiceId,
  type NoteId,
  type StaffId,
  type VoiceId,
} from "@/types/orchestralScore";
import {
  DEFAULT_VOICE_ORDINAL,
  type NoteVoiceAssignment,
  type NotationVoiceDefinition,
  type VoiceRoutingState,
} from "@/lib/notation/voices/types";
import { emptyVoiceRoutingState } from "@/lib/notation/voices/buildDefaultVoices";

export type LegacyVoiceRoutingHint = {
  noteId: NoteId | string;
  /**
   * Optional dormant NoteStaffAssignment.voiceId (Phase 2F.2 routing field).
   * Prefer this when present and known in the catalog.
   */
  legacyVoiceId?: VoiceId | string | null;
  /** Preferred home staff for Voice 1 fallback when no legacy voiceId. */
  preferredHomeStaffId?: StaffId | string | null;
};

export type MigrateLegacyVoiceRoutingInput = {
  voices: readonly NotationVoiceDefinition[];
  notes: readonly LegacyVoiceRoutingHint[];
  /** Existing routing to merge; never mutated. */
  existing?: VoiceRoutingState;
};

function pickVoice1(
  voices: readonly NotationVoiceDefinition[],
  preferredHomeStaffId?: StaffId | string | null
): NotationVoiceDefinition | undefined {
  const enabled = voices.filter((v) => v.enabled);
  const pool = enabled.length > 0 ? enabled : [...voices];
  if (preferredHomeStaffId != null) {
    const staff = String(preferredHomeStaffId);
    const onStaff = pool.filter((v) => String(v.homeStaffId) === staff);
    const v1 = onStaff.find((v) => v.ordinal === DEFAULT_VOICE_ORDINAL);
    if (v1) return v1;
    if (onStaff[0]) return onStaff[0];
  }
  return (
    pool.find((v) => v.ordinal === DEFAULT_VOICE_ORDINAL) ?? pool[0]
  );
}

/**
 * Deterministic migration into VoiceRoutingState.
 * - Does not mutate notes or the existing routing object.
 * - Missing legacy assignment → Voice 1 (origin: migration).
 * - Known legacyVoiceId → preserved (origin: migration).
 * - Existing explicit/inputContext assignments win over migration.
 */
export function migrateLegacyVoiceRouting(
  input: MigrateLegacyVoiceRoutingInput
): VoiceRoutingState {
  const voiceById = new Map(input.voices.map((v) => [String(v.id), v]));
  const next: Record<string, NoteVoiceAssignment> = {
    ...(input.existing?.assignments ?? {}),
  };

  // Sort note hints by noteId for deterministic iteration order.
  const hints = [...input.notes].sort((a, b) =>
    String(a.noteId).localeCompare(String(b.noteId))
  );

  for (const hint of hints) {
    const noteId = asNoteId(String(hint.noteId));
    const key = String(noteId);
    const prior = next[key];
    if (prior && (prior.origin === "explicit" || prior.origin === "inputContext")) {
      continue;
    }

    let voiceId: VoiceId | null = null;
    if (hint.legacyVoiceId != null && String(hint.legacyVoiceId).length > 0) {
      const candidate = asVoiceId(String(hint.legacyVoiceId));
      if (voiceById.has(String(candidate))) {
        voiceId = candidate;
      }
    }

    if (!voiceId) {
      const fallback = pickVoice1(input.voices, hint.preferredHomeStaffId);
      if (!fallback) continue;
      voiceId = fallback.id;
    }

    next[key] = {
      noteId,
      voiceId,
      origin: "migration",
    };
  }

  return { assignments: next };
}

/** Convenience: empty routing when there is nothing to migrate. */
export function migrateLegacyVoiceRoutingOrEmpty(
  input: MigrateLegacyVoiceRoutingInput
): VoiceRoutingState {
  if (input.notes.length === 0 && !input.existing) {
    return emptyVoiceRoutingState();
  }
  return migrateLegacyVoiceRouting(input);
}
