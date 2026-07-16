/**
 * Phase 3F.1–3F.5 — Canonical structural editing model.
 *
 * Phase 3F.1: contracts / validation / planning foundation.
 * Phase 3F.2: atomic INSERT_MEASURE_V1.
 * Phase 3F.3: atomic DELETE_MEASURE_V1.
 * Phase 3F.4: meter-aware rational timeline remapping (pure).
 * Phase 3F.5: SPLIT_MEASURE_V1 / JOIN_MEASURES_V1.
 * No multi-measure ranges. No React UI wiring.
 */

export {
  STRUCTURAL_DIAGNOSTIC_CODES,
  DELETE_MEASURE_DIAGNOSTIC_CODES,
  SPLIT_JOIN_DIAGNOSTIC_CODES,
  TIMELINE_DIAGNOSTIC_CODES,
  structuralDiagnostic,
  timelineDiagnostic,
  type StructuralDiagnosticCode,
  type StructuralDiagnosticSeverity,
  type StructuralEditDiagnostic,
  type SplitJoinDiagnosticCode,
  type TimelineDiagnosticCode,
  type TimelineDiagnosticSeverity,
  type TimelineDiagnostic,
} from "./diagnostics";

export type {
  StructuralEditKind,
  MeasureDurationSpec,
  StructuralMeasureTarget,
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
  createStructuralMeasureRegistry,
  type SplitMeasureCommandV1,
  type JoinMeasuresCommandV1,
} from "./splitJoinCommands";
