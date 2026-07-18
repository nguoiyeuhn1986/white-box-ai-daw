/**
 * Phase 3J.1 — Canonical engraving directive / layout-profile model.
 *
 * Contracts, validation, and pure helpers only.
 * No system/page break behavior. No React UI. No Phase 3J.2.
 */

export type {
  LayoutProfileKind,
  LayoutProfileTarget,
  LayoutProfile,
  EngravingDirectiveScope,
  EngravingDirectiveFamily,
  EngravingDirectiveBase,
  EngravingDirective,
  StaffSpace,
  MillimeterUnit,
  EngravingUnit,
  EngravingDirectiveChangeSet,
  LayoutSurfaceKind,
  ResolveLayoutProfileInput,
} from "./types";

export {
  ENGRAVING_DIAGNOSTIC_CODES,
  engravingDiagnostic,
  type EngravingDiagnosticCode,
  type EngravingDiagnosticSeverity,
  type EngravingDiagnostic,
} from "./diagnostics";

export {
  ENGRAVING_COMMAND_VERSION,
  ENGRAVING_COMMAND_TYPES,
  ADD_SYSTEM_BREAK_V1,
  REMOVE_SYSTEM_BREAK_V1,
  ADD_PAGE_BREAK_V1,
  REMOVE_PAGE_BREAK_V1,
  SET_KEEP_MEASURES_TOGETHER_V1,
  SET_STAFF_VISIBILITY_OVERRIDE_V1,
  SET_HIDE_EMPTY_STAVES_POLICY_V1,
  SET_VERTICAL_SPACING_OVERRIDE_V1,
  REMOVE_VERTICAL_SPACING_OVERRIDE_V1,
  SET_MEASURE_WIDTH_OVERRIDE_V1,
  REMOVE_MEASURE_WIDTH_OVERRIDE_V1,
  SET_HORIZONTAL_SPACING_POLICY_V1,
  SET_STAFF_GROUP_OVERRIDE_V1,
  REMOVE_STAFF_GROUP_OVERRIDE_V1,
  SET_BARLINE_OVERRIDE_V1,
  REMOVE_BARLINE_OVERRIDE_V1,
  SET_MULTIMEASURE_REST_POLICY_V1,
  SET_PART_LAYOUT_DIRECTIVE_V1,
  SET_PAGE_TEMPLATE_V1,
  SET_PAGE_MARGINS_V1,
  SET_HEADER_FOOTER_TEMPLATE_V1,
  type EngravingCommandType,
  type EngravingCommandPayloadV1,
  type EngravingCommandContractV1,
  type AddSystemBreakPayloadV1,
  type RemoveSystemBreakPayloadV1,
  type AddPageBreakPayloadV1,
  type RemovePageBreakPayloadV1,
  type SetKeepMeasuresTogetherPayloadV1,
  type SetStaffVisibilityOverridePayloadV1,
  type SetHideEmptyStavesPolicyPayloadV1,
  type SetVerticalSpacingOverridePayloadV1,
  type RemoveVerticalSpacingOverridePayloadV1,
  type SetMeasureWidthOverridePayloadV1,
  type RemoveMeasureWidthOverridePayloadV1,
  type SetHorizontalSpacingPolicyPayloadV1,
  type SetStaffGroupOverridePayloadV1,
  type RemoveStaffGroupOverridePayloadV1,
  type SetBarlineOverridePayloadV1,
  type RemoveBarlineOverridePayloadV1,
  type SetMultimeasureRestPolicyPayloadV1,
  type SetPartLayoutDirectivePayloadV1,
  type SetPageTemplatePayloadV1,
  type SetPageMarginsPayloadV1,
  type SetHeaderFooterTemplatePayloadV1,
  type CreateLayoutProfilePayloadV1,
} from "./commands";

export {
  createEmptyEngravingChangeSet,
  normalizeEngravingChangeSet,
  type EngravingDirectiveChangeSetInput,
} from "./changeSet";

export {
  createEngravingIdFactory,
  type EngravingIdFactory,
} from "./identity";

export {
  validateLayoutProfile,
  validateEngravingDirectiveScope,
  validateEngravingUnit,
  validateDirectiveTargetExists,
  assertNoCopiedMusicalContentInProfile,
  type ValidationResult,
  type DirectiveTargetCatalog,
} from "./validate";

export {
  resolveLayoutProfileForSurface,
  type ResolveLayoutProfileResult,
} from "./resolve";

export {
  sortEngravingDirectivesDeterministically,
  normalizeEngravingDirectiveCollection,
  type NormalizeDirectiveCollectionResult,
} from "./normalize";
