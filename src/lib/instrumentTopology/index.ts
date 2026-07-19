/**
 * Phase 3H.1–3H.8 — Canonical instrument and staff topology command model.
 *
 * Contracts, validation, ADD/REMOVE instruments (3H.2), REORDER (3H.3),
 * auxiliary staff (3H.4), explicit divisi / unison (3H.5),
 * doubling / instrument changes (3H.6),
 * transposition / clef / staff-type policies (3H.7),
 * part availability / visibility sync (3H.8).
 * No React UI. No print/export generation.
 */

export type {
  CanonicalInstrumentId,
  ScoreFamily,
  StaffType,
  InstrumentTopologyRole,
  StaffTopologyRole,
  ProjectInstrumentInstance,
  ProjectStaffDefinition,
  InstrumentTopologyState,
  TopologyChangeSet,
  TopologyCommandScope,
} from "./types";

export {
  asCanonicalInstrumentId,
  SCORE_FAMILIES,
} from "./types";

export {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnosticCode,
  type TopologyDiagnosticSeverity,
  type TopologyDiagnostic,
} from "./diagnostics";

export {
  TOPOLOGY_COMMAND_VERSION,
  TOPOLOGY_COMMAND_TYPES,
  ADD_INSTRUMENT_V1,
  REMOVE_INSTRUMENT_V1,
  REORDER_INSTRUMENT_V1,
  REORDER_FAMILY_V1,
  ADD_AUXILIARY_STAFF_V1,
  REMOVE_AUXILIARY_STAFF_V1,
  CREATE_DIVISI_STRUCTURE_V1,
  UPDATE_DIVISI_STRUCTURE_V1,
  RETURN_TO_UNISON_V1,
  REMOVE_DIVISI_STRUCTURE_V1,
  SET_INSTRUMENT_DOUBLING_V1,
  ADD_INSTRUMENT_CHANGE_V1,
  UPDATE_INSTRUMENT_CHANGE_V1,
  REMOVE_INSTRUMENT_CHANGE_V1,
  SET_STAFF_CLEF_POLICY_V1,
  SET_STAFF_TYPE_V1,
  SET_INSTRUMENT_TRANSPOSITION_POLICY_V1,
  SET_INSTRUMENT_VISIBILITY_V1,
  CREATE_SECTION_MODE_SPAN_V1,
  UPDATE_SECTION_MODE_SPAN_V1,
  REMOVE_SECTION_MODE_SPAN_V1,
  SET_DIVISI_ASSIGNMENT_V1,
  CREATE_CUE_DIRECTIVE_V1,
  UPDATE_CUE_DIRECTIVE_V1,
  REMOVE_CUE_DIRECTIVE_V1,
  CREATE_PART_DEFINITION_V1,
  UPDATE_PART_DEFINITION_V1,
  REMOVE_PART_DEFINITION_V1,
  CREATE_CONDENSING_GROUP_V1,
  UPDATE_CONDENSING_GROUP_V1,
  REMOVE_CONDENSING_GROUP_V1,
  CREATE_PERCUSSION_MAP_V1,
  UPDATE_PERCUSSION_MAP_V1,
  REMOVE_PERCUSSION_MAP_V1,
  SET_PERCUSSION_SOUND_V1,
  SET_PERCUSSION_NOTEHEAD_V1,
  type TopologyCommandType,
  type TopologyCommandContractV1,
  type TopologyCommandPayloadV1,
  type InstrumentInsertionPoint,
  type AddInstrumentPayloadV1,
  type InstrumentRemovalContentPolicy,
  type InstrumentRemovalRoutingPolicy,
  type RemoveInstrumentPayloadV1,
  type ReorderInstrumentDestination,
  type InstrumentReorderFamilyPolicy,
  type ReorderInstrumentPayloadV1,
  type ReorderFamilyPayloadV1,
  type AuxiliaryStaffRoleV1,
  type AddAuxiliaryStaffPayloadV1,
  type AuxiliaryStaffRemovalContentPolicy,
  type RemoveAuxiliaryStaffPayloadV1,
  type CreateDivisiStructurePayloadV1,
  type UpdateDivisiStructurePayloadV1,
  type ReturnToUnisonPayloadV1,
  type RemoveDivisiStructurePayloadV1,
  type CreateSectionModeSpanPayloadV1,
  type UpdateSectionModeSpanPayloadV1,
  type RemoveSectionModeSpanPayloadV1,
  type SetDivisiAssignmentPayloadV1,
  type CreateCueDirectivePayloadV1,
  type UpdateCueDirectivePayloadV1,
  type RemoveCueDirectivePayloadV1,
  type CreatePartDefinitionPayloadV1,
  type UpdatePartDefinitionPayloadV1,
  type RemovePartDefinitionPayloadV1,
  type CreateCondensingGroupPayloadV1,
  type UpdateCondensingGroupPayloadV1,
  type RemoveCondensingGroupPayloadV1,
  type CreatePercussionMapPayloadV1,
  type UpdatePercussionMapPayloadV1,
  type RemovePercussionMapPayloadV1,
  type SetPercussionSoundPayloadV1,
  type SetPercussionNoteheadPayloadV1,
  type SetInstrumentDoublingPayloadV1,
  type AddInstrumentChangePayloadV1,
  type UpdateInstrumentChangePayloadV1,
  type RemoveInstrumentChangePayloadV1,
  type SetStaffClefPolicyPayloadV1,
  type SetStaffTypePayloadV1,
  type SetInstrumentTranspositionPolicyPayloadV1,
  type SetInstrumentVisibilityPayloadV1,
} from "./commands";

export {
  createEmptyTopologyChangeSet,
  normalizeTopologyChangeSet,
  emptyOrchestralSemanticsInvalidation,
  hasOrchestralSemanticsInvalidation,
  type TopologyChangeSetInput,
  type OrchestralSemanticsInvalidationFlags,
} from "./changeSet";

export {
  validateInstrumentTopology,
  validateInstrumentStaffOwnership,
  validateTopologyCommandScope,
  type TopologyValidationResult,
} from "./validate";

export {
  normalizeInstrumentOrder,
  normalizeStaffOrder,
  normalizeInstrumentTopologyState,
} from "./normalize";

export {
  createTopologyIdFactory,
  type TopologyIdFactory,
} from "./topologyIdentity";

export {
  type ScoreTopologySnapshot,
  cloneScoreTopologySnapshot,
  emptyScoreTopologySnapshot,
  orderedInstruments,
  reindexInstrumentScoreOrders,
  listDivisiStructures,
  listInstrumentDoublings,
  listInstrumentChanges,
  listCueDirectives,
  listPartDefinitions,
  listCondensingGroups,
  listPercussionMapsFromSnapshot,
  listInstrumentTranspositionPolicies,
  listStaffClefPolicies,
  listStaffTypePolicies,
} from "./scoreTopologySnapshot";

export {
  resolveStaffTopologyTemplate,
  staffTemplateSeedFieldsForRegistryId,
} from "./resolveStaffTopologyTemplate";

export { planDuplicateDisplayNames } from "./duplicateDisplayNames";

export { resolveInstrumentInsertionIndex } from "./resolveInstrumentInsertionIndex";

export {
  planAddInstrument,
  validateAddInstrumentPlan,
  type AddInstrumentPlanDetails,
  type PlanAddInstrumentResult,
} from "./planAddInstrument";

export {
  applyAddInstrumentPlan,
  countCanonicalRestNotes,
} from "./applyAddInstrument";

export {
  analyzeInstrumentRemoval,
  type InstrumentRemovalAnalysis,
} from "./analyzeInstrumentRemoval";

export {
  planRemoveInstrument,
  type RemoveInstrumentPlanDetails,
  type PlanRemoveInstrumentResult,
} from "./planRemoveInstrument";

export { applyRemoveInstrumentPlan } from "./applyRemoveInstrument";

export { topologyChangeSetToEditChangeSet } from "./topologyChangeSetBridge";

export { rebuildTopologyGroups } from "./rebuildTopologyGroups";

export {
  getCanonicalStaffCapabilities,
  isAuxiliaryStaffRoleEligible,
  type CanonicalStaffCapabilities,
  type AuxiliaryStaffRole,
} from "./registryStaffCapabilities";

export {
  planAddAuxiliaryStaff,
  validateAddAuxiliaryStaffPlan,
  type AddAuxiliaryStaffPlanDetails,
  type PlanAddAuxiliaryStaffResult,
} from "./planAddAuxiliaryStaff";

export { applyAddAuxiliaryStaffPlan } from "./applyAddAuxiliaryStaff";

export {
  analyzeAuxiliaryStaffRemoval,
  isRemovableAuxiliaryStaffRole,
  type AuxiliaryStaffRemovalAnalysis,
} from "./analyzeAuxiliaryStaffRemoval";

export {
  planRemoveAuxiliaryStaff,
  type RemoveAuxiliaryStaffPlanDetails,
  type PlanRemoveAuxiliaryStaffResult,
} from "./planRemoveAuxiliaryStaff";

export { applyRemoveAuxiliaryStaffPlan } from "./applyRemoveAuxiliaryStaff";

export {
  CANONICAL_SCORE_FAMILY_ORDER,
  canonicalFamilyRank,
  partitionInstrumentsByScoreFamily,
  planRestoreCanonicalInstrumentOrder,
  applyRestoreCanonicalInstrumentOrderPlan,
  type RestoreCanonicalOrderPlanDetails,
  type PlanRestoreCanonicalOrderResult,
} from "./canonicalFamilyOrder";

export {
  planReorderInstrument,
  type ReorderInstrumentPlanDetails,
  type PlanReorderInstrumentResult,
} from "./planReorderInstrument";

export {
  planReorderFamily,
  type ReorderFamilyPlanDetails,
  type PlanReorderFamilyResult,
} from "./planReorderFamily";

export {
  applyReorderInstrumentPlan,
  applyReorderFamilyPlan,
} from "./applyReorderTopology";

export {
  addInstrumentV1Handler,
  registerAddInstrumentHandlers,
  ADD_INSTRUMENT_HANDLER_CAPABILITIES,
  type AddInstrumentCommandV1,
} from "./addInstrumentCommand";

export {
  removeInstrumentV1Handler,
  registerRemoveInstrumentHandlers,
  REMOVE_INSTRUMENT_HANDLER_CAPABILITIES,
  type RemoveInstrumentCommandV1,
} from "./removeInstrumentCommand";

export {
  reorderInstrumentV1Handler,
  registerReorderInstrumentHandlers,
  REORDER_INSTRUMENT_HANDLER_CAPABILITIES,
  type ReorderInstrumentCommandV1,
} from "./reorderInstrumentCommand";

export {
  reorderFamilyV1Handler,
  registerReorderFamilyHandlers,
  REORDER_FAMILY_HANDLER_CAPABILITIES,
  type ReorderFamilyCommandV1,
} from "./reorderFamilyCommand";

export {
  addAuxiliaryStaffV1Handler,
  registerAddAuxiliaryStaffHandlers,
  ADD_AUXILIARY_STAFF_HANDLER_CAPABILITIES,
  type AddAuxiliaryStaffCommandV1,
} from "./addAuxiliaryStaffCommand";

export {
  removeAuxiliaryStaffV1Handler,
  registerRemoveAuxiliaryStaffHandlers,
  REMOVE_AUXILIARY_STAFF_HANDLER_CAPABILITIES,
  type RemoveAuxiliaryStaffCommandV1,
} from "./removeAuxiliaryStaffCommand";

export {
  asDivisiStructureId,
  cloneDivisiStructure,
  cloneScorePositionAnchor,
  cloneDivisiAssignment,
  compareScorePositionAnchors,
  defaultDivisiLabels,
  divisionStaffCountForMode,
  divisiRangesOverlap,
  normalizeSectionPlayingMode,
  toPersistedDivisiMode,
  isSectionPlayingMode,
  isSplittingSectionMode,
  staffIdsForDivisiStructure,
  type DivisiStructureId,
  type ScorePositionAnchor,
  type SectionPlayingMode,
  type SectionLabelPolicy,
  type DivisiAssignmentLane,
  type DivisiAssignment,
  type DivisiMode,
  type DivisiStructure,
  type DivisiVoiceToStaffMapping,
  type DivisiNoteDistributionPolicy,
  type ReturnToUnisonContentPolicy,
  type RemoveDivisiContentPolicy,
} from "./divisiTypes";

export {
  getCanonicalDivisiCapabilities,
  isDivisiModeEligible,
  isSectionPlayingModeEligible,
  type CanonicalDivisiCapabilities,
} from "./registryDivisiCapabilities";

export {
  toSectionModeSpan,
  type SectionModeSpan,
} from "./sectionPlayingViews";

export {
  resolveSectionModeDisplayLabel,
  resolveEffectiveSectionModeAtPosition,
  resolveSectionModeSequence,
  resolveSectionModeFragments,
  resolveSectionModeCondensingEligibility,
  type SectionModeDisplayLabel,
} from "./resolveSectionPlayingMode";

export {
  planDivisiStructureRemapsOnSplit,
  planDivisiStructureRemapsOnJoin,
  planDivisiStructureRemapsOnDelete,
  applyDivisiStructureAnchorRemaps,
  applyDivisiStructureRemapsToTopology,
  type DivisiStructureAnchorRemap,
  type DivisiStructureDeletePolicy,
} from "./remapDivisiStructureAnchors";

export {
  planCreateSectionModeSpan,
  type CreateSectionModeSpanPlanDetails,
  type PlanCreateSectionModeSpanResult,
} from "./planCreateSectionModeSpan";

export {
  planUpdateSectionModeSpan,
  planRemoveSectionModeSpan,
  planSetDivisiAssignment,
  type UpdateSectionModeSpanPlanDetails,
  type PlanUpdateSectionModeSpanResult,
  type RemoveSectionModeSpanPlanDetails,
  type PlanRemoveSectionModeSpanResult,
  type SetDivisiAssignmentPlanDetails,
  type PlanSetDivisiAssignmentResult,
} from "./planUpdateSectionModeSpan";

export {
  applyCreateSectionModeSpanPlan,
  applyUpdateSectionModeSpanPlan,
  applyRemoveSectionModeSpanPlan,
  applySetDivisiAssignmentPlan,
} from "./applySectionModeSpanPlans";

export {
  createSectionModeSpanV1Handler,
  updateSectionModeSpanV1Handler,
  removeSectionModeSpanV1Handler,
  setDivisiAssignmentV1Handler,
  registerSectionModeSpanHandlers,
  type CreateSectionModeSpanCommandV1,
  type UpdateSectionModeSpanCommandV1,
  type RemoveSectionModeSpanCommandV1,
  type SetDivisiAssignmentCommandV1,
} from "./sectionModeSpanCommands";

export {
  asCueDirectiveId,
  cloneCueDirective,
  cloneCueRange,
  cueRangeIsOrdered,
  type CueDirectiveId,
  type CueLabelPolicy,
  type CueStemPolicy,
  type CueRange,
  type CueDirective,
} from "./cueDirectiveTypes";

export {
  resolveCueProjection,
  resolveCueDisplayLabel,
  cueProjectionExcludedFromPlayback,
  cueProjectionExcludedFromNormalMutation,
  isCanonicalNoteId,
  type CueProjectedNote,
  type CueProjectionResult,
  type CueDestinationContext,
} from "./resolveCueProjection";

export { validateCueDirective } from "./validateCueDirective";

export {
  planCueDirectiveRemapsOnSplit,
  planCueDirectiveRemapsOnJoin,
  planCueDirectiveRemapsOnDelete,
  applyCueDirectiveAnchorRemaps,
  applyCueDirectiveRemapsToTopology,
  type CueDirectiveAnchorRemap,
  type CueDirectiveDeletePolicy,
} from "./remapCueDirectiveAnchors";

export {
  planCreateCueDirective,
  type CreateCueDirectivePlanDetails,
  type PlanCreateCueDirectiveResult,
} from "./planCreateCueDirective";

export {
  planUpdateCueDirective,
  planRemoveCueDirective,
  cleanupCueDirectivesForMissingSource,
  type UpdateCueDirectivePlanDetails,
  type PlanUpdateCueDirectiveResult,
  type RemoveCueDirectivePlanDetails,
  type PlanRemoveCueDirectiveResult,
} from "./planUpdateCueDirective";

export {
  applyCreateCueDirectivePlan,
  applyUpdateCueDirectivePlan,
  applyRemoveCueDirectivePlan,
} from "./applyCueDirectivePlans";

export {
  createCueDirectiveV1Handler,
  updateCueDirectiveV1Handler,
  removeCueDirectiveV1Handler,
  registerCueDirectiveHandlers,
  type CreateCueDirectiveCommandV1,
  type UpdateCueDirectiveCommandV1,
  type RemoveCueDirectiveCommandV1,
} from "./cueDirectiveCommands";

export {
  type PartDefinition,
  type PartPitchMode,
  type PartStaffSelection,
  type PartCuePolicy,
  type PartMultimeasureRestPolicy,
  type PartInstrumentChangePolicy,
  type PartLayoutProfileOwnership,
  clonePartDefinition,
  defaultLayoutProfileIdForPart,
  asPartDefinitionId,
  asPartDefinitionIdFromString,
  DEFAULT_PART_LAYOUT_PROFILE_OWNERSHIP,
} from "./partDefinitionTypes";

export {
  validatePartDefinition,
} from "./validatePartDefinition";

export {
  buildDefaultPartDefinitions,
  resolvePartProjection,
  resolvePartInstrumentSequence,
  resolvePartStaffSet,
  resolvePartLayoutProfile,
  resolvePartDisplayName,
  normalizePartCatalog,
  cleanupPartDefinitionsForRemovedInstruments,
  resolveCurrentPartDefinition,
  resolvePartDefinitionIdForInstrument,
  isPairedStaffPartInstrument,
  type PartCatalogDocument,
  type PartProjectionResult,
  type CurrentPartResolution,
} from "./resolvePartDefinition";

export {
  planCreatePartDefinition,
  planUpdatePartDefinition,
  planRemovePartDefinition,
  ensureDefaultPartForInstrument,
  type CreatePartDefinitionPlanDetails,
  type PlanCreatePartDefinitionResult,
  type UpdatePartDefinitionPlanDetails,
  type PlanUpdatePartDefinitionResult,
  type RemovePartDefinitionPlanDetails,
  type PlanRemovePartDefinitionResult,
} from "./planPartDefinition";

export {
  applyCreatePartDefinitionPlan,
  applyUpdatePartDefinitionPlan,
  applyRemovePartDefinitionPlan,
} from "./applyPartDefinitionPlans";

export {
  createPartDefinitionV1Handler,
  updatePartDefinitionV1Handler,
  removePartDefinitionV1Handler,
  registerPartDefinitionHandlers,
  type CreatePartDefinitionCommandV1,
  type UpdatePartDefinitionCommandV1,
  type RemovePartDefinitionCommandV1,
} from "./partDefinitionCommands";

export {
  type CondensingGroup,
  type CondensingPolicy,
  type CondensingLabelPolicy,
  type CondensingDecision,
  type CondensingPlan,
  type CondensingBlocker,
  type CondensingBlockerCode,
  type CondensedLanePlan,
  type CondensingDerivedLabel,
  type CondensedLaneKind,
  type CondensingPolicyMode,
  asCondensingGroupId,
  cloneCondensingGroup,
  cloneCondensingDecision,
  cloneCondensingPlan,
} from "./condensingTypes";

export {
  planCondensingEligibility,
  validateCondensingGroup,
  condensingDecisionFingerprint,
  type CondensingPlanningDocument,
  type PlanCondensingEligibilityInput,
} from "./planCondensingEligibility";

export {
  planCreateCondensingGroup,
  planUpdateCondensingGroup,
  planRemoveCondensingGroup,
  cleanupCondensingGroupsForRemovedInstruments,
  type CreateCondensingGroupPlanDetails,
  type PlanCreateCondensingGroupResult,
  type UpdateCondensingGroupPlanDetails,
  type PlanUpdateCondensingGroupResult,
  type RemoveCondensingGroupPlanDetails,
  type PlanRemoveCondensingGroupResult,
} from "./planCondensingGroup";

export {
  applyCreateCondensingGroupPlan,
  applyUpdateCondensingGroupPlan,
  applyRemoveCondensingGroupPlan,
} from "./applyCondensingGroupPlans";

export {
  createCondensingGroupV1Handler,
  updateCondensingGroupV1Handler,
  removeCondensingGroupV1Handler,
  registerCondensingGroupHandlers,
  type CreateCondensingGroupCommandV1,
  type UpdateCondensingGroupCommandV1,
  type RemoveCondensingGroupCommandV1,
} from "./condensingGroupCommands";

export {
  type PercussionMap,
  type PercussionSoundDefinition,
  type PercussionSoundDisplay,
  type PercussionNoteheadKind,
  type PercussionStemDirection,
  type PercussionNotationProjection,
  type PercussionSoundRemovalPolicy,
  PERCUSSION_NOTEHEAD_KINDS,
  asPercussionMapId,
  asPercussionSoundId,
  clonePercussionMap,
  clonePercussionSoundDefinition,
  isPercussionNoteheadKind,
} from "./percussionMapTypes";

export {
  listPercussionMaps,
  findPercussionMapForInstrument,
  findPercussionSound,
  resolvePercussionNotationProjection,
  resolvePercussionInstrumentChangeText,
  buildDefaultUnpitchedPercussionMap,
  buildDefaultPitchedPercussionMap,
  buildMultiLinePercussionMap,
  cleanupNotesForRemovedPercussionSounds,
  cleanupPercussionMapsForRemovedInstrument,
  type PercussionMapDocument,
} from "./resolvePercussionMap";

export {
  validatePercussionMap,
  validatePercussionSoundDefinition,
  validateNotePercussionAssociation,
  assertNoForbiddenPercussionPersistence,
} from "./validatePercussionMap";

export {
  planCreatePercussionMap,
  planUpdatePercussionMap,
  planRemovePercussionMap,
  planSetPercussionSound,
  planSetPercussionNotehead,
  type CreatePercussionMapPlanDetails,
  type PlanCreatePercussionMapResult,
  type UpdatePercussionMapPlanDetails,
  type PlanUpdatePercussionMapResult,
  type RemovePercussionMapPlanDetails,
  type PlanRemovePercussionMapResult,
  type SetPercussionSoundPlanDetails,
  type PlanSetPercussionSoundResult,
  type SetPercussionNoteheadPlanDetails,
  type PlanSetPercussionNoteheadResult,
} from "./planPercussionMap";

export {
  applyCreatePercussionMapPlan,
  applyUpdatePercussionMapPlan,
  applyRemovePercussionMapPlan,
  applySetPercussionSoundPlan,
  applySetPercussionNoteheadPlan,
} from "./applyPercussionMapPlans";

export {
  createPercussionMapV1Handler,
  updatePercussionMapV1Handler,
  removePercussionMapV1Handler,
  setPercussionSoundV1Handler,
  setPercussionNoteheadV1Handler,
  registerPercussionMapHandlers,
  type CreatePercussionMapCommandV1,
  type UpdatePercussionMapCommandV1,
  type RemovePercussionMapCommandV1,
  type SetPercussionSoundCommandV1,
  type SetPercussionNoteheadCommandV1,
} from "./percussionMapCommands";

export {
  planCreateDivisiStructure,
  type CreateDivisiStructurePlanDetails,
  type PlanCreateDivisiStructureResult,
} from "./planCreateDivisiStructure";

export {
  planUpdateDivisiStructure,
  type UpdateDivisiStructurePlanDetails,
  type PlanUpdateDivisiStructureResult,
} from "./planUpdateDivisiStructure";

export {
  planReturnToUnison,
  type ReturnToUnisonPlanDetails,
  type PlanReturnToUnisonResult,
} from "./planReturnToUnison";

export {
  planRemoveDivisiStructure,
  type RemoveDivisiStructurePlanDetails,
  type PlanRemoveDivisiStructureResult,
} from "./planRemoveDivisiStructure";

export {
  applyCreateDivisiStructurePlan,
  applyUpdateDivisiStructurePlan,
  applyReturnToUnisonPlan,
  applyRemoveDivisiStructurePlan,
} from "./applyDivisiStructurePlans";

export {
  createDivisiStructureV1Handler,
  updateDivisiStructureV1Handler,
  returnToUnisonV1Handler,
  removeDivisiStructureV1Handler,
  registerDivisiStructureHandlers,
  CREATE_DIVISI_STRUCTURE_HANDLER_CAPABILITIES,
  UPDATE_DIVISI_STRUCTURE_HANDLER_CAPABILITIES,
  RETURN_TO_UNISON_HANDLER_CAPABILITIES,
  REMOVE_DIVISI_STRUCTURE_HANDLER_CAPABILITIES,
  type CreateDivisiStructureCommandV1,
  type UpdateDivisiStructureCommandV1,
  type ReturnToUnisonCommandV1,
  type RemoveDivisiStructureCommandV1,
} from "./divisiStructureCommands";

export {
  asInstrumentDoublingId,
  asInstrumentChangeEventId,
  cloneInstrumentDoublingDefinition,
  cloneInstrumentChangeEvent,
  compareInstrumentChangeAnchors,
  sameInstrumentChangeAnchor,
  sortInstrumentChangeEvents,
  type InstrumentDoublingId,
  type InstrumentChangeEventId,
  type InstrumentDoublingDefinition,
  type InstrumentChangeEvent,
} from "./doublingChangeTypes";

export {
  areRegistryInstrumentsDoublingCompatible,
  isDoublingSetEligible,
  isUnsafePercussionInstrumentConversion,
  isPercussionRegistryInstrument,
  normalizeDoublingRegistryIds,
  resolveCanonicalLabel,
} from "./registryDoublingCapabilities";

export {
  resolveDisplayInstrumentAt,
  resolveRegistryInstrumentBeforeAnchor,
  type DisplayInstrumentResolution,
} from "./resolveDisplayInstrument";

export {
  resolveEffectiveInstrumentAtPosition,
  resolveInstrumentChangeSequence,
  validateInstrumentChangeTimeline,
  resolveChangeDisplayLabel,
  resolveChangeDisplayPolicy,
  resolveEffectiveTranspositionAtPosition,
  isDestinationStaffTopologyCompatible,
  requiredStaffCountForRegistryInstrument,
  transpositionForRegistryInstrument,
  hasConflictingChangeAtAnchor,
  scorePositionFromNoteOnsetInMeasure,
  buildEffectiveNoteTranspositionResolver,
  type EffectiveInstrumentAtPosition,
} from "./resolveEffectiveInstrumentChange";

export { resolveEffectiveRangeAtPosition } from "./effectivePlayerRange";

export {
  toInstrumentChangeView,
  playerDoublingAssignmentFromDefinition,
  type InstrumentChangeView,
  type InstrumentChangeDisplayPolicy,
  type PlayerDoublingAssignment,
} from "./instrumentChangeViews";

export {
  planInstrumentChangeRemapsOnSplit,
  planInstrumentChangeRemapsOnJoin,
  planInstrumentChangeRemapsOnDelete,
  applyInstrumentChangeAnchorRemaps,
  remapScoreTopologyInstrumentChanges,
  type InstrumentChangeAnchorRemap,
  type InstrumentChangeDeletePolicy,
} from "./remapInstrumentChangeAnchors";

export {
  planSetInstrumentDoubling,
  type SetInstrumentDoublingPlanDetails,
  type PlanSetInstrumentDoublingResult,
} from "./planSetInstrumentDoubling";

export {
  planAddInstrumentChange,
  type AddInstrumentChangePlanDetails,
  type PlanAddInstrumentChangeResult,
} from "./planAddInstrumentChange";

export {
  planUpdateInstrumentChange,
  type UpdateInstrumentChangePlanDetails,
  type PlanUpdateInstrumentChangeResult,
} from "./planUpdateInstrumentChange";

export {
  planRemoveInstrumentChange,
  type RemoveInstrumentChangePlanDetails,
  type PlanRemoveInstrumentChangeResult,
} from "./planRemoveInstrumentChange";

export {
  applySetInstrumentDoublingPlan,
  applyAddInstrumentChangePlan,
  applyUpdateInstrumentChangePlan,
  applyRemoveInstrumentChangePlan,
} from "./applyDoublingChangePlans";

export {
  setInstrumentDoublingV1Handler,
  addInstrumentChangeV1Handler,
  updateInstrumentChangeV1Handler,
  removeInstrumentChangeV1Handler,
  registerDoublingChangeHandlers,
  SET_INSTRUMENT_DOUBLING_HANDLER_CAPABILITIES,
  ADD_INSTRUMENT_CHANGE_HANDLER_CAPABILITIES,
  UPDATE_INSTRUMENT_CHANGE_HANDLER_CAPABILITIES,
  REMOVE_INSTRUMENT_CHANGE_HANDLER_CAPABILITIES,
  type SetInstrumentDoublingCommandV1,
  type AddInstrumentChangeCommandV1,
  type UpdateInstrumentChangeCommandV1,
  type RemoveInstrumentChangeCommandV1,
} from "./doublingChangeCommands";

export {
  cloneInstrumentTranspositionPolicy,
  cloneInstrumentTranspositionPolicyRecord,
  cloneStaffClefPolicyRecord,
  cloneStaffTypePolicyRecord,
  isPitchedStaffType,
  isUnpitchedStaffType,
  isUnsafeStaffTypeConversion,
  type TranspositionInterval,
  type InstrumentTranspositionSpellingPolicy,
  type InstrumentTranspositionPolicy,
  type InstrumentTranspositionPolicyRecord,
  type StaffClefPolicySource,
  type StaffClefPolicy,
  type StaffClefPolicyRecord,
  type StaffTypePolicyRecord,
} from "./staffPolicyTypes";

export {
  isValidExplicitTranspositionPolicy,
  transpositionFromExplicitPolicy,
  transpositionFromRegistryKey,
  findInstrumentTranspositionPolicy,
  resolveActiveTranspositionAt,
  deriveWrittenMidiFromConcert,
  materializeInstrumentTransposition,
} from "./resolveTranspositionPolicy";

export {
  findStaffClefPolicy,
  registryDefaultClefForStaff,
  resolveStaffDefaultClef,
  resolveGrandStaffDefaultClefs,
} from "./resolveClefPolicy";

export {
  STAFF_TYPE_TAB_SUPPORTED,
  findStaffTypePolicy,
  inferStaffType,
  resolveStaffType,
  isStaffTypeSupported,
} from "./resolveStaffTypePolicy";

export {
  planSetInstrumentTranspositionPolicy,
  type SetInstrumentTranspositionPolicyPlanDetails,
  type PlanSetInstrumentTranspositionPolicyResult,
} from "./planSetInstrumentTranspositionPolicy";

export {
  planSetStaffClefPolicy,
  type SetStaffClefPolicyPlanDetails,
  type PlanSetStaffClefPolicyResult,
} from "./planSetStaffClefPolicy";

export {
  planSetStaffType,
  type SetStaffTypePlanDetails,
  type PlanSetStaffTypeResult,
} from "./planSetStaffType";

export {
  applySetInstrumentTranspositionPolicyPlan,
  applySetStaffClefPolicyPlan,
  applySetStaffTypePlan,
} from "./applyStaffPolicyPlans";

export {
  setInstrumentTranspositionPolicyV1Handler,
  setStaffClefPolicyV1Handler,
  setStaffTypeV1Handler,
  registerStaffPolicyHandlers,
  SET_INSTRUMENT_TRANSPOSITION_POLICY_HANDLER_CAPABILITIES,
  SET_STAFF_CLEF_POLICY_HANDLER_CAPABILITIES,
  SET_STAFF_TYPE_HANDLER_CAPABILITIES,
  type SetInstrumentTranspositionPolicyCommandV1,
  type SetStaffClefPolicyCommandV1,
  type SetStaffTypeCommandV1,
} from "./staffPolicyCommands";

export {
  asPartDescriptorId,
  partDescriptorIdForInstrument,
  cloneCanonicalPartDescriptor,
  type PartDescriptorId,
  type PartExtractionPolicy,
  type CanonicalPartDescriptor,
} from "./partDescriptorTypes";

export {
  resolveCanonicalPartDescriptors,
  resolvePartStaffTopology,
  resolvePartInstrumentChanges,
  validatePartDescriptor,
  pickFallbackVisiblePart,
  isActivePartRetained,
  resolveVisiblePartDescriptors,
  legacyKeyForDescriptor,
  type PartAvailabilityDocument,
  type PartStaffTopology,
  type PartInstrumentChangeLabel,
  type PartDescriptorValidationResult,
} from "./resolvePartAvailability";

export {
  planSetInstrumentVisibility,
  type SetInstrumentVisibilityPlanDetails,
  type PlanSetInstrumentVisibilityResult,
} from "./planSetInstrumentVisibility";

export { applySetInstrumentVisibilityPlan } from "./applyInstrumentVisibilityPlan";

export {
  setInstrumentVisibilityV1Handler,
  registerInstrumentVisibilityHandlers,
  SET_INSTRUMENT_VISIBILITY_HANDLER_CAPABILITIES,
  type SetInstrumentVisibilityCommandV1,
} from "./instrumentVisibilityCommand";

export {
  registerAddRemoveInstrumentHandlers,
  createAddRemoveInstrumentRegistry,
  createTopologyInstrumentRegistry,
} from "./registerAddRemoveInstrumentCommands";
