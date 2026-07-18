/**
 * Phase 3J.1 — Engraving directive diagnostic codes (stable strings).
 */

export const ENGRAVING_DIAGNOSTIC_CODES = {
  ENGRAVING_PROFILE_NOT_FOUND: "ENGRAVING_PROFILE_NOT_FOUND",
  ENGRAVING_PROFILE_TARGET_INVALID: "ENGRAVING_PROFILE_TARGET_INVALID",
  ENGRAVING_DIRECTIVE_ID_DUPLICATE: "ENGRAVING_DIRECTIVE_ID_DUPLICATE",
  ENGRAVING_DIRECTIVE_SCOPE_INVALID: "ENGRAVING_DIRECTIVE_SCOPE_INVALID",
  ENGRAVING_DIRECTIVE_TARGET_NOT_FOUND: "ENGRAVING_DIRECTIVE_TARGET_NOT_FOUND",
  ENGRAVING_UNIT_INVALID: "ENGRAVING_UNIT_INVALID",
  ENGRAVING_PIXEL_UNIT_FORBIDDEN: "ENGRAVING_PIXEL_UNIT_FORBIDDEN",
  ENGRAVING_DIRECTIVE_CONFLICT: "ENGRAVING_DIRECTIVE_CONFLICT",
  ENGRAVING_DIRECTIVE_UNSUPPORTED: "ENGRAVING_DIRECTIVE_UNSUPPORTED",
  ENGRAVING_REVISION_CONFLICT: "ENGRAVING_REVISION_CONFLICT",
} as const;

export type EngravingDiagnosticCode =
  (typeof ENGRAVING_DIAGNOSTIC_CODES)[keyof typeof ENGRAVING_DIAGNOSTIC_CODES];

export type EngravingDiagnosticSeverity = "error" | "warning" | "info";

export type EngravingDiagnostic = {
  code: EngravingDiagnosticCode;
  severity: EngravingDiagnosticSeverity;
  message: string;
  entityIds?: readonly string[];
};

export function engravingDiagnostic(
  code: EngravingDiagnosticCode,
  severity: EngravingDiagnosticSeverity,
  message: string,
  entityIds?: readonly string[]
): EngravingDiagnostic {
  const d: EngravingDiagnostic = { code, severity, message };
  if (entityIds && entityIds.length > 0) {
    d.entityIds = Object.freeze([...entityIds]);
  }
  return Object.freeze(d);
}
