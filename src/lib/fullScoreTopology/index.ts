/**
 * Phase 3H.2–3H.9 / 4.9 — Full Score / store topology apply + surface activation.
 */

export {
  commitAddInstrumentToStore,
  commitRemoveInstrumentToStore,
  commitReorderInstrumentToStore,
  commitReorderFamilyToStore,
  commitAddAuxiliaryStaffToStore,
  commitRemoveAuxiliaryStaffToStore,
  commitCreateDivisiStructureToStore,
  commitUpdateDivisiStructureToStore,
  commitReturnToUnisonToStore,
  commitRemoveDivisiStructureToStore,
  commitSetInstrumentDoublingToStore,
  commitAddInstrumentChangeToStore,
  commitUpdateInstrumentChangeToStore,
  commitRemoveInstrumentChangeToStore,
  commitSetStaffClefPolicyToStore,
  commitSetStaffTypeToStore,
  commitSetInstrumentTranspositionPolicyToStore,
  commitSetInstrumentVisibilityToStore,
  commitCreateSectionModeSpanToStore,
  commitUpdateSectionModeSpanToStore,
  commitRemoveSectionModeSpanToStore,
  commitSetDivisiAssignmentToStore,
  commitCreateCueDirectiveToStore,
  commitUpdateCueDirectiveToStore,
  commitRemoveCueDirectiveToStore,
  commitCreatePartDefinitionToStore,
  commitUpdatePartDefinitionToStore,
  commitRemovePartDefinitionToStore,
  commitCreateCondensingGroupToStore,
  commitUpdateCondensingGroupToStore,
  commitRemoveCondensingGroupToStore,
  commitCreatePercussionMapToStore,
  commitUpdatePercussionMapToStore,
  commitRemovePercussionMapToStore,
  commitSetPercussionSoundToStore,
  commitSetPercussionNoteheadToStore,
  type CommitFullScoreTopologyResult,
  type TopologyStoreHooks,
} from "./applyFullScoreTopologyToStore";

export {
  resolveFullScoreTopologyCommands,
  type FullScoreTopologyCommandState,
  type FullScoreTopologyCommandAvailability,
  type TopologyAddInstrumentRequest,
} from "./topologyCommandPolicy";

export {
  isFullScoreTopologyAllowedShortcut,
  shouldRouteFullScoreTopologyShortcut,
  shouldHandleFullScoreTopologyShortcut,
  type FullScoreTopologyShortcutAction,
  type ShouldRouteFullScoreTopologyShortcutInput,
} from "./topologyKeyboardPolicy";

export {
  listFullScoreTopologyCommands,
  type TopologyUiActionId,
  type TopologyUiCommandDescriptor,
} from "./topologyUiCatalog";

export {
  migrateOrchestralTopologyFields,
  isTopologyMigrationIdempotent,
} from "./migrateOrchestralTopology";

export {
  addFullScoreInstrumentViaStore,
  removeFullScoreInstrumentViaStore,
  reorderFullScoreInstrumentViaStore,
  reorderFullScoreFamilyViaStore,
  addFullScoreAuxiliaryStaffViaStore,
  removeFullScoreAuxiliaryStaffViaStore,
  createFullScoreDivisiViaStore,
  updateFullScoreDivisiViaStore,
  returnFullScoreToUnisonViaStore,
  removeFullScoreDivisiViaStore,
  setFullScoreInstrumentDoublingViaStore,
  addFullScoreInstrumentChangeViaStore,
  updateFullScoreInstrumentChangeViaStore,
  removeFullScoreInstrumentChangeViaStore,
  setFullScoreStaffClefPolicyViaStore,
  setFullScoreStaffTypeViaStore,
  setFullScoreInstrumentTranspositionPolicyViaStore,
  setFullScoreInstrumentVisibilityViaStore,
  createFullScoreSectionModeSpanViaStore,
  updateFullScoreSectionModeSpanViaStore,
  removeFullScoreSectionModeSpanViaStore,
  setFullScoreDivisiAssignmentViaStore,
  createFullScoreCueDirectiveViaStore,
  updateFullScoreCueDirectiveViaStore,
  removeFullScoreCueDirectiveViaStore,
  createFullScorePartDefinitionViaStore,
  updateFullScorePartDefinitionViaStore,
  removeFullScorePartDefinitionViaStore,
  createFullScoreCondensingGroupViaStore,
  updateFullScoreCondensingGroupViaStore,
  removeFullScoreCondensingGroupViaStore,
  createFullScorePercussionMapViaStore,
  updateFullScorePercussionMapViaStore,
  removeFullScorePercussionMapViaStore,
  setFullScorePercussionSoundViaStore,
  setFullScorePercussionNoteheadViaStore,
} from "./topologyViaStore";

export {
  FULL_SCORE_ORCHESTRAL_SEMANTICS_COMMAND_TYPES,
  CURRENT_PART_ORCHESTRAL_SEMANTICS_ALLOWLIST,
  resolveOrchestralSemanticsSurfacePolicy,
  isFullScoreOrchestralSemanticsCommand,
  isCurrentPartOrchestralSemanticsAllowed,
  assertExactTopologyAllowlistMembership,
  type OrchestralSemanticsSurface,
  type OrchestralSemanticsSurfaceDecision,
} from "./orchestralSemanticsSurfacePolicy";

export {
  buildOrchestralSemanticsCacheContextHash,
  hashPercussionMapsForCache,
  hashCueDirectivesForCache,
  hashPartDefinitionsForCache,
  type OrchestralSemanticsCacheContextInput,
} from "./orchestralSemanticsCacheContext";
