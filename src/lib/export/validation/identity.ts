/**
 * Phase 7.8 — Export validation identity helpers.
 */

import { stableExportFingerprint } from "@/lib/export/serialize";

export type ExportArtifactId = string & {
  readonly __brand: "ExportArtifactId";
};

export function asExportArtifactId(value: string): ExportArtifactId {
  return value as ExportArtifactId;
}

export function derivedExportArtifactId(input: {
  format: string;
  snapshotId: string;
  fingerprint: string;
}): ExportArtifactId {
  return asExportArtifactId(
    stableExportFingerprint([
      "export-artifact",
      input.format,
      input.snapshotId,
      input.fingerprint,
    ])
  );
}
