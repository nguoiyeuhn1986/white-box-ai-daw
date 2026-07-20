/**
 * Phase 3A.1–3A.8 — Canonical editing command bus.
 *
 * Contracts, registry, dispatcher, transactions, history, policies,
 * domain events, invalidation, and Current Part staff/voice pilot.
 * Full Score stays read-only. Phase 3B not started.
 */

export {
  asEditCommandId,
  asEditTransactionId,
  asEditRevision,
  type EditCommandId,
  type EditTransactionId,
  type EditRevision,
} from "./ids";

export {
  EDIT_COMMAND_SOURCES,
  type EditCommandSource,
  type EditCommandEnvelope,
  type EditingIdFactory,
  type EditCommandContext,
  type EditCommandStatus,
  type EditCommandDiagnostic,
  type EditChangeSet,
  type EditCommandResult,
} from "./types";

export {
  EMPTY_EDIT_CHANGE_SET,
  createEditChangeSet,
  normalizeEditChangeSet,
  mergeEditChangeSets,
  dedupeSortIds,
  type EditChangeSetInput,
} from "./changeSet";

export {
  appliedEditResult,
  noopEditResult,
  rejectedEditResult,
} from "./result";

export {
  createEditCommandEnvelope,
  createSequentialEditingIdFactory,
  createEditCommandContext,
  type CreateEditCommandEnvelopeInput,
  type SequentialEditingIdFactoryOptions,
  type CreateEditCommandContextInput,
} from "./envelope";

export {
  EDIT_COMMAND_DIAGNOSTIC_CODES,
  type EditCommandDiagnosticCode,
} from "./diagnostics";

export {
  FOUNDATION_TEST_HANDLER_CAPABILITIES,
  type EditCommandHandler,
  type AnyEditCommandHandler,
  type EditCommandHandlerCapabilities,
  type EditCommandSurface,
} from "./handler";

export {
  createEditCommandRegistry,
  registerEditCommandHandler,
  resolveEditCommandHandler,
  listRegisteredEditCommands,
  editCommandHandlerKey,
  type EditCommandRegistry,
  type RegisteredEditCommandInfo,
  type RegisterEditCommandHandlerResult,
  type ResolveEditCommandHandlerResult,
} from "./registry";

export {
  dispatchEditCommand,
  type DispatchEditCommandInput,
} from "./dispatch";

export {
  createEditTransaction,
  dispatchEditTransaction,
  getEditTransactionDepthForTests,
  type EditTransaction,
  type EditTransactionResult,
  type DispatchEditTransactionInput,
  type CreateEditTransactionInput,
} from "./transaction";

export {
  createAppliedEditTransactionRecord,
  type AppliedEditTransactionRecord,
  type CreateAppliedEditTransactionRecordInput,
} from "./appliedRecord";

export {
  computeEngravingMetaFingerprint,
  toNotationHistorySnapshot,
  cloneNotationHistorySnapshot,
  createEmptyCommandBusHistoryState,
  withCommandBusHistoryFields,
  snapshotsEqual,
  isValidNotationHistorySnapshot,
  nextEditRevision,
  type CommandBusHistoryState,
} from "./historyState";

export {
  createInMemoryEditHistoryAdapter,
  type EditHistoryAdapter,
  type EditHistoryEntry,
  type EditHistoryAdapterCommitResult,
  type EditHistoryAdapterRestoreResult,
  type CreateInMemoryEditHistoryAdapterOptions,
} from "./historyAdapter";

export {
  executeEditTransactionWithHistory,
  type CommandBusExecutionResult,
  type ExecuteEditTransactionWithHistoryInput,
} from "./executeWithHistory";

export {
  EDIT_HISTORY_DIAGNOSTIC_CODES,
  type EditHistoryDiagnosticCode,
} from "./historyDiagnostics";

export {
  DISABLED_EDIT_COMMAND_SOURCES,
  validateCommandEnvelope,
  validateCommandSource,
  validateCommandSurfacePolicy,
  validateCommandScope,
  validateExpectedRevision,
  evaluateEditCommandPolicies,
  type EditPolicyDecision,
  type EditCommandScopeClaim,
  type EditScopedPayload,
  type EditCommandContextWithScope,
} from "./policy";

export {
  TEST_NOOP_TYPE,
  TEST_REJECT_TYPE,
  TEST_APPLY_TYPE,
  TEST_COMMAND_VERSION,
  createEmptyFoundationTestState,
  testNoopHandler,
  testRejectHandler,
  testApplyHandler,
  registerFoundationTestHandlers,
  type FoundationTestState,
  type TestNoopCommand,
  type TestRejectCommand,
  type TestApplyCommand,
} from "./referenceCommands";

export {
  HISTORY_NOOP_TYPE,
  HISTORY_REJECT_TYPE,
  HISTORY_APPLY_TYPE,
  HISTORY_COMMAND_VERSION,
  historyHeuristicCounters,
  historyNoopHandler,
  historyRejectHandler,
  historyApplyHandler,
  registerHistoryTestHandlers,
  type HistoryNoopCommand,
  type HistoryRejectCommand,
  type HistoryApplyCommand,
} from "./historyTestCommands";

export type { EditingDomainEvent } from "./domainEvents";

export {
  EMPTY_EDIT_INVALIDATION_PLAN,
  deriveEditInvalidationPlan,
  type EditInvalidationPlan,
  type EditSystemMapping,
  type EditRelationSpanMapping,
  type DeriveEditInvalidationPlanInput,
} from "./invalidationPlan";

export {
  assertAppliedChangeSetCompleteness,
  type AssertAppliedChangeSetInput,
} from "./changeSetAssertions";

export {
  createInMemoryEditSideEffectState,
  createInMemoryEditSideEffectAdapter,
  type EditSideEffectAdapter,
  type InMemoryEditSideEffectState,
} from "./sideEffects";

export {
  publishAppliedEditEffects,
  publishRejectedEditEffects,
  publishHistoryEditEffects,
  publishCurrentPartOpenEffects,
  type EditEffectsResult,
  type PublishAppliedEditEffectsInput,
  type PublishRejectedEditEffectsInput,
  type PublishHistoryEditEffectsInput,
} from "./editEffects";

export {
  executeEditHistoryUndoWithEffects,
  executeEditHistoryRedoWithEffects,
  type ExecuteEditHistoryNavigationInput,
  type EditHistoryNavigationResult,
} from "./historyEffects";

export {
  MOVE_NOTES_TO_STAFF_V1,
  ASSIGN_NOTES_TO_VOICE_V1,
  CURRENT_PART_PILOT_COMMAND_VERSION,
  CURRENT_PART_PILOT_HANDLER_CAPABILITIES,
  moveNotesToStaffV1Handler,
  assignNotesToVoiceV1Handler,
  registerCurrentPartPilotHandlers,
  type MoveNotesToStaffV1Payload,
  type AssignNotesToVoiceV1Payload,
  type MoveNotesToStaffV1Command,
  type AssignNotesToVoiceV1Command,
} from "./currentPartPilotCommands";

export {
  INSERT_FULL_SCORE_NOTE_V1,
  FULL_SCORE_INSERT_COMMAND_VERSION,
  FULL_SCORE_INSERT_HANDLER_CAPABILITIES,
  INSERT_NOTE_DIAGNOSTIC_CODES,
  insertFullScoreNoteV1Handler,
  registerFullScoreInsertHandlers,
  type InsertFullScoreNotePayloadV1,
  type InsertFullScoreNoteCommandV1,
  type InsertNoteDiagnosticCode,
} from "./fullScoreInsertCommands";

export {
  INSERT_FULL_SCORE_CHORD_V1,
  FULL_SCORE_CHORD_COMMAND_VERSION,
  FULL_SCORE_CHORD_HANDLER_CAPABILITIES,
  INSERT_CHORD_DIAGNOSTIC_CODES,
  insertFullScoreChordV1Handler,
  type InsertFullScoreChordNoteV1,
  type InsertFullScoreChordPayloadV1,
  type InsertFullScoreChordCommandV1,
  type InsertChordDiagnosticCode,
} from "./fullScoreChordCommands";

export {
  DELETE_FULL_SCORE_NOTES_V1,
  FULL_SCORE_DELETE_COMMAND_VERSION,
  FULL_SCORE_DELETE_HANDLER_CAPABILITIES,
  DELETE_NOTES_DIAGNOSTIC_CODES,
  deleteFullScoreNotesV1Handler,
  registerFullScoreDeleteHandlers,
  type DeleteFullScoreNotesPayloadV1,
  type DeleteFullScoreNotesCommandV1,
  type DeleteNotesDiagnosticCode,
} from "./fullScoreDeleteCommands";

export {
  REPITCH_FULL_SCORE_NOTES_V1,
  FULL_SCORE_REPITCH_COMMAND_VERSION,
  FULL_SCORE_REPITCH_HANDLER_CAPABILITIES,
  REPITCH_NOTES_DIAGNOSTIC_CODES,
  repitchFullScoreNotesV1Handler,
  registerFullScoreRepitchHandlers,
  type FullScoreRepitchChangeV1,
  type RepitchFullScoreNotesPayloadV1,
  type RepitchFullScoreNotesCommandV1,
  type RepitchNotesDiagnosticCode,
} from "./fullScoreRepitchCommands";

export {
  SET_FULL_SCORE_NOTE_DURATION_V1,
  MOVE_FULL_SCORE_NOTES_IN_TIME_V1,
  FULL_SCORE_RHYTHMIC_COMMAND_VERSION,
  FULL_SCORE_RHYTHMIC_HANDLER_CAPABILITIES,
  RHYTHMIC_EDIT_DIAGNOSTIC_CODES,
  setFullScoreNoteDurationV1Handler,
  moveFullScoreNotesInTimeV1Handler,
  registerFullScoreRhythmicHandlers,
  type SetFullScoreNoteDurationPayloadV1,
  type SetFullScoreNoteDurationCommandV1,
  type FullScoreTimeMoveTargetV1,
  type MoveFullScoreNotesInTimePayloadV1,
  type MoveFullScoreNotesInTimeCommandV1,
  type RhythmicEditDiagnosticCode,
} from "./fullScoreRhythmicCommands";

export {
  REASSIGN_FULL_SCORE_NOTES_TO_STAFF_V1,
  REASSIGN_FULL_SCORE_NOTES_TO_VOICE_V1,
  FULL_SCORE_REASSIGN_COMMAND_VERSION,
  FULL_SCORE_REASSIGN_HANDLER_CAPABILITIES,
  REASSIGN_DIAGNOSTIC_CODES,
  reassignFullScoreNotesToStaffV1Handler,
  reassignFullScoreNotesToVoiceV1Handler,
  registerFullScoreReassignHandlers,
  type ReassignFullScoreNotesToStaffPayloadV1,
  type ReassignFullScoreNotesToStaffCommandV1,
  type ReassignFullScoreNotesToVoicePayloadV1,
  type ReassignFullScoreNotesToVoiceCommandV1,
  type ReassignDiagnosticCode,
} from "./fullScoreReassignCommands";

export {
  getCurrentPartPilotDevMetadata,
  getCurrentPartPilotEditRevision,
  resetCurrentPartPilotDevMetadataForTests,
  recordCurrentPartPilotDevMetadata,
  setCurrentPartPilotEditRevision,
  type CurrentPartPilotDevMetadata,
} from "./currentPartPilotDiagnostics";

export {
  getCurrentPartPilotRegistry,
  resetCurrentPartPilotRegistryForTests,
  createStorePushHistoryAdapter,
  commandBusStateFromNotationSnapshot,
  runCurrentPartPilotTransaction,
  createMoveNotesToStaffTransaction,
  createAssignNotesToVoiceTransaction,
  groupNotesByVoiceOrdinal,
  createPilotSideEffectRecorder,
  type CurrentPartScoreDocumentSlice,
  type RunCurrentPartPilotTransactionInput,
} from "./currentPartPilotAdapter";

export {
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  FULL_SCORE_NOTE_EDIT_SURFACE_ALLOWLIST,
  FULL_SCORE_CLIPBOARD_SURFACE_ALLOWLIST,
  FULL_SCORE_STRUCTURAL_SURFACE_ALLOWLIST,
  FULL_SCORE_RELATION_SURFACE_ALLOWLIST,
  FULL_SCORE_TUPLET_BEAM_SURFACE_ALLOWLIST,
  FULL_SCORE_ARTICULATION_DYNAMIC_SURFACE_ALLOWLIST,
  FULL_SCORE_HAIRPIN_EXPRESSION_SURFACE_ALLOWLIST,
  FULL_SCORE_PEDAL_OTTAVA_TREMOLO_SURFACE_ALLOWLIST,
  FULL_SCORE_ARPEGGIO_GLISSANDO_SURFACE_ALLOWLIST,
  FULL_SCORE_TOPOLOGY_SURFACE_ALLOWLIST,
  FULL_SCORE_SCORE_EVENT_SURFACE_ALLOWLIST,
  FULL_SCORE_LAYOUT_SURFACE_ALLOWLIST,
  FULL_SCORE_GENERATION_SURFACE_ALLOWLIST,
  isFullScoreSurfaceMutationAllowed,
  type FullScoreSurfaceAllowedCommandType,
} from "./policy";

export {
  getFullScoreInsertRegistry,
  resetFullScoreInsertRegistryForTests,
  runFullScoreInsertTransaction,
  createInsertFullScoreNoteTransaction,
  createInsertFullScoreChordTransaction,
  type FullScoreInsertDocumentSlice,
  type RunFullScoreInsertTransactionInput,
} from "./fullScoreInsertAdapter";

export {
  getFullScoreEditRegistry,
  resetFullScoreEditRegistryForTests,
  registerAllFullScoreMutationHandlers,
  registerFullScoreEditMutationHandlers,
  runFullScoreMultiScopeEditTransaction,
  type FullScoreEditDocumentSlice,
  type RunFullScoreMultiScopeEditTransactionInput,
} from "./fullScoreEditAdapter";

export {
  getFullScoreMultiScopeMarksRegistry,
  resetFullScoreMultiScopeMarksRegistryForTests,
  runFullScoreMultiScopeMarksTransaction,
  type RunFullScoreMultiScopeMarksTransactionInput,
} from "./fullScoreMultiScopeMarksAdapter";

// Phase 3F.9 structural adapter is imported from
// `@/lib/editing/commandBus/fullScoreStructuralAdapter` directly (not this
// barrel) to avoid circular init with structuralEditing.

export type { EditCommandScoreDocumentSlice } from "./types";
