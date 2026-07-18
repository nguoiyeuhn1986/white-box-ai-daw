/**
 * Phase 3I.1 — Score-event diagnostic codes (stable strings; no stack traces).
 */

export const SCORE_EVENT_DIAGNOSTIC_CODES = {
  SCORE_EVENT_ID_DUPLICATE: "SCORE_EVENT_ID_DUPLICATE",
  SCORE_EVENT_TARGET_MEASURE_NOT_FOUND: "SCORE_EVENT_TARGET_MEASURE_NOT_FOUND",
  SCORE_EVENT_POSITION_INVALID: "SCORE_EVENT_POSITION_INVALID",
  SCORE_EVENT_SCOPE_INVALID: "SCORE_EVENT_SCOPE_INVALID",
  SCORE_EVENT_INSTRUMENT_NOT_FOUND: "SCORE_EVENT_INSTRUMENT_NOT_FOUND",
  SCORE_EVENT_STAFF_NOT_FOUND: "SCORE_EVENT_STAFF_NOT_FOUND",
  SCORE_EVENT_CONFLICT: "SCORE_EVENT_CONFLICT",
  SCORE_EVENT_REDUNDANT: "SCORE_EVENT_REDUNDANT",
  SCORE_EVENT_EFFECTIVE_CONTEXT_UNRESOLVED:
    "SCORE_EVENT_EFFECTIVE_CONTEXT_UNRESOLVED",
  SCORE_EVENT_UNSUPPORTED: "SCORE_EVENT_UNSUPPORTED",
  SCORE_EVENT_REVISION_CONFLICT: "SCORE_EVENT_REVISION_CONFLICT",
  SCORE_EVENT_METER_INVALID: "SCORE_EVENT_METER_INVALID",
  SCORE_EVENT_MID_MEASURE_UNSUPPORTED: "SCORE_EVENT_MID_MEASURE_UNSUPPORTED",
  SCORE_EVENT_CONTENT_OVERFLOW: "SCORE_EVENT_CONTENT_OVERFLOW",
  SCORE_EVENT_REFLOW_OVERFLOW: "SCORE_EVENT_REFLOW_OVERFLOW",
  SCORE_EVENT_EVENT_NOT_FOUND: "SCORE_EVENT_EVENT_NOT_FOUND",
  SCORE_EVENT_CANONICAL_DEFAULT_REQUIRED:
    "SCORE_EVENT_CANONICAL_DEFAULT_REQUIRED",
  SCORE_EVENT_KEY_INVALID: "SCORE_EVENT_KEY_INVALID",
} as const;

export type ScoreEventDiagnosticCode =
  (typeof SCORE_EVENT_DIAGNOSTIC_CODES)[keyof typeof SCORE_EVENT_DIAGNOSTIC_CODES];

export type ScoreEventDiagnosticSeverity = "error" | "warning" | "info";

export type ScoreEventDiagnostic = {
  code: ScoreEventDiagnosticCode;
  severity: ScoreEventDiagnosticSeverity;
  message: string;
  entityIds?: readonly string[];
};

export function scoreEventDiagnostic(
  code: ScoreEventDiagnosticCode,
  severity: ScoreEventDiagnosticSeverity,
  message: string,
  entityIds?: readonly string[]
): ScoreEventDiagnostic {
  const d: ScoreEventDiagnostic = { code, severity, message };
  if (entityIds && entityIds.length > 0) {
    d.entityIds = Object.freeze([...entityIds]);
  }
  return Object.freeze(d);
}
