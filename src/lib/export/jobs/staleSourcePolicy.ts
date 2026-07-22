/**
 * Phase 7.9 — Stale export source handling.
 */

import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import type { ExportDocumentInput, ScoreExportRequest } from "@/lib/export/types";

export type StaleSourcePolicy = {
  readonly queuedJobRebuild: "reject" | "rebuildSnapshot";
  readonly activeJobOnRevisionChange: "continueSnapshot" | "cancel";
};

export const DEFAULT_STALE_SOURCE_POLICY: StaleSourcePolicy = Object.freeze({
  queuedJobRebuild: "reject",
  activeJobOnRevisionChange: "continueSnapshot",
});

export function evaluateStaleQueuedJob(input: {
  request: ScoreExportRequest;
  source: ExportDocumentInput;
  policy: StaleSourcePolicy;
}): { readonly allowed: boolean; readonly diagnostics: readonly ExportDiagnostic[] } {
  if (input.source.scoreRevision === input.request.expectedRevision) {
    return { allowed: true, diagnostics: Object.freeze([]) };
  }
  if (input.policy.queuedJobRebuild === "rebuildSnapshot") {
    return { allowed: true, diagnostics: Object.freeze([]) };
  }
  return {
    allowed: false,
    diagnostics: Object.freeze([
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.EXPORT_SOURCE_REVISION_STALE,
        "error",
        "Export request revision does not match current score revision",
        [String(input.request.expectedRevision), String(input.source.scoreRevision)]
      ),
    ]),
  };
}

export function displaySourceRevision(input: {
  requestRevision: number;
  currentRevision: number;
}): string {
  if (input.requestRevision === input.currentRevision) {
    return `Revision ${input.currentRevision}`;
  }
  return `Revision ${input.requestRevision} (current ${input.currentRevision})`;
}
