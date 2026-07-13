/**
 * Phase 2F.3A — Canonical multi-voice data model.
 * Phase 2F.3B — Explicit voice assignment commands.
 * Phase 2F.3C — Multi-voice Current Part rendering preparation.
 * Phase 2F.3D — Voice-aware note and chord input.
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

export type {
  PartVoiceInputContext,
  VoiceAwareChordNoteInput,
  ResolvePartVoiceInputContextInput,
  ResolvePartVoiceInputContextResult,
  CreateVoiceAwarePartNoteInput,
  CreateVoiceAwarePartNoteResult,
  InsertVoiceAwareChordInput,
  InsertVoiceAwareChordResult,
} from "@/lib/notation/voices/partVoiceAwareInput";

export {
  resolvePartVoiceInputContext,
  reconcileVoiceOrdinalForStaff,
  withInputContextVoiceAssignment,
  notesCollidingInActiveVoice,
  createVoiceAwarePartNote,
  insertVoiceAwareChordNotes,
  listValidVoiceOrdinalsForStaff,
  buildPartVoiceInputContextFromCaret,
} from "@/lib/notation/voices/partVoiceAwareInput";

export type {
  VoiceRenderStemDirection,
  VoiceRenderDiagnosticCode,
  VoiceRenderDiagnostic,
  PartVoiceNoteTickable,
  PartVoiceRestTickable,
  PartVoiceTickable,
  PreparedPartVoiceMeasure,
  PreparePartMeasureVoicesResult,
  PreparedCrossStaffBeam,
  PreparedTieRelation,
  PreparedSlurRelation,
  PreparedTupletRelation,
  PreparedBeamOverride,
} from "@/lib/notation/voices/partVoiceRenderTypes";

export {
  resolveVoiceStemPolicy,
  detectStemPolicyConflicts,
  type ResolveVoiceStemPolicyInput,
  type ResolveVoiceStemPolicyResult,
} from "@/lib/notation/voices/resolveVoiceStemPolicy";

export {
  validateMeasureVoiceDurations,
  type ValidateMeasureVoiceDurationsInput,
} from "@/lib/notation/voices/validateMeasureVoiceDurations";

export {
  preparePartMeasureVoices,
  measureWidthsFromVoicePlan,
  type PreparePartMeasureVoicesInput,
} from "@/lib/notation/voices/preparePartMeasureVoices";

export {
  createEmptyVoiceHitboxRegistry,
  clearVoiceHitboxes,
  rebuildVoiceHitboxesForPart,
  type PartVoiceHitbox,
  type PartVoiceHitboxRegistry,
} from "@/lib/notation/voices/partVoiceHitboxes";

export {
  tickableToStaveNoteSpec,
  applyStemDirection,
  preparedTickableToStaveNote,
  tickablesBeatTotal,
  formatAndDrawPreparedMeasureVoices,
  drawPreparedTies,
  drawPreparedSlurs,
  drawPreparedGlissandos,
  type FormatPreparedMeasureVoicesInput,
  type FormatPreparedMeasureVoicesResult,
  type DrawPreparedTiesInput,
  type DrawPreparedSlursInput,
} from "@/lib/notation/voices/partVoiceVexflow";
