/**
 * Phase 3F.1–3F.8 — Canonical structural editing model.
 *
 * Phase 3F.1: contracts / validation / planning foundation.
 * Phase 3F.2: atomic INSERT_MEASURE_V1.
 * Phase 3F.3: atomic DELETE_MEASURE_V1.
 * Phase 3F.4: meter-aware rational timeline remapping (pure).
 * Phase 3F.5: SPLIT_MEASURE_V1 / JOIN_MEASURES_V1.
 * Phase 3F.6: INSERT_MEASURE_RANGE_V1 / DELETE_MEASURE_RANGE_V1.
 * Phase 3F.7: relation / span / structural-event metadata remapping.
 * Phase 3F.8: history, cache, persistence, and surface synchronization.
 * Phase 3F.9: Full Score surface activation (allowlist / UI); domain unchanged.
 */

export {
  STRUCTURAL_DIAGNOSTIC_CODES,
  DELETE_MEASURE_DIAGNOSTIC_CODES,
  SPLIT_JOIN_DIAGNOSTIC_CODES,
  MEASURE_RANGE_DIAGNOSTIC_CODES,
  METADATA_REMAP_DIAGNOSTIC_CODES,
  STRUCTURAL_HARDENING_DIAGNOSTIC_CODES,
  TIMELINE_DIAGNOSTIC_CODES,
  structuralDiagnostic,
  timelineDiagnostic,
  type StructuralDiagnosticCode,
  type StructuralDiagnosticSeverity,
  type StructuralEditDiagnostic,
  type SplitJoinDiagnosticCode,
  type MeasureRangeDiagnosticCode,
  type MetadataRemapDiagnosticCode,
  type StructuralHardeningDiagnosticCode,
  type TimelineDiagnosticCode,
  type TimelineDiagnosticSeverity,
  type TimelineDiagnostic,
} from "./diagnostics";

export type {
  StructuralEditKind,
  MeasureDurationSpec,
  StructuralMeasureTarget,
  StructuralMeasureRange,
  StructuralInsertionPoint,
  StructuralTimelineRemapAction,
  StructuralTimelineRemapEntry,
  StructuralEditPlan,
  MeasureTopologyEntry,
  MeasureTopologySnapshot,
  StructuralEditChangeSet,
} from "./types";

export {
  createStructuralMeasureIdFactory,
  type StructuralMeasureIdFactory,
} from "./measureIdentity";

export {
  resolveMeasureDuration,
  type ResolveMeasureDurationResult,
} from "./measureDurationPolicy";

export {
  validateMeasureTopology,
  snapshotMeasureTopology,
  findTopologyMeasure,
  validateStructuralMeasureTarget,
  validateStructuralInsertionPoint,
  type ValidateMeasureTopologyResult,
  type ValidateStructuralTargetResult,
} from "./measureTopology";

export {
  resolveStructuralMeasureRange,
  type ResolvedStructuralMeasureRange,
  type ResolveStructuralMeasureRangeResult,
} from "./measureRange";

export {
  normalizeStructuralEditPlan,
  createEmptyStructuralEditPlan,
  validateStructuralTimelineRemap,
  type NormalizeStructuralEditPlanResult,
  type ValidateStructuralTimelineRemapResult,
} from "./structuralPlan";

export {
  normalizeStructuralEditChangeSet,
  toEditChangeSet,
  structuralChangeSetFromPlan,
  type StructuralEditChangeSetInput,
} from "./structuralChangeSet";

export {
  planInsertMeasure,
  validateInsertMeasurePlan,
  insertMeasureDurationBeats,
  insertMeasureWholeNoteDuration,
  type InsertMeasureMeterPolicy,
  type InsertMeasureCommandPayloadV1,
  type PlannedMeterEvent,
  type InsertMeasurePlanDetails,
  type StructuralEditPlanResult,
} from "./planInsertMeasure";

export {
  applyInsertMeasurePlan,
  countCanonicalRestNotes,
} from "./applyInsertMeasure";

export {
  INSERT_MEASURE_V1,
  INSERT_MEASURE_COMMAND_VERSION,
  INSERT_MEASURE_HANDLER_CAPABILITIES,
  insertMeasureV1Handler,
  registerInsertMeasureHandlers,
  createInsertMeasureRegistry,
  type InsertMeasureCommandV1,
} from "./insertMeasureCommand";

export {
  analyzeMeasureDeletion,
  type MeasureDeletionAnalysis,
  type MeasureContentClass,
  type ClassifiedEntity,
  type AnalyzeMeasureDeletionInput,
} from "./analyzeMeasureDeletion";

export {
  planDeleteMeasure,
  validateDeleteMeasurePlan,
  deleteMeasureLegacyId,
  type DeleteMeasureContentPolicy,
  type DeleteMeasureSpanPolicy,
  type DeleteMeasureCommandPayloadV1,
  type PlannedScoreEventRestore,
  type PlannedSpanRemap,
  type DeleteMeasurePlanDetails,
  type DeleteMeasurePlanResult,
} from "./planDeleteMeasure";

export {
  applyDeleteMeasurePlan,
  type ApplyDeleteMeasureResult,
} from "./applyDeleteMeasure";

export {
  DELETE_MEASURE_V1,
  DELETE_MEASURE_COMMAND_VERSION,
  DELETE_MEASURE_HANDLER_CAPABILITIES,
  deleteMeasureV1Handler,
  registerDeleteMeasureHandlers,
  createDeleteMeasureRegistry,
  type DeleteMeasureCommandV1,
} from "./deleteMeasureCommand";

export {
  DUPLICATE_MEASURE_V1,
  DUPLICATE_MEASURE_COMMAND_VERSION,
  DUPLICATE_MEASURE_HANDLER_CAPABILITIES,
  duplicateMeasureV1Handler,
  registerDuplicateMeasureHandlers,
  type DuplicateMeasureCommandPayloadV1,
  type DuplicateMeasureCommandV1,
} from "./duplicateMeasureCommand";

export type {
  GlobalRationalPosition,
  AbsoluteRational,
  TimelineOverflowPolicy,
  TimelineMeasureDurationEntry,
  TimelineDurationTopology,
  TimelineShiftResult,
  TimelineAbsoluteResult,
  TimelineFitResult,
  TimelineDistanceResult,
} from "./timelineTypes";

export {
  buildTimelineDurationTopology,
  compareGlobalPositions,
  convertGlobalPositionToAbsoluteRational,
  convertAbsoluteRationalToGlobalPosition,
  measureDistance,
  addDurationAcrossMeasures,
  subtractDurationAcrossMeasures,
  resolveDestinationFromRelativeOffset,
  shiftAnchorAcrossTopology,
  validateEntityFitsMeasure,
  isCanonicalExactRational,
} from "./timelineRemap";

export {
  planSplitMeasure,
  validateSplitMeasurePlan,
  type SplitMeasureMeterPolicy,
  type SplitMeasureCommandPayloadV1,
  type SplitAnchorRemap,
  type SplitMeasurePlanDetails,
  type SplitMeasurePlanResult,
} from "./planSplitMeasure";

export { applySplitMeasurePlan } from "./applySplitMeasure";

export {
  planJoinMeasures,
  validateJoinMeasuresPlan,
  type JoinMeasuresMeterPolicy,
  type JoinMeasuresCommandPayloadV1,
  type JoinMeasuresPlanDetails,
  type JoinMeasuresPlanResult,
} from "./planJoinMeasures";

export {
  applyJoinMeasuresPlan,
  type ApplyJoinMeasuresResult,
} from "./applyJoinMeasures";

export {
  SPLIT_MEASURE_V1,
  JOIN_MEASURES_V1,
  SPLIT_JOIN_COMMAND_VERSION,
  SPLIT_JOIN_HANDLER_CAPABILITIES,
  splitMeasureV1Handler,
  joinMeasuresV1Handler,
  registerSplitJoinHandlers,
  createSplitJoinRegistry,
  type SplitMeasureCommandV1,
  type JoinMeasuresCommandV1,
} from "./splitJoinCommands";

export {
  MAX_INSERT_MEASURE_RANGE_COUNT,
  planInsertMeasureRange,
  validateInsertMeasureRangePlan,
  type InsertMeasureRangeMeterTemplate,
  type InsertMeasureRangeCommandPayloadV1,
  type InsertedMeasurePlan,
  type InsertMeasureRangePlanDetails,
  type InsertMeasureRangePlanResult,
} from "./planInsertMeasureRange";

export { applyInsertMeasureRangePlan } from "./applyInsertMeasureRange";

export {
  analyzeMeasureRangeDeletion,
  isMeasureRangeDeletionAnalysis,
  type MeasureRangeDeletionAnalysis,
} from "./analyzeMeasureRangeDeletion";

export {
  planDeleteMeasureRange,
  validateDeleteMeasureRangePlan,
  type DeleteMeasureRangeCommandPayloadV1,
  type DeleteMeasureRangePlanDetails,
  type DeleteMeasureRangePlanResult,
} from "./planDeleteMeasureRange";

export {
  applyDeleteMeasureRangePlan,
  type ApplyDeleteMeasureRangeResult,
} from "./applyDeleteMeasureRange";

export {
  resolveCaretAfterMeasureRangeDeletion,
  resolveSelectionAfterMeasureRangeDeletion,
  resolveUiFocusAfterMeasureRangeDeletion,
  type StructuralEphemeralSelection,
  type StructuralEphemeralUiFocus,
} from "./structuralUiFocus";

export {
  INSERT_MEASURE_RANGE_V1,
  DELETE_MEASURE_RANGE_V1,
  MEASURE_RANGE_COMMAND_VERSION,
  MEASURE_RANGE_HANDLER_CAPABILITIES,
  insertMeasureRangeV1Handler,
  deleteMeasureRangeV1Handler,
  registerMeasureRangeHandlers,
  createMeasureRangeRegistry,
  createStructuralMeasureRegistry,
  type InsertMeasureRangeCommandV1,
  type DeleteMeasureRangeCommandV1,
} from "./measureRangeCommands";

export {
  classifyStructuralDependencies,
  type StructuralDependencyClass,
  type ClassifiedStructuralDependency,
  type StructuralDependencyInventory,
  type NoteIdDependencyKind,
  type PointAnchorDependencyKind,
  type SpanDependencyKind,
  type StructuralEventDependencyKind,
} from "./classifyStructuralDependencies";

export {
  planSplitAnchorRemaps,
  planJoinAnchorRemaps,
  applyOneAnchorRemap,
} from "./planMeasureAnchorRemaps";

export { detectJoinMarkDuplicates } from "./joinMarkDuplicatePolicy";

export {
  assertInsertMetadataIdentityPreserved,
  freezeMetadataIdentitySnapshot,
  type MetadataIdentitySnapshot,
} from "./assertInsertMetadataIdentity";

export {
  validateNoDanglingStructuralMetadata,
  assertNoPersistedRenderFragments,
} from "./validateStructuralMetadataIntegrity";

export {
  assertExactStructuralTopologyRestore,
  collectCreatedMeasureIds,
  assertRedoRestoredExactMeasureIds,
} from "./assertStructuralHistoryExactRestore";

export {
  resolveEarliestAffectedMeasureOrder,
  planStructuralSystemCacheReuse,
  diagnoseUnsafeSystemReuse,
  rebuildContinuousSystemPlanDescriptor,
  rebuildPagePlanDescriptor,
  type StructuralSystemCacheEntry,
  type StructuralCacheReusePlan,
} from "./structuralCacheReusePolicy";

export {
  remapStructuralViewportAnchor,
  didAvoidSpuriousMeasureOneJump,
  type StructuralViewportAnchorRemapResult,
} from "./structuralViewportAnchorRemap";

export {
  remapStructuralCaretAfterEdit,
  type StructuralCaretRemapKind,
} from "./structuralCaretRemap";

export {
  validateStructuralClipboardDestination,
  assertClipboardFragmentImmutable,
  type StructuralClipboardDestinationCheck,
} from "./structuralClipboardStaleDestination";

export {
  captureStructuralPersistenceSlice,
  roundTripStructuralPersistenceSlice,
  assertStructuralPersistenceRoundTrip,
  type StructuralPersistenceSlice,
} from "./structuralPersistenceRoundTrip";
