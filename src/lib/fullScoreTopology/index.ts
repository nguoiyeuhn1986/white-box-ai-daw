/**
 * Phase 3H.2–3H.9 — Full Score / store topology apply + surface activation.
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
} from "./topologyViaStore";
