/**
 * Phase 3G.8 — Full Score atomic multi-staff / multi-instrument mark operations.
 */

export type {
  MultiScopeStaffAnchor,
  MultiScopeRangeAnchor,
  MultiScopeNoteTarget,
  MultiScopeSelectedMark,
  NormalizedMultiScopeMarkSelection,
  MultiScopeNotationGroupedScope,
  MultiScopeNotationOperation,
  MultiScopeNotationPlanState,
  MultiScopeNotationPlanContext,
  MultiScopeNotationPlanResult,
  PlanMultiScopeNotationMutationInput,
} from "./types";

export {
  MULTI_SCOPE_MARK_DIAGNOSTIC_CODES,
  FULL_SCORE_MULTI_SCOPE_MARK_DIAGNOSTIC_COMMAND_ID,
  multiScopeMarkDiagnostic,
  withMultiScopeMarkTransactionRollback,
  type MultiScopeMarkDiagnosticCode,
} from "./diagnostics";

export {
  planMultiScopeNotationMutation,
  groupNoteTargetsByInstrument,
  groupStaffAnchorsByScope,
  groupRangeAnchorsByScope,
  listSupportedMultiScopeMarkCommandTypes,
} from "./planMultiScopeNotationMutation";

export {
  executeMultiScopeNotationMutation,
  type ExecuteMultiScopeNotationMutationInput,
  type ExecuteMultiScopeNotationMutationResult,
} from "./executeMultiScopeNotationMutation";

export {
  uniqueOrMixedMarkValue,
  buildMixedMarkInspectorFields,
  isMixedInspectorValue,
  type MixedMarkInspectorField,
} from "./mixedInspectorValues";
