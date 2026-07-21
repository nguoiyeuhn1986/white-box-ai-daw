/**
 * Phase 7.1 — Assert export source revision/fingerprint before serialization.
 */

import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  sortExportDiagnostics,
  type ExportDiagnostic,
} from "./diagnostics";
import type { CanonicalExportSnapshot } from "./types";

export function assertExportSourceUnchanged(input: {
  snapshot: CanonicalExportSnapshot;
  expectedRevision: number;
  expectedFingerprint: string;
}): readonly ExportDiagnostic[] {
  const diagnostics: ExportDiagnostic[] = [];

  if (input.snapshot.sourceRevision !== input.expectedRevision) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.EXPORT_SOURCE_REVISION_STALE,
        "error",
        `Export snapshot revision ${input.snapshot.sourceRevision} does not match expected ${input.expectedRevision}`,
        [
          String(input.snapshot.sourceRevision),
          String(input.expectedRevision),
        ]
      )
    );
  }

  if (input.snapshot.sourceFingerprint !== input.expectedFingerprint) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.EXPORT_SOURCE_FINGERPRINT_MISMATCH,
        "error",
        "Export snapshot fingerprint does not match expected semantic fingerprint",
        [input.snapshot.sourceFingerprint, input.expectedFingerprint]
      )
    );
  }

  return sortExportDiagnostics(diagnostics);
}
