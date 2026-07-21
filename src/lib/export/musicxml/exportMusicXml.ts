/**
 * Phase 7.2 — End-to-end MusicXML export from canonical snapshots.
 */

import type {
  CanonicalExportSnapshot,
  ExportSerializedArtifact,
  ScoreExportRequest,
} from "@/lib/export/types";
import { sortExportDiagnostics, type ExportDiagnostic } from "@/lib/export/diagnostics";
import { projectMusicXmlExport } from "./projectMusicXmlExport";
import { serializeMusicXml } from "./serializeMusicXml";
import { validateMusicXmlProjection } from "./validateMusicXmlProjection";

export type MusicXmlExportResult = {
  readonly artifact: ExportSerializedArtifact | null;
  readonly projection: import("./types").MusicXmlExportProjection | null;
  readonly diagnostics: readonly ExportDiagnostic[];
};

export async function exportMusicXmlFromSnapshot(
  snapshot: CanonicalExportSnapshot,
  request: ScoreExportRequest
): Promise<MusicXmlExportResult> {
  const projected = projectMusicXmlExport(snapshot, request);
  const diagnostics = [...projected.diagnostics];
  if (!projected.projection) {
    return {
      artifact: null,
      projection: null,
      diagnostics: sortExportDiagnostics(diagnostics),
    };
  }
  diagnostics.push(...validateMusicXmlProjection(projected.projection));
  if (diagnostics.some((d) => d.severity === "error")) {
    return {
      artifact: null,
      projection: projected.projection,
      diagnostics: sortExportDiagnostics(diagnostics),
    };
  }
  const artifact = await serializeMusicXml(projected.projection, {
    request,
    snapshot,
  });
  return {
    artifact,
    projection: projected.projection,
    diagnostics: sortExportDiagnostics(diagnostics),
  };
}
