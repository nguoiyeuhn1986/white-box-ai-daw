/**
 * Phase 7.7 — Export compressed MusicXML (.mxl) packages.
 */

import { exportMusicXmlFromSnapshot } from "@/lib/export/musicxml";
import { normalizeScoreExportRequest } from "@/lib/export/normalizeScoreExportRequest";
import { asExportRequestId } from "@/lib/export/identity";
import {
  sortExportDiagnostics,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import type {
  CanonicalExportSnapshot,
  ExportSerializedArtifact,
  ScoreExportRequest,
} from "@/lib/export/types";
import { applyMusicXmlPublicationCredits } from "./applyPublicationCredits";
import { buildCompressedMusicXmlPackageFile } from "./buildMxlContainer";
import { normalizePublicationMetadata } from "./normalizePublicationMetadata";
import type {
  CompressedMusicXmlResult,
  PublicationMetadataOverrides,
  PublicationMetadataPolicy,
} from "./types";

export function buildCompressedMusicXmlRequest(input: {
  snapshot: CanonicalExportSnapshot;
  requestId?: string;
}): ScoreExportRequest {
  return normalizeScoreExportRequest({
    id: asExportRequestId(
      input.requestId ?? `compressed-musicxml:${String(input.snapshot.id)}`
    ),
    documentId: input.snapshot.documentId,
    expectedRevision: input.snapshot.sourceRevision,
    format: "compressedMusicxml",
    scope: { type: "fullScore" },
    options: { pitchDisplay: "written" },
    destination: { kind: "memory" },
  });
}

export async function exportCompressedMusicXml(input: {
  snapshot: CanonicalExportSnapshot;
  request?: ScoreExportRequest;
  metadataOverrides?: PublicationMetadataOverrides;
  metadataPolicy?: PublicationMetadataPolicy;
  encodingDate?: string;
}): Promise<CompressedMusicXmlResult> {
  const diagnostics: ExportDiagnostic[] = [];
  const request =
    input.request ?? buildCompressedMusicXmlRequest({ snapshot: input.snapshot });
  const metadataResult = normalizePublicationMetadata({
    snapshot: input.snapshot,
    overrides: input.metadataOverrides,
    policy: input.metadataPolicy,
  });
  diagnostics.push(...metadataResult.diagnostics);
  if (metadataResult.diagnostics.some((entry) => entry.severity === "error")) {
    return { artifact: null, diagnostics: sortExportDiagnostics(diagnostics) };
  }

  const exported = await exportMusicXmlFromSnapshot(input.snapshot, {
    ...request,
    format: "musicxml",
  });
  diagnostics.push(...exported.diagnostics);
  if (!exported.projection) {
    return { artifact: null, diagnostics: sortExportDiagnostics(diagnostics) };
  }

  const projection = applyMusicXmlPublicationCredits({
    projection: exported.projection,
    metadata: metadataResult.metadata,
    policy: input.metadataPolicy,
    encodingDate: input.encodingDate,
  });
  const built = buildCompressedMusicXmlPackageFile({ projection });
  diagnostics.push(...built.diagnostics);
  if (!built.file) {
    return { artifact: null, diagnostics: sortExportDiagnostics(diagnostics) };
  }

  const artifact: ExportSerializedArtifact = Object.freeze({
    format: "compressedMusicxml",
    mimeType: "application/vnd.recordare.musicxml",
    bytes: built.file.bytes,
    filenameHint: built.file.relativePath,
  });
  return {
    artifact,
    diagnostics: sortExportDiagnostics(diagnostics),
  };
}
