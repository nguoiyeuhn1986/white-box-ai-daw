/**
 * Phase 5.1 — Full Score generation diagnostic codes (stable strings).
 */

export const GENERATION_DIAGNOSTIC_CODES = {
  GENERATION_SOURCE_NOT_FOUND: "GENERATION_SOURCE_NOT_FOUND",
  GENERATION_SOURCE_EMPTY: "GENERATION_SOURCE_EMPTY",
  GENERATION_SOURCE_SCOPE_INVALID: "GENERATION_SOURCE_SCOPE_INVALID",
  GENERATION_DESTINATION_INVALID: "GENERATION_DESTINATION_INVALID",
  GENERATION_DESTINATION_NOT_EMPTY: "GENERATION_DESTINATION_NOT_EMPTY",
  GENERATION_REVISION_CONFLICT: "GENERATION_REVISION_CONFLICT",
  GENERATION_CONSTRAINT_CONFLICT: "GENERATION_CONSTRAINT_CONFLICT",
  GENERATION_INSTRUMENT_NOT_ALLOWED: "GENERATION_INSTRUMENT_NOT_ALLOWED",
  GENERATION_PLAN_LOCAL_ID_DUPLICATE: "GENERATION_PLAN_LOCAL_ID_DUPLICATE",
  GENERATION_SOURCE_FINGERPRINT_MISMATCH:
    "GENERATION_SOURCE_FINGERPRINT_MISMATCH",
  GENERATION_PROVIDER_OUTPUT_INVALID: "GENERATION_PROVIDER_OUTPUT_INVALID",
  GENERATION_PLAN_NOT_APPLICABLE: "GENERATION_PLAN_NOT_APPLICABLE",
  GENERATION_FEATURE_UNSUPPORTED: "GENERATION_FEATURE_UNSUPPORTED",
  GENERATION_ANALYSIS_SOURCE_STALE: "GENERATION_ANALYSIS_SOURCE_STALE",
  GENERATION_ANALYSIS_EMPTY_RANGE: "GENERATION_ANALYSIS_EMPTY_RANGE",
  GENERATION_ANALYSIS_TIMELINE_INVALID: "GENERATION_ANALYSIS_TIMELINE_INVALID",
  GENERATION_ANALYSIS_VOICE_AMBIGUOUS: "GENERATION_ANALYSIS_VOICE_AMBIGUOUS",
  GENERATION_ANALYSIS_MELODY_AMBIGUOUS: "GENERATION_ANALYSIS_MELODY_AMBIGUOUS",
  GENERATION_ANALYSIS_BASS_AMBIGUOUS: "GENERATION_ANALYSIS_BASS_AMBIGUOUS",
  GENERATION_ANALYSIS_HARMONY_INCOMPLETE: "GENERATION_ANALYSIS_HARMONY_INCOMPLETE",
  GENERATION_ANALYSIS_CONSTRAINT_UNSATISFIABLE:
    "GENERATION_ANALYSIS_CONSTRAINT_UNSATISFIABLE",
  GENERATION_ANALYSIS_PROVENANCE_MISSING: "GENERATION_ANALYSIS_PROVENANCE_MISSING",
} as const;

export type GenerationDiagnosticCode =
  (typeof GENERATION_DIAGNOSTIC_CODES)[keyof typeof GENERATION_DIAGNOSTIC_CODES];

export type GenerationDiagnosticSeverity = "error" | "warning" | "info";

export type GenerationDiagnostic = {
  code: GenerationDiagnosticCode;
  severity: GenerationDiagnosticSeverity;
  message: string;
  entityIds: readonly string[];
};

export function generationDiagnostic(
  code: GenerationDiagnosticCode,
  severity: GenerationDiagnosticSeverity,
  message: string,
  entityIds: readonly string[] = []
): GenerationDiagnostic {
  return Object.freeze({
    code,
    severity,
    message,
    entityIds: Object.freeze([...entityIds].map(String).sort()),
  });
}

/** Deterministic diagnostic ordering: code → severity → message → entityIds. */
export function sortGenerationDiagnostics(
  diagnostics: readonly GenerationDiagnostic[]
): readonly GenerationDiagnostic[] {
  const severityRank: Record<GenerationDiagnosticSeverity, number> = {
    error: 0,
    warning: 1,
    info: 2,
  };
  return Object.freeze(
    [...diagnostics].sort((a, b) => {
      const codeCmp = a.code.localeCompare(b.code);
      if (codeCmp !== 0) return codeCmp;
      const sev = severityRank[a.severity] - severityRank[b.severity];
      if (sev !== 0) return sev;
      const msg = a.message.localeCompare(b.message);
      if (msg !== 0) return msg;
      return a.entityIds.join("\0").localeCompare(b.entityIds.join("\0"));
    })
  );
}
