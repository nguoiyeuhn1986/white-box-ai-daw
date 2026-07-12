import {
  asNoteId,
  asStaffId,
  type NoteId,
  type StaffId,
} from "@/types/orchestralScore";
import {
  DEFAULT_VOICE_ORDINAL,
  type NoteVoiceAssignment,
  type NotationVoiceDefinition,
  type VoiceRoutingState,
} from "@/lib/notation/voices/types";

export type ResolveNoteVoiceInput = {
  noteId: NoteId | string;
  voiceRouting: VoiceRoutingState;
  voices: readonly NotationVoiceDefinition[];
  /**
   * When no assignment exists, prefer Voice 1 whose homeStaffId matches.
   * Staff preference never invents a voice from stem/clef.
   */
  preferredHomeStaffId?: StaffId | string;
};

export type ResolveNoteVoiceResult = {
  voice: NotationVoiceDefinition;
  assignment: NoteVoiceAssignment;
  /** True when the returned assignment was synthesized (not stored). */
  synthesized: boolean;
};

function findDefaultVoice(
  voices: readonly NotationVoiceDefinition[],
  preferredHomeStaffId?: StaffId | string
): NotationVoiceDefinition | undefined {
  const enabled = voices.filter((v) => v.enabled);
  const pool = enabled.length > 0 ? enabled : voices;
  if (pool.length === 0) return undefined;

  if (preferredHomeStaffId != null) {
    const staffId = asStaffId(String(preferredHomeStaffId));
    const onStaff = pool.filter((v) => v.homeStaffId === staffId);
    const voice1 = onStaff.find((v) => v.ordinal === DEFAULT_VOICE_ORDINAL);
    if (voice1) return voice1;
    if (onStaff[0]) return onStaff[0];
  }

  const globalVoice1 = pool.find((v) => v.ordinal === DEFAULT_VOICE_ORDINAL);
  return globalVoice1 ?? pool[0];
}

/**
 * Resolve which voice a note belongs to without mutating the note.
 * Precedence: stored assignment (explicit > inputContext > migration > fallback origin
 * is preserved as-is) → otherwise synthesize Voice 1 fallback.
 */
export function resolveNoteVoice(
  input: ResolveNoteVoiceInput
): ResolveNoteVoiceResult | null {
  const noteId = asNoteId(String(input.noteId));
  const stored = input.voiceRouting.assignments[noteId];

  if (stored) {
    const voice = input.voices.find((v) => v.id === stored.voiceId);
    if (voice) {
      return {
        voice,
        assignment: { ...stored, noteId },
        synthesized: false,
      };
    }
    // Stale voiceId on assignment — fall through to Voice 1 default.
  }

  const fallback = findDefaultVoice(input.voices, input.preferredHomeStaffId);
  if (!fallback) return null;

  return {
    voice: fallback,
    assignment: {
      noteId,
      voiceId: fallback.id,
      origin: "fallback",
    },
    synthesized: true,
  };
}
