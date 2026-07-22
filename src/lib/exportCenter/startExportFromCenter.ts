/**
 * Phase 7.9 — Start export jobs from Export Center state.
 */

import {
  asExportRequestId,
  normalizeScoreExportRequest,
  type ScoreExportRequest,
} from "@/lib/export";
import {
  asPublicationPackageRequestId,
  type PublicationBundleRequest,
} from "@/lib/export/publicationPackage";
import {
  getDefaultExportJobExecutor,
  type ExportJobId,
} from "@/lib/export/jobs";
import { buildExportDocumentInput, type ExportDocumentSource } from "./buildExportDocumentInput";
import {
  attachActiveExportJob,
  getExportCenterSnapshot,
  setExportCenterDiagnostics,
} from "./exportCenterStore";
import { resolveExportScopeForSurface } from "./exportScopePolicy";
import { runPublicationPreflight } from "@/lib/export/publicationPreflight";
import { buildCanonicalExportSnapshot } from "@/lib/export/buildCanonicalExportSnapshot";
import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
} from "@/lib/export/diagnostics";

export async function startExportFromCenter(input: {
  source: ExportDocumentSource;
  request?: Partial<ScoreExportRequest>;
  publicationBundle?: Partial<PublicationBundleRequest>;
}): Promise<ExportJobId | null> {
  const center = getExportCenterSnapshot();
  const scopeResult = resolveExportScopeForSurface({
    surfaceMode: center.surfaceMode,
    activePartDefinitionId: center.activePartDefinitionId,
    requestedScope: center.scope,
  });
  if (!scopeResult.allowed) {
    setExportCenterDiagnostics([
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.EXPORT_SCOPE_INVALID,
        "error",
        scopeResult.reason,
        []
      ),
    ]);
    return null;
  }

  const documentInput = buildExportDocumentInput(input.source);
  const request = normalizeScoreExportRequest({
    id: asExportRequestId(`export-center:${Date.now()}`),
    documentId: String(input.source.document.id),
    expectedRevision: input.source.scoreRevision,
    format: center.format,
    scope: scopeResult.scope,
    options: {
      pitchDisplay: "written",
      ...input.request?.options,
    },
    destination: {
      kind: "browserDownload",
      filenameHint: center.destinationFilenameHint,
    },
    ...input.request,
  });

  const built = buildCanonicalExportSnapshot({ source: documentInput, request });
  if (!built.snapshot) {
    setExportCenterDiagnostics(built.diagnostics);
    return null;
  }

  const preflight = runPublicationPreflight({
    snapshot: built.snapshot,
    request,
  });
  if (preflight.status === "blocked") {
    setExportCenterDiagnostics(preflight.diagnostics);
    return null;
  }
  if (
    preflight.diagnostics.some((entry) => entry.severity === "warning") &&
    !center.warningsAcknowledged
  ) {
    setExportCenterDiagnostics(preflight.diagnostics);
    return null;
  }

  const publicationBundle: PublicationBundleRequest | undefined =
    center.format === "publicationPackage"
      ? Object.freeze({
          id: asPublicationPackageRequestId(`export-center-pkg:${Date.now()}`),
          exportSnapshotId: built.snapshot.id,
          includeFullScorePdf: true,
          includeMusicXml: true,
          includeMidi: true,
          includePreflightReport: true,
          partDefinitionIds: [],
          metadataOverrides: center.metadataOverrides,
          ...input.publicationBundle,
        })
      : undefined;

  const jobId = await getDefaultExportJobExecutor().submit({
    request,
    source: documentInput,
    tracks: input.source.tracks,
    publicationBundle,
    warningPolicy: {
      requireConfirmation: true,
      acknowledged: center.warningsAcknowledged,
    },
  });
  attachActiveExportJob(jobId);
  return jobId;
}
