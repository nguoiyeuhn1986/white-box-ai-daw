/**
 * Phase 7.3 — End-to-end Standard MIDI export from canonical snapshots.
 */

import type {
  CanonicalExportSnapshot,
  ExportSerializedArtifact,
  ScoreExportRequest,
} from "@/lib/export/types";
import { sortExportDiagnostics, type ExportDiagnostic } from "@/lib/export/diagnostics";
import { projectStandardMidiExport } from "./projectStandardMidiExport";
import { serializeStandardMidi } from "./serializeStandardMidi";
import { validateStandardMidiProjection } from "./validateStandardMidiProjection";
import type { StandardMidiExportProjection } from "./types";

export type StandardMidiExportResult = {
  readonly artifact: ExportSerializedArtifact | null;
  readonly projection: StandardMidiExportProjection | null;
  readonly diagnostics: readonly ExportDiagnostic[];
};

export async function exportStandardMidiFromSnapshot(
  snapshot: CanonicalExportSnapshot,
  request: ScoreExportRequest
): Promise<StandardMidiExportResult> {
  const projected = projectStandardMidiExport(snapshot, request);
  const diagnostics = [...projected.diagnostics];
  if (!projected.projection) {
    return {
      artifact: null,
      projection: null,
      diagnostics: sortExportDiagnostics(diagnostics),
    };
  }
  diagnostics.push(...validateStandardMidiProjection(projected.projection));
  if (diagnostics.some((d) => d.severity === "error")) {
    return {
      artifact: null,
      projection: projected.projection,
      diagnostics: sortExportDiagnostics(diagnostics),
    };
  }
  const artifact = await serializeStandardMidi(projected.projection, {
    request,
    snapshot,
  });
  return {
    artifact,
    projection: projected.projection,
    diagnostics: sortExportDiagnostics(diagnostics),
  };
}
