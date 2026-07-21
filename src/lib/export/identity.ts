/**
 * Phase 7.1 — Branded export identity helpers.
 */

import { stableExportFingerprint } from "./serialize";

export type ExportRequestId = string & { readonly __brand: "ExportRequestId" };
export type ExportSnapshotId = string & { readonly __brand: "ExportSnapshotId" };

export function asExportRequestId(id: string): ExportRequestId {
  return id as ExportRequestId;
}

export function asExportSnapshotId(id: string): ExportSnapshotId {
  return id as ExportSnapshotId;
}

export function derivedExportSnapshotId(
  documentId: string,
  sourceRevision: number,
  sourceFingerprint: string,
  requestId: ExportRequestId
): ExportSnapshotId {
  return asExportSnapshotId(
    stableExportFingerprint([
      "export-snapshot",
      documentId,
      String(sourceRevision),
      sourceFingerprint,
      String(requestId),
    ])
  );
}
