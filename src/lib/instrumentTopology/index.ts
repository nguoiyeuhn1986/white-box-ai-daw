/**
 * Phase 3H.1 — Canonical instrument and staff topology command model.
 *
 * Contracts, validation, and pure planning only.
 * No add/remove/reorder execution. No React UI. No Phase 3H.2.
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
  type AddInstrumentPayloadV1,
  type RemoveInstrumentPayloadV1,
  type ReorderInstrumentPayloadV1,
  type ReorderFamilyPayloadV1,
  type AddAuxiliaryStaffPayloadV1,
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
