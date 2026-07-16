/**
 * Phase 3F.4 — Meter-aware timeline remapping diagnostics.
 */

export const TIMELINE_DIAGNOSTIC_CODES = {
  TIMELINE_POSITION_INVALID: "TIMELINE_POSITION_INVALID",
  TIMELINE_MEASURE_NOT_FOUND: "TIMELINE_MEASURE_NOT_FOUND",
  TIMELINE_DURATION_OVERFLOW: "TIMELINE_DURATION_OVERFLOW",
  TIMELINE_DESTINATION_OUT_OF_RANGE: "TIMELINE_DESTINATION_OUT_OF_RANGE",
  TIMELINE_ENTITY_DOES_NOT_FIT: "TIMELINE_ENTITY_DOES_NOT_FIT",
  TIMELINE_METER_RESOLUTION_FAILED: "TIMELINE_METER_RESOLUTION_FAILED",
  TIMELINE_ROUNDING_FORBIDDEN: "TIMELINE_ROUNDING_FORBIDDEN",
} as const;

export type TimelineDiagnosticCode =
  (typeof TIMELINE_DIAGNOSTIC_CODES)[keyof typeof TIMELINE_DIAGNOSTIC_CODES];

export type TimelineDiagnosticSeverity = "error" | "warning";

export type TimelineDiagnostic = {
  code: TimelineDiagnosticCode;
  severity: TimelineDiagnosticSeverity;
  message: string;
  entityIds?: readonly string[];
};

export function timelineDiagnostic(
  code: TimelineDiagnosticCode,
  severity: TimelineDiagnosticSeverity,
  message: string,
  entityIds?: readonly string[]
): TimelineDiagnostic {
  return Object.freeze({
    code,
    severity,
    message,
    ...(entityIds ? { entityIds: Object.freeze([...entityIds]) } : {}),
  });
}
