/**
 * Phase 7.1 — Export diagnostics (stable codes).
 */

export const EXPORT_DIAGNOSTIC_CODES = {
  EXPORT_REQUEST_INVALID: "EXPORT_REQUEST_INVALID",
  EXPORT_FORMAT_UNSUPPORTED: "EXPORT_FORMAT_UNSUPPORTED",
  EXPORT_SCOPE_INVALID: "EXPORT_SCOPE_INVALID",
  EXPORT_PART_NOT_FOUND: "EXPORT_PART_NOT_FOUND",
  EXPORT_MEASURE_RANGE_INVALID: "EXPORT_MEASURE_RANGE_INVALID",
  EXPORT_SOURCE_REVISION_STALE: "EXPORT_SOURCE_REVISION_STALE",
  EXPORT_SOURCE_FINGERPRINT_MISMATCH: "EXPORT_SOURCE_FINGERPRINT_MISMATCH",
  EXPORT_SNAPSHOT_INVALID: "EXPORT_SNAPSHOT_INVALID",
  EXPORT_SNAPSHOT_NON_SERIALIZABLE: "EXPORT_SNAPSHOT_NON_SERIALIZABLE",
  EXPORT_DESTINATION_INVALID: "EXPORT_DESTINATION_INVALID",
  EXPORT_PROJECTOR_UNAVAILABLE: "EXPORT_PROJECTOR_UNAVAILABLE",
  EXPORT_SERIALIZER_UNAVAILABLE: "EXPORT_SERIALIZER_UNAVAILABLE",
  EXPORT_FILE_WRITE_FAILED: "EXPORT_FILE_WRITE_FAILED",
} as const;

export type ExportDiagnosticCode =
  (typeof EXPORT_DIAGNOSTIC_CODES)[keyof typeof EXPORT_DIAGNOSTIC_CODES];

export type ExportDiagnosticSeverity = "error" | "warning" | "info";

export type ExportDiagnostic = {
  readonly code: ExportDiagnosticCode;
  readonly severity: ExportDiagnosticSeverity;
  readonly message: string;
  readonly entityIds: readonly string[];
};

export function exportDiagnostic(
  code: ExportDiagnosticCode,
  severity: ExportDiagnosticSeverity,
  message: string,
  entityIds: readonly string[] = []
): ExportDiagnostic {
  return Object.freeze({
    code,
    severity,
    message,
    entityIds: Object.freeze([...entityIds]),
  });
}

export function sortExportDiagnostics(
  diagnostics: readonly ExportDiagnostic[]
): readonly ExportDiagnostic[] {
  return Object.freeze(
    [...diagnostics].sort((a, b) => {
      const code = a.code.localeCompare(b.code);
      if (code !== 0) return code;
      return a.message.localeCompare(b.message);
    })
  );
}
