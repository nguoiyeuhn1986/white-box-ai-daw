/**
 * Phase 7.9 — Pure Export Center snapshot builder.
 */

import { displaySourceRevision } from "@/lib/export/jobs";
import type { ExportDiagnostic } from "@/lib/export/diagnostics";
import type { ExportJobRuntimeSnapshot } from "@/lib/export/jobs";
import type { ExportCenterSnapshot } from "./types";

export function buildExportCenterView(input: {
  center: ExportCenterSnapshot;
  job?: ExportJobRuntimeSnapshot;
}): {
  readonly revisionLabel: string;
  readonly canStart: boolean;
  readonly progressLabel: string;
  readonly completedArtifacts: readonly string[];
  readonly userDiagnostics: readonly ExportDiagnostic[];
} {
  const revisionLabel =
    input.center.sourceRevision === null
      ? "Unknown revision"
      : displaySourceRevision({
          requestRevision: input.job?.sourceRevision ?? input.center.sourceRevision,
          currentRevision: input.center.sourceRevision,
        });

  const userDiagnostics = (input.job?.diagnostics ?? input.center.diagnostics).filter(
    (entry) => entry.severity !== "info"
  );

  const canStart =
    input.center.step !== "progress" &&
    !userDiagnostics.some((entry) => entry.severity === "error");

  const progressLabel = input.job?.progress.message ?? "Ready";

  const completedArtifacts =
    input.job?.result?.status === "completed"
      ? input.job.result.artifacts.map((artifact) => artifact.filenameHint)
      : Object.freeze([]);

  return Object.freeze({
    revisionLabel,
    canStart,
    progressLabel,
    completedArtifacts,
    userDiagnostics,
  });
}
