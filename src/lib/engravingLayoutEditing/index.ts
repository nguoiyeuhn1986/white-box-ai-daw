/**
 * Phase 3J.1–3J.8 — Canonical engraving directive / layout-profile model.
 *
 * 3J.1: contracts, validation, pure helpers.
 * 3J.2: system/page breaks and keep-together directives.
 * 3J.3: staff visibility + hide-empty policies.
 * 3J.4: vertical / family / system spacing overrides.
 * 3J.5: measure-width / horizontal spacing overrides.
 * 3J.6: staff-group / barline overrides (no ownership mutation).
 * 3J.7: multimeasure rests + part-specific layout directives.
 * 3J.8: page templates, margins, headers/footers.
 * No React UI. No Phase 3J.9. No PDF export.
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
  MeasureBoundaryAnchor,
  KeepMeasuresTogetherStrength,
  SystemBreakDirectivePayload,
  PageBreakDirectivePayload,
  KeepMeasuresTogetherDirectivePayload,
  StaffVisibilityMode,
  StaffVisibilityRange,
  StaffVisibilityOverridePayload,
  HideEmptyStavesPolicy,
  HideEmptyStavesPolicyPayload,
  InstrumentVisibilityLayoutOverridePayload,
  VerticalSpacingTarget,
  SpacingOverrideMode,
  SpacingCollisionPolicy,
  VerticalSpacingOverridePayload,
  SystemSpacingPolicy,
  SystemSpacingPolicyPayload,
  FamilySpacingOverridePayload,
  MeasureWidthPolicy,
  MeasureWidthOverridePayload,
  HorizontalSpacingPolicy,
  HorizontalSpacingPolicyPayload,
  MeasureRangeSpacingOverridePayload,
  StaffGroupConnectorKind,
  StaffGroupBarlinePolicy,
  StaffGroupOverridePayload,
  BarlineConnectionMode,
  BarlineOverridePayload,
  MultimeasureRestSplitAt,
  MultimeasureRestPolicy,
  MultimeasureRestPolicyPayload,
  MultimeasureRestRangeOverrideKind,
  MultimeasureRestRangeOverridePayload,
  PartLayoutDirectivePayload,
  StandardPageSizeName,
  PageSize,
  PageOrientation,
  PageMargins,
  HeaderFooterArea,
  HeaderFooterAlignment,
  HeaderFooterStyleToken,
  HeaderFooterSlot,
  FirstPageLayoutPolicy,
  PageTemplate,
  PageTemplateAssignmentPayload,
  HeaderFooterTemplatePayload,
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
  REMOVE_KEEP_MEASURES_TOGETHER_V1,
  SET_STAFF_VISIBILITY_OVERRIDE_V1,
  REMOVE_STAFF_VISIBILITY_OVERRIDE_V1,
  SET_HIDE_EMPTY_STAVES_POLICY_V1,
  SET_INSTRUMENT_VISIBILITY_LAYOUT_OVERRIDE_V1,
  REMOVE_INSTRUMENT_VISIBILITY_LAYOUT_OVERRIDE_V1,
  SET_VERTICAL_SPACING_OVERRIDE_V1,
  REMOVE_VERTICAL_SPACING_OVERRIDE_V1,
  SET_SYSTEM_SPACING_POLICY_V1,
  SET_FAMILY_SPACING_OVERRIDE_V1,
  SET_MEASURE_WIDTH_OVERRIDE_V1,
  REMOVE_MEASURE_WIDTH_OVERRIDE_V1,
  SET_HORIZONTAL_SPACING_POLICY_V1,
  SET_MEASURE_RANGE_SPACING_OVERRIDE_V1,
  SET_STAFF_GROUP_OVERRIDE_V1,
  UPDATE_STAFF_GROUP_OVERRIDE_V1,
  REMOVE_STAFF_GROUP_OVERRIDE_V1,
  SET_BARLINE_OVERRIDE_V1,
  REMOVE_BARLINE_OVERRIDE_V1,
  SET_MULTIMEASURE_REST_POLICY_V1,
  SET_MULTIMEASURE_REST_RANGE_OVERRIDE_V1,
  REMOVE_MULTIMEASURE_REST_RANGE_OVERRIDE_V1,
  SET_PART_LAYOUT_DIRECTIVE_V1,
  REMOVE_PART_LAYOUT_DIRECTIVE_V1,
  SET_PAGE_TEMPLATE_V1,
  SET_PAGE_SIZE_V1,
  SET_PAGE_ORIENTATION_V1,
  SET_PAGE_MARGINS_V1,
  SET_HEADER_FOOTER_TEMPLATE_V1,
  REMOVE_HEADER_FOOTER_TEMPLATE_V1,
  ASSIGN_PAGE_TEMPLATE_TO_PROFILE_V1,
  type EngravingCommandType,
  type EngravingCommandPayloadV1,
  type EngravingCommandContractV1,
  type AddSystemBreakPayloadV1,
  type RemoveSystemBreakPayloadV1,
  type AddPageBreakPayloadV1,
  type RemovePageBreakPayloadV1,
  type SetKeepMeasuresTogetherPayloadV1,
  type RemoveKeepMeasuresTogetherPayloadV1,
  type SetStaffVisibilityOverridePayloadV1,
  type RemoveStaffVisibilityOverridePayloadV1,
  type SetHideEmptyStavesPolicyPayloadV1,
  type SetInstrumentVisibilityLayoutOverridePayloadV1,
  type RemoveInstrumentVisibilityLayoutOverridePayloadV1,
  type SetVerticalSpacingOverridePayloadV1,
  type RemoveVerticalSpacingOverridePayloadV1,
  type SetSystemSpacingPolicyPayloadV1,
  type SetFamilySpacingOverridePayloadV1,
  type SetMeasureWidthOverridePayloadV1,
  type RemoveMeasureWidthOverridePayloadV1,
  type SetHorizontalSpacingPolicyPayloadV1,
  type SetMeasureRangeSpacingOverridePayloadV1,
  type SetStaffGroupOverridePayloadV1,
  type UpdateStaffGroupOverridePayloadV1,
  type RemoveStaffGroupOverridePayloadV1,
  type SetBarlineOverridePayloadV1,
  type RemoveBarlineOverridePayloadV1,
  type SetMultimeasureRestPolicyPayloadV1,
  type SetMultimeasureRestRangeOverridePayloadV1,
  type RemoveMultimeasureRestRangeOverridePayloadV1,
  type SetPartLayoutDirectivePayloadV1,
  type RemovePartLayoutDirectivePayloadV1,
  type SetPageTemplatePayloadV1,
  type SetPageSizePayloadV1,
  type SetPageOrientationPayloadV1,
  type SetPageMarginsPayloadV1,
  type SetHeaderFooterTemplatePayloadV1,
  type RemoveHeaderFooterTemplatePayloadV1,
  type AssignPageTemplateToProfilePayloadV1,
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

export {
  resolveBreakFlagsForProfile,
  materializeMeasureBreakFlags,
  collectKeepTogetherGroups,
  resolveBreakBeforeMeasureId,
  BREAK_PRECEDENCE,
  isSystemBreakDirective,
  isPageBreakDirective,
  isKeepTogetherDirective,
  type ResolvedMeasureBreakFlags,
  type KeepTogetherGroup,
} from "./resolveBreakFlags";

export {
  measuresPerSystemWithKeepTogether,
  rangesOverlapInclusive,
} from "./keepTogetherPacking";

export {
  remapEngravingDirectivesAfterStructuralEdit,
  type MeasureIdMap,
} from "./structuralDirectiveRemap";

export {
  planAddSystemBreak,
  planRemoveSystemBreak,
  planAddPageBreak,
  planRemovePageBreak,
  planSetKeepMeasuresTogether,
  planRemoveKeepMeasuresTogether,
  type BreakPlanDetails,
  type PlanBreakResult,
} from "./planBreakDirectives";

export { applyEngravingDirectiveMutation } from "./applyBreakPlans";

export { engravingChangeSetToEditChangeSet } from "./engravingChangeSetBridge";

export {
  createBreakDirectiveRegistry,
  registerBreakDirectiveHandlers,
} from "./breakCommands";

export {
  resolveStaffSemanticEmptiness,
  type StaffEmptinessStateSlices,
  type StaffSemanticEmptinessResult,
} from "./staffEmptiness";

export {
  resolveStaffVisibility,
  resolveHideEmptyPolicyForProfile,
  effectiveHideEmptyMode,
  visibleStaffIdsForGroup,
  resolveConnectorMembership,
  resolveStaffLabelMembership,
  isStaffVisibilityDirective,
  isInstrumentVisibilityLayoutDirective,
  isHideEmptyStavesPolicyDirective,
  type StaffVisibilityCandidate,
  type ScoreGroupMembership,
  type ResolveStaffVisibilityResult,
} from "./resolveStaffVisibility";

export {
  planSetStaffVisibilityOverride,
  planRemoveStaffVisibilityOverride,
  planSetHideEmptyStavesPolicy,
  planSetInstrumentVisibilityLayoutOverride,
  planRemoveInstrumentVisibilityLayoutOverride,
  type VisibilityPlanDetails,
  type PlanVisibilityResult,
} from "./planVisibilityDirectives";

export {
  createVisibilityDirectiveRegistry,
  registerVisibilityDirectiveHandlers,
} from "./visibilityCommands";

export {
  CANONICAL_VERTICAL_SPACING_DEFAULTS,
  STAFF_SPACE_TO_MM,
  resolveVerticalSpacingGap,
  resolveVisibleStaffGaps,
  resolveSystemSpacingPolicyForProfile,
  computeSafeMinimumStaffSpace,
  applyCollisionPolicy,
  recalculatePageCountFromVerticalSpacing,
  recalculateContinuousExtentFromVerticalSpacing,
  estimateSystemHeightStaffSpace,
  engravingUnitToStaffSpace,
  engravingUnitToMillimeters,
  isVerticalSpacingDirective,
  isFamilySpacingDirective,
  isSystemSpacingPolicyDirective,
  targetKey,
  type SpacingStaffCandidate,
  type ResolvedSpacingGap,
  type SpacingCollisionContext,
} from "./resolveVerticalSpacing";

export {
  planSetVerticalSpacingOverride,
  planRemoveVerticalSpacingOverride,
  planSetSystemSpacingPolicy,
  planSetFamilySpacingOverride,
  type SpacingPlanDetails,
  type PlanSpacingResult,
} from "./planSpacingDirectives";

export {
  createSpacingDirectiveRegistry,
  registerSpacingDirectiveHandlers,
} from "./spacingCommands";

export {
  CANONICAL_MEASURE_WIDTH_DEFAULTS,
  deriveMeasureWidthContentHints,
  computeAutomaticMeasureWidthStaffSpace,
  resolveHorizontalSpacingPolicyForProfile,
  resolveMeasureWidth,
  packMeasuresIntoSystemsFromWidths,
  pageCountFromPackedSystems,
  crossSystemRelationFragmentRebuildRequired,
  validateMeasureWidthPolicyUnit,
  validateHorizontalSpacingPolicy,
  isMeasureWidthDirective,
  isMeasureRangeSpacingDirective,
  isHorizontalSpacingPolicyDirective,
  type MeasureWidthContentHints,
  type MeasureWidthStateSlices,
  type ResolvedMeasureWidth,
  type PackedSystemMembership,
} from "./resolveMeasureWidth";

export {
  planSetMeasureWidthOverride,
  planRemoveMeasureWidthOverride,
  planSetHorizontalSpacingPolicy,
  planSetMeasureRangeSpacingOverride,
  type HorizontalPlanDetails,
  type PlanHorizontalResult,
} from "./planHorizontalSpacingDirectives";

export {
  createHorizontalSpacingDirectiveRegistry,
  registerHorizontalSpacingDirectiveHandlers,
} from "./horizontalSpacingCommands";

export {
  resolveStaffGroupOverrides,
  resolveBarlineOverrides,
  mergeStaffGroupsForEngraving,
  areStaffIdsContiguousInOrder,
  hasDuplicateStaffIds,
  staffGroupsOverlapIncompatibly,
  staffOwnershipFingerprint,
  staffOrderFingerprint,
  isStaffGroupOverrideDirective,
  isBarlineOverrideDirective,
  type OrderedStaffRef,
  type ResolvedStaffGroupConnector,
  type ResolvedBarlineConnection,
} from "./resolveStaffGroupOverrides";

export {
  planSetStaffGroupOverride,
  planUpdateStaffGroupOverride,
  planRemoveStaffGroupOverride,
  planSetBarlineOverride,
  planRemoveBarlineOverride,
  type StaffGroupPlanDetails,
  type PlanStaffGroupResult,
} from "./planStaffGroupDirectives";

export {
  createStaffGroupDirectiveRegistry,
  registerStaffGroupDirectiveHandlers,
} from "./staffGroupCommands";

export {
  DEFAULT_MULTIMEASURE_REST_POLICY,
  DEFAULT_MULTIMEASURE_REST_SPLIT_AT,
  resolveMultimeasureRestPolicyForProfile,
  resolveMultimeasureRestsForProfile,
  resolvePartInstrumentIdForProfile,
  analyzeMeasureForMultimeasureRest,
  isForceCombineRangeSafe,
  isMultimeasureRestPolicyDirective,
  isMultimeasureRestRangeOverrideDirective,
  isPartLayoutDirective,
  type MultimeasureRestStateSlices,
  type DerivedMultimeasureRestGroup,
  type ResolveMultimeasureRestsResult,
  type MeasureMmRestAnalysis,
} from "./resolveMultimeasureRests";

export {
  planSetMultimeasureRestPolicy,
  planSetMultimeasureRestRangeOverride,
  planRemoveMultimeasureRestRangeOverride,
  planSetPartLayoutDirective,
  planRemovePartLayoutDirective,
  type MultimeasureRestPlanDetails,
  type PlanMultimeasureRestResult,
} from "./planMultimeasureRestDirectives";

export {
  createMultimeasureRestDirectiveRegistry,
  registerMultimeasureRestDirectiveHandlers,
} from "./multimeasureRestCommands";

export {
  STANDARD_PAGE_SIZES_MM,
  APPROVED_HEADER_FOOTER_TOKENS,
  HEADER_FOOTER_TEXT_MAX_LENGTH,
  DEFAULT_PAGE_MARGINS_MM,
  isStandardPageSizeName,
  resolvePageDimensionsMm,
  validatePageMargins,
  resolveContentAreaMm,
  extractTemplateTokens,
  isApprovedToken,
  validateHeaderFooterTextSafety,
  validateHeaderFooterSlots,
  resolveHeaderFooterText,
  resolvePageTemplateById,
  resolvePageTemplateForProfile,
  resolveContinuousWidthPolicyMm,
  recalculatePageCountFromPageTemplate,
  assertNoEvaluatedPageNumbersPersisted,
  selectHeaderFooterSlot,
  defaultPageTemplate,
  type ApprovedHeaderFooterToken,
  type PageDimensionMm,
  type ContentAreaMm,
  type HeaderFooterTokenContext,
} from "./resolvePageTemplate";

export {
  planSetPageTemplate,
  planSetPageSize,
  planSetPageOrientation,
  planSetPageMargins,
  planSetHeaderFooterTemplate,
  planRemoveHeaderFooterTemplate,
  planAssignPageTemplateToProfile,
  type PageTemplatePlanDetails,
  type PlanPageTemplateResult,
} from "./planPageTemplateDirectives";

export {
  createPageTemplateDirectiveRegistry,
  registerPageTemplateDirectiveHandlers,
} from "./pageTemplateCommands";
