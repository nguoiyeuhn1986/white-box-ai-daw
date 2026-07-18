/**
 * Phase 3H.1–3H.4 — Canonical instrument and staff topology command model.
 *
 * Contracts, validation, ADD/REMOVE instruments (3H.2), REORDER (3H.3),
 * auxiliary staff ADD/REMOVE (3H.4). Divisi deferred to 3H.5+.
 * No React UI.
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
  RETURN_TO_UNISON_V1,
  SET_INSTRUMENT_DOUBLING_V1,
  ADD_INSTRUMENT_CHANGE_V1,
  REMOVE_INSTRUMENT_CHANGE_V1,
  SET_STAFF_CLEF_POLICY_V1,
  SET_STAFF_TYPE_V1,
  SET_INSTRUMENT_TRANSPOSITION_POLICY_V1,
  SET_INSTRUMENT_VISIBILITY_V1,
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
  type ReturnToUnisonPayloadV1,
  type SetInstrumentDoublingPayloadV1,
  type AddInstrumentChangePayloadV1,
  type RemoveInstrumentChangePayloadV1,
  type SetStaffClefPolicyPayloadV1,
  type SetStaffTypePayloadV1,
  type SetInstrumentTranspositionPolicyPayloadV1,
  type SetInstrumentVisibilityPayloadV1,
} from "./commands";

export {
  createEmptyTopologyChangeSet,
  normalizeTopologyChangeSet,
  type TopologyChangeSetInput,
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
  registerAddRemoveInstrumentHandlers,
  createAddRemoveInstrumentRegistry,
  createTopologyInstrumentRegistry,
} from "./registerAddRemoveInstrumentCommands";
