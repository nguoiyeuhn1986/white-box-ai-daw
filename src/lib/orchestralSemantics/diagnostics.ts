/**
 * Phase 4.1 — Orchestral semantics diagnostic codes (stable strings).
 */

export const ORCHESTRAL_DIAGNOSTIC_CODES = {
  ORCHESTRAL_INSTRUMENT_NOT_FOUND: "ORCHESTRAL_INSTRUMENT_NOT_FOUND",
  ORCHESTRAL_INSTRUMENT_ID_DUPLICATE: "ORCHESTRAL_INSTRUMENT_ID_DUPLICATE",
  ORCHESTRAL_STAFF_OWNERSHIP_INVALID: "ORCHESTRAL_STAFF_OWNERSHIP_INVALID",
  ORCHESTRAL_TRANSPOSITION_INVALID: "ORCHESTRAL_TRANSPOSITION_INVALID",
  ORCHESTRAL_CAPABILITY_CONFLICT: "ORCHESTRAL_CAPABILITY_CONFLICT",
  ORCHESTRAL_PART_MEMBERSHIP_INVALID: "ORCHESTRAL_PART_MEMBERSHIP_INVALID",
  ORCHESTRAL_DIVISI_UNSUPPORTED: "ORCHESTRAL_DIVISI_UNSUPPORTED",
  ORCHESTRAL_CUE_UNSUPPORTED: "ORCHESTRAL_CUE_UNSUPPORTED",
  ORCHESTRAL_CONDENSING_UNSUPPORTED: "ORCHESTRAL_CONDENSING_UNSUPPORTED",
  ORCHESTRAL_PERCUSSION_MAPPING_INVALID:
    "ORCHESTRAL_PERCUSSION_MAPPING_INVALID",
} as const;

export type OrchestralDiagnosticCode =
  (typeof ORCHESTRAL_DIAGNOSTIC_CODES)[keyof typeof ORCHESTRAL_DIAGNOSTIC_CODES];

export type OrchestralDiagnosticSeverity = "error" | "warning" | "info";

export type OrchestralDiagnostic = {
  code: OrchestralDiagnosticCode;
  severity: OrchestralDiagnosticSeverity;
  message: string;
  entityIds: readonly string[];
};

export function orchestralDiagnostic(
  code: OrchestralDiagnosticCode,
  severity: OrchestralDiagnosticSeverity,
  message: string,
  entityIds: readonly string[] = []
): OrchestralDiagnostic {
  return Object.freeze({
    code,
    severity,
    message,
    entityIds: Object.freeze([...entityIds]),
  });
}
