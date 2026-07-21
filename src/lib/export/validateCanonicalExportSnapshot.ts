/**
 * Phase 7.1 — Validate canonical export snapshots.
 */

import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  sortExportDiagnostics,
  type ExportDiagnostic,
} from "./diagnostics";
import { serializeCanonicalExportSnapshot } from "./serialize";
import type { CanonicalExportSnapshot } from "./types";

const FORBIDDEN_SNAPSHOT_KEYS = [
  "transport",
  "activeVoices",
  "scheduler",
  "plugin",
  "AudioContext",
  "AudioBuffer",
  "VexFlow",
  "SVGElement",
  "renderedGeometry",
  "viewport",
  "selection",
] as const;

export function validateCanonicalExportSnapshot(
  snapshot: CanonicalExportSnapshot
): readonly ExportDiagnostic[] {
  const diagnostics: ExportDiagnostic[] = [];

  if (!snapshot.id || !snapshot.documentId || !snapshot.createdFromRequestId) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.EXPORT_SNAPSHOT_INVALID,
        "error",
        "Snapshot missing required identity fields",
        []
      )
    );
  }

  if (!Number.isInteger(snapshot.sourceRevision) || snapshot.sourceRevision < 0) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.EXPORT_SNAPSHOT_INVALID,
        "error",
        "Snapshot sourceRevision must be a non-negative integer",
        [String(snapshot.sourceRevision)]
      )
    );
  }

  if (!snapshot.sourceFingerprint) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.EXPORT_SNAPSHOT_INVALID,
        "error",
        "Snapshot missing sourceFingerprint",
        []
      )
    );
  }

  if (!snapshot.metadata.title) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.EXPORT_SNAPSHOT_INVALID,
        "warning",
        "Snapshot metadata title is empty",
        []
      )
    );
  }

  if (!snapshot.timeline.measures.length) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.EXPORT_SNAPSHOT_INVALID,
        "error",
        "Snapshot timeline contains no measures",
        []
      )
    );
  }

  try {
    const json = serializeCanonicalExportSnapshot(snapshot);
    JSON.parse(json);
  } catch {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.EXPORT_SNAPSHOT_NON_SERIALIZABLE,
        "error",
        "Snapshot is not JSON-serializable",
        []
      )
    );
  }

  const serialized = serializeCanonicalExportSnapshot(snapshot);
  for (const key of FORBIDDEN_SNAPSHOT_KEYS) {
    if (serialized.includes(`"${key}"`)) {
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.EXPORT_SNAPSHOT_INVALID,
          "error",
          `Snapshot contains forbidden runtime key: ${key}`,
          [key]
        )
      );
    }
  }

  return sortExportDiagnostics(diagnostics);
}
