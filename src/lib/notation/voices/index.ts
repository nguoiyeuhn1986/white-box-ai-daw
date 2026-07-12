/**
 * Phase 2F.3A — Canonical multi-voice data model.
 * Phase 2F.3B — Explicit voice assignment commands (no VexFlow yet).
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

export { resolvePartVoiceCatalog } from "@/lib/notation/voices/partVoiceCatalog";

export {
  assignNotesToVoice,
  assignNotesToVoiceOrdinal,
  pruneVoiceRoutingAssignments,
  type VoiceAssignmentResult,
  type VoiceEditingDiagnostic,
  type VoiceEditingDiagnosticCode,
  type AssignNotesToVoiceInput,
  type AssignNotesToVoiceOrdinalInput,
} from "@/lib/notation/voices/partVoiceAssignmentCommands";

export {
  resolveVoiceAssignmentCommands,
  listScoreVoiceCommands,
  ASSIGN_VOICE_TOOLTIPS,
  type VoiceAssignmentCommandState,
  type VoiceAssignmentCommandsAvailability,
  type ResolveVoiceAssignmentCommandsInput,
  type ScoreVoiceCommandDescriptor,
} from "@/lib/notation/voices/voiceAssignmentCommandPolicy";
