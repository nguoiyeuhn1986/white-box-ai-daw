/**
 * Phase 7.5 — Export extracted part publication batches.
 */

import { exportMusicXmlFromSnapshot } from "@/lib/export/musicxml";
import { exportPdfFromSnapshot } from "@/lib/export/pdf";
import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  sortExportDiagnostics,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import { derivePartScopedSnapshot } from "./derivePartScopedSnapshot";
import { buildPartPublicationPlan } from "./buildPartPublicationPlan";
import { normalizePartPublicationRequest } from "./normalizePartPublicationRequest";
import { preflightPartPublicationBatch } from "./preflightPartPublication";
import { buildPartScoreExportRequest } from "./projectPartPublication";
import { resolvePartPublicationProjection } from "./resolvePartPublicationProjection";
import type {
  PartPublicationBatchResult,
  PartPublicationFormatArtifact,
  PartPublicationInput,
  PartPublicationItemResult,
} from "./types";

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIndex = 0;
  const runners = Array.from(
    { length: Math.min(concurrency, items.length) },
    async () => {
      while (nextIndex < items.length) {
        const current = nextIndex;
        nextIndex += 1;
        results[current] = await worker(items[current]!, current);
      }
    }
  );
  await Promise.all(runners);
  return results;
}

async function exportPartFormats(input: {
  snapshot: import("@/lib/export/types").CanonicalExportSnapshot;
  item: import("./types").PartPublicationPlannedItem;
  format: import("./types").PartPublicationRequest["format"];
  pitchDisplay: "written" | "concert";
}): Promise<{
  artifacts: PartPublicationFormatArtifact[];
  diagnostics: ExportDiagnostic[];
}> {
  const diagnostics: ExportDiagnostic[] = [];
  const artifacts: PartPublicationFormatArtifact[] = [];
  const derived = derivePartScopedSnapshot({
    snapshot: input.snapshot,
    partDefinitionId: input.item.partDefinitionId,
  });
  if (!derived.scoped) {
    diagnostics.push(...derived.diagnostics);
    return { artifacts, diagnostics };
  }

  const formats: Array<"pdf" | "musicxml"> =
    input.format === "both" ? ["pdf", "musicxml"] : [input.format];

  for (const format of formats) {
    const request = buildPartScoreExportRequest({
      snapshot: input.snapshot,
      item: input.item,
      format,
      pitchDisplay: input.pitchDisplay,
    });
    if (!request) continue;

    const exported =
      format === "pdf"
        ? await exportPdfFromSnapshot(derived.scoped, request)
        : await exportMusicXmlFromSnapshot(derived.scoped, request);
    diagnostics.push(...exported.diagnostics);

    if (!exported.artifact) {
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.PUBLICATION_PART_FAILED,
          "error",
          `Part ${format.toUpperCase()} export failed`,
          [String(input.item.partDefinitionId), format]
        )
      );
      continue;
    }

    const filenameHint =
      format === "pdf"
        ? input.item.filenames.pdf ?? exported.artifact.filenameHint
        : input.item.filenames.musicxml ?? exported.artifact.filenameHint;

    artifacts.push(
      Object.freeze({
        format,
        artifact: Object.freeze({
          ...exported.artifact,
          filenameHint,
        }),
        descriptor: Object.freeze({
          role: "primary" as const,
          format,
          filenameHint,
          byteLength: exported.artifact.bytes.byteLength,
        }),
      })
    );
  }

  return { artifacts, diagnostics };
}

export async function exportPartPublication(
  input: PartPublicationInput
): Promise<PartPublicationBatchResult> {
  const request = normalizePartPublicationRequest(input.request);
  const diagnostics: ExportDiagnostic[] = [];

  if (String(input.snapshot.id) !== String(request.exportSnapshotId)) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PUBLICATION_SNAPSHOT_MISMATCH,
        "error",
        "Publication request exportSnapshotId does not match snapshot",
        [String(request.exportSnapshotId), String(input.snapshot.id)]
      )
    );
    return {
      status: "failed",
      requestId: request.id,
      exportSnapshotId: request.exportSnapshotId,
      parts: Object.freeze([]),
      diagnostics: sortExportDiagnostics(diagnostics),
    };
  }

  const plan = buildPartPublicationPlan({
    snapshot: input.snapshot,
    request,
  });
  diagnostics.push(...plan.diagnostics);

  const preflight = preflightPartPublicationBatch({
    snapshot: input.snapshot,
    items: plan.items,
    tracks: input.tracks,
  });
  diagnostics.push(...preflight);

  const strict = request.preflightPolicy.batchFailureMode === "strict";
  const hasBlockingErrors = [...plan.diagnostics, ...preflight].some(
    (entry) => entry.severity === "error"
  );
  if (strict && hasBlockingErrors) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PUBLICATION_BATCH_REJECTED,
        "error",
        "Batch publication rejected under strict preflight policy",
        plan.items.map((item) => String(item.partDefinitionId))
      )
    );
    return {
      status: "failed",
      requestId: request.id,
      exportSnapshotId: request.exportSnapshotId,
      parts: Object.freeze([]),
      diagnostics: sortExportDiagnostics(diagnostics),
    };
  }

  if (input.cancelled?.()) {
    return {
      status: "cancelled",
      requestId: request.id,
      exportSnapshotId: request.exportSnapshotId,
      parts: Object.freeze([]),
      diagnostics: sortExportDiagnostics([
        ...diagnostics,
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.PUBLICATION_PART_CANCELLED,
          "info",
          "Part publication batch cancelled before export",
          []
        ),
      ]),
    };
  }

  let completedParts = 0;
  const partResults = await mapWithConcurrency(
    plan.items,
    request.preflightPolicy.maxConcurrency ?? 4,
    async (item): Promise<PartPublicationItemResult> => {
      if (input.cancelled?.()) {
        return {
          partDefinitionId: item.partDefinitionId,
          status: "cancelled",
          projection: null,
          diagnostics: [
            exportDiagnostic(
              EXPORT_DIAGNOSTIC_CODES.PUBLICATION_PART_CANCELLED,
              "info",
              "Part publication cancelled",
              [String(item.partDefinitionId)]
            ),
          ],
        };
      }

      const partDiagnostics: ExportDiagnostic[] = [];
      const itemPreflight = preflight.filter((entry) =>
        entry.entityIds.includes(String(item.partDefinitionId))
      );
      partDiagnostics.push(...itemPreflight);

      const resolved = resolvePartPublicationProjection({
        snapshot: input.snapshot,
        partDefinitionId: item.partDefinitionId,
        tracks: input.tracks,
      });
      partDiagnostics.push(...resolved.diagnostics);

      if (
        strict &&
        itemPreflight.some((entry) => entry.severity === "error")
      ) {
        return {
          partDefinitionId: item.partDefinitionId,
          status: "failed",
          projection: resolved.projection,
          diagnostics: sortExportDiagnostics(partDiagnostics),
        };
      }

      const pitchDisplay = resolved.projection?.pitchDisplay ?? "written";
      const exported = await exportPartFormats({
        snapshot: input.snapshot,
        item,
        format: request.format,
        pitchDisplay,
      });
      partDiagnostics.push(...exported.diagnostics);

      const failed = partDiagnostics.some((entry) => entry.severity === "error");
      if (failed || exported.artifacts.length === 0) {
        return {
          partDefinitionId: item.partDefinitionId,
          status: "failed",
          projection: resolved.projection,
          diagnostics: sortExportDiagnostics(partDiagnostics),
        };
      }

      const result = {
        partDefinitionId: item.partDefinitionId,
        status: "completed" as const,
        projection: resolved.projection!,
        artifacts: Object.freeze(exported.artifacts),
        diagnostics: sortExportDiagnostics(partDiagnostics),
      };
      completedParts += 1;
      input.onPartProgress?.(completedParts, plan.items.length);
      return result;
    }
  );

  diagnostics.push(...partResults.flatMap((result) => result.diagnostics));

  const completed = partResults.filter((result) => result.status === "completed");
  const failed = partResults.filter((result) => result.status === "failed");
  const cancelled = partResults.filter((result) => result.status === "cancelled");

  if (cancelled.length > 0 && completed.length === 0) {
    return {
      status: "cancelled",
      requestId: request.id,
      exportSnapshotId: request.exportSnapshotId,
      parts: Object.freeze(partResults),
      diagnostics: sortExportDiagnostics(diagnostics),
    };
  }

  if (failed.length > 0 && completed.length === 0) {
    return {
      status: "failed",
      requestId: request.id,
      exportSnapshotId: request.exportSnapshotId,
      parts: Object.freeze(partResults),
      diagnostics: sortExportDiagnostics(diagnostics),
    };
  }

  if (failed.length > 0 && completed.length > 0) {
    return {
      status:
        request.preflightPolicy.batchFailureMode === "partial"
          ? "partial"
          : "failed",
      requestId: request.id,
      exportSnapshotId: request.exportSnapshotId,
      parts: Object.freeze(partResults),
      diagnostics: sortExportDiagnostics(diagnostics),
    };
  }

  return {
    status: "completed",
    requestId: request.id,
    exportSnapshotId: request.exportSnapshotId,
    parts: Object.freeze(partResults),
    diagnostics: sortExportDiagnostics(diagnostics),
  };
}
