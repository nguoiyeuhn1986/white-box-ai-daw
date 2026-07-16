/**
 * Phase 3F.1–3F.2 — Canonical structural editing model.
 *
 * Phase 3F.1: contracts / validation / planning foundation.
 * Phase 3F.2: atomic INSERT_MEASURE_V1 planner + command handler.
 * No measure deletion. No React UI wiring.
 */

export {
  STRUCTURAL_DIAGNOSTIC_CODES,
  structuralDiagnostic,
  type StructuralDiagnosticCode,
  type StructuralDiagnosticSeverity,
  type StructuralEditDiagnostic,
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
