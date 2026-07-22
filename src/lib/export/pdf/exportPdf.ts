/**
 * Phase 7.4 — End-to-end PDF export from canonical snapshots.
 */

import type {
  CanonicalExportSnapshot,
  ExportSerializedArtifact,
  ScoreExportRequest,
} from "@/lib/export/types";
import { sortExportDiagnostics, type ExportDiagnostic } from "@/lib/export/diagnostics";
import { projectPdfEngravingExport } from "./projectPdfEngraving";
import { serializePdf } from "./serializePdf";
import { validatePdfProjection } from "./validatePdfProjection";
import type { PdfEngravingProjection } from "./types";

export type PdfExportResult = {
  readonly artifact: ExportSerializedArtifact | null;
  readonly projection: PdfEngravingProjection | null;
  readonly diagnostics: readonly ExportDiagnostic[];
};

export async function exportPdfFromSnapshot(
  snapshot: CanonicalExportSnapshot,
  request: ScoreExportRequest
): Promise<PdfExportResult> {
  const projected = projectPdfEngravingExport(snapshot, request);
  const diagnostics = [...projected.diagnostics];
  if (!projected.projection) {
    return {
      artifact: null,
      projection: null,
      diagnostics: sortExportDiagnostics(diagnostics),
    };
  }
  diagnostics.push(...validatePdfProjection(projected.projection));
  if (diagnostics.some((d) => d.severity === "error")) {
    return {
      artifact: null,
      projection: projected.projection,
      diagnostics: sortExportDiagnostics(diagnostics),
    };
  }
  const artifact = await serializePdf(projected.projection, {
    embedFonts: request.options.pdf?.embedFonts ?? true,
    deterministicDate: request.options.pdf?.deterministicDate ?? "20260101000000",
  });
  return {
    artifact,
    projection: projected.projection,
    diagnostics: sortExportDiagnostics(diagnostics),
  };
}
