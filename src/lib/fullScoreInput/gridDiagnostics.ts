/**
 * Phase 3C.5 — Full Score input grid / caret diagnostic codes.
 */

export const FULL_SCORE_INPUT_GRID_DIAGNOSTIC_CODES = {
  INPUT_GRID_POSITION_OFF_GRID: "INPUT_GRID_POSITION_OFF_GRID",
  INPUT_GRID_SNAP_FAILED: "INPUT_GRID_SNAP_FAILED",
  INPUT_GRID_MEASURE_CAPACITY_INVALID: "INPUT_GRID_MEASURE_CAPACITY_INVALID",
  INPUT_CARET_ADVANCE_OUT_OF_RANGE: "INPUT_CARET_ADVANCE_OUT_OF_RANGE",
  INPUT_CARET_NEXT_MEASURE_MISSING: "INPUT_CARET_NEXT_MEASURE_MISSING",
  INPUT_CARET_SCORE_END_REACHED: "INPUT_CARET_SCORE_END_REACHED",
} as const;

export type FullScoreInputGridDiagnosticCode =
  (typeof FULL_SCORE_INPUT_GRID_DIAGNOSTIC_CODES)[keyof typeof FULL_SCORE_INPUT_GRID_DIAGNOSTIC_CODES];

export type FullScoreInputGridDiagnostic = {
  code: FullScoreInputGridDiagnosticCode;
  severity: "error" | "warning" | "info";
  message: string;
  entityId?: string;
};
