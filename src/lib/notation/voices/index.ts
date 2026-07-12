/**
 * Phase 2F.3A — Canonical multi-voice data model (pure TypeScript).
 * No React UI / VexFlow wiring in this phase.
 */

export type {
  VoiceOrdinal,
  VoiceStemPolicy,
  NoteVoiceAssignmentOrigin,
  NotationVoiceDefinition,
  NoteVoiceAssignment,
  VoiceRoutingState,
  PartVoiceCatalog,
  VoiceValidationCode,
  VoiceValidationIssue,
} from "@/lib/notation/voices/types";

export {
  MAX_VOICES_PER_STAFF,
  DEFAULT_VOICE_ORDINAL,
} from "@/lib/notation/voices/types";

export { buildStableVoiceId } from "@/lib/notation/voices/voiceIds";

export {
  buildDefaultVoicesForPartLayout,
  emptyVoiceRoutingState,
  type PartVoiceLayoutStaff,
  type BuildDefaultVoicesForPartLayoutInput,
} from "@/lib/notation/voices/buildDefaultVoices";

export {
  resolveNoteVoice,
  type ResolveNoteVoiceInput,
  type ResolveNoteVoiceResult,
} from "@/lib/notation/voices/resolveNoteVoice";

export {
  validateVoiceRouting,
  type ValidateVoiceRoutingInput,
} from "@/lib/notation/voices/validateVoiceRouting";

export {
  migrateLegacyVoiceRouting,
  migrateLegacyVoiceRoutingOrEmpty,
  type LegacyVoiceRoutingHint,
  type MigrateLegacyVoiceRoutingInput,
} from "@/lib/notation/voices/migrateLegacyVoiceRouting";
