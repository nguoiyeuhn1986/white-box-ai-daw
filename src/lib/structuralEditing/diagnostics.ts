/**
 * Phase 3F.1 — Structural editing diagnostic codes.
 * Stable string constants; no stack traces.
 */

export const STRUCTURAL_DIAGNOSTIC_CODES = {
  STRUCTURAL_MEASURE_NOT_FOUND: "STRUCTURAL_MEASURE_NOT_FOUND",
  STRUCTURAL_MEASURE_ID_DUPLICATE: "STRUCTURAL_MEASURE_ID_DUPLICATE",
  STRUCTURAL_MEASURE_ORDER_INVALID: "STRUCTURAL_MEASURE_ORDER_INVALID",
  STRUCTURAL_DURATION_INVALID: "STRUCTURAL_DURATION_INVALID",
  STRUCTURAL_METER_INVALID: "STRUCTURAL_METER_INVALID",
  STRUCTURAL_INSERTION_POINT_INVALID: "STRUCTURAL_INSERTION_POINT_INVALID",
  STRUCTURAL_TIMELINE_REFERENCE_INVALID:
    "STRUCTURAL_TIMELINE_REFERENCE_INVALID",
  STRUCTURAL_REMAP_INCOMPLETE: "STRUCTURAL_REMAP_INCOMPLETE",
  STRUCTURAL_EDIT_UNSUPPORTED: "STRUCTURAL_EDIT_UNSUPPORTED",
  STRUCTURAL_REVISION_CONFLICT: "STRUCTURAL_REVISION_CONFLICT",
} as const;

export type StructuralDiagnosticCode =
  (typeof STRUCTURAL_DIAGNOSTIC_CODES)[keyof typeof STRUCTURAL_DIAGNOSTIC_CODES];

export type StructuralDiagnosticSeverity = "error" | "warning";

export type StructuralEditDiagnostic = {
  code: StructuralDiagnosticCode;
  severity: StructuralDiagnosticSeverity;
  message: string;
  entityIds?: readonly string[];
};

export function structuralDiagnostic(
  code: StructuralDiagnosticCode,
  severity: StructuralDiagnosticSeverity,
  message: string,
  entityIds?: readonly string[]
): StructuralEditDiagnostic {
  return Object.freeze({
    code,
    severity,
    message,
    ...(entityIds ? { entityIds: Object.freeze([...entityIds]) } : {}),
  });
}
