/**
 * Phase 3F.1 — Canonical structural editing model (contracts only).
 *
 * No measure insert/delete/split/join execution.
 * No React UI wiring.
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
