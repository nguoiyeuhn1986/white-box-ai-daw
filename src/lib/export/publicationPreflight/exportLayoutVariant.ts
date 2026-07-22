/**
 * Phase 7.6 — Immutable export-only layout variants.
 */

import { stableExportFingerprint } from "@/lib/export/serialize";
import type { ExportSnapshotId } from "@/lib/export/identity";
import type { ExportLayoutVariant, PublicationRepairKind } from "./types";

export function createExportLayoutVariant(input: {
  sourceSnapshotId: ExportSnapshotId;
  requestId: string;
  kind: PublicationRepairKind;
  adjustments: ExportLayoutVariant["adjustments"];
}): ExportLayoutVariant {
  return Object.freeze({
    id: stableExportFingerprint([
      "export-layout-variant",
      String(input.sourceSnapshotId),
      input.requestId,
      input.kind,
      JSON.stringify(input.adjustments),
    ]),
    sourceSnapshotId: input.sourceSnapshotId,
    derivedFromRequestId: input.requestId,
    adjustments: Object.freeze({ ...input.adjustments }),
  });
}
