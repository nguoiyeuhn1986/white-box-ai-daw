/**
 * Phase 7.7 — Export publication bundles with metadata and manifest.
 */

import { exportMusicXmlFromSnapshot } from "@/lib/export/musicxml";
import { exportPdfFromSnapshot } from "@/lib/export/pdf";
import { exportStandardMidiFromSnapshot } from "@/lib/export/midi";
import { normalizeScoreExportRequest } from "@/lib/export/normalizeScoreExportRequest";
import { asExportRequestId } from "@/lib/export/identity";
import { serializeMusicXmlString } from "@/lib/export/musicxml";
import { serializePdfBytes } from "@/lib/export/pdf";
import { serializeStandardMidiBytes } from "@/lib/export/midi";
import {
  asPartPublicationRequestId,
  buildPartFilename,
  buildPartPublicationPlan,
  buildPartScoreExportRequest,
  normalizePartPublicationRequest,
} from "@/lib/export/partPublication";
import { derivePartScopedSnapshot } from "@/lib/export/partPublication/derivePartScopedSnapshot";
import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  sortExportDiagnostics,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import { stableExportFingerprint } from "@/lib/export/serialize";
import {
  applyMidiPublicationCredits,
  applyMusicXmlPublicationCredits,
  applyPdfPublicationCredits,
} from "./applyPublicationCredits";
import {
  assemblePublicationBundleArchive,
  preflightReportPackageFile,
} from "./assemblePublicationBundle";
import {
  buildPublicationPackageManifest,
  manifestPackageFile,
} from "./buildManifest";
import { computeArtifactChecksum } from "./checksum";
import { normalizePublicationMetadata } from "./normalizePublicationMetadata";
import { sanitizePublicationSurfaceText } from "./projectCredits";
import type {
  PublicationPackageFile,
  PublicationPackageInput,
  PublicationPackageResult,
} from "./types";

const BUNDLE_MIME_TYPE = "application/zip";

function packageFileFromArtifact(input: {
  relativePath: string;
  format: PublicationPackageFile["format"];
  bytes: Uint8Array;
}): PublicationPackageFile {
  return Object.freeze({
    relativePath: input.relativePath,
    format: input.format,
    bytes: input.bytes,
    checksum: computeArtifactChecksum({
      relativePath: input.relativePath,
      bytes: input.bytes,
    }),
  });
}

function fullScorePdfRequest(
  snapshot: import("@/lib/export/types").CanonicalExportSnapshot
) {
  const layoutProfile =
    snapshot.engravingDirectives.layoutProfiles.find(
      (profile) => profile.kind === "fullScore" && profile.enabled
    ) ?? snapshot.engravingDirectives.layoutProfiles[0];
  return normalizeScoreExportRequest({
    id: asExportRequestId(`pub-bundle:full-score:${String(snapshot.id)}`),
    documentId: snapshot.documentId,
    expectedRevision: snapshot.sourceRevision,
    format: "pdf",
    scope: { type: "fullScore" },
    options: {
      pitchDisplay: "concert",
      pdf: {
        layoutProfileId: layoutProfile ? String(layoutProfile.id) : undefined,
        pageTemplateId: layoutProfile?.pageTemplateId
          ? String(layoutProfile.pageTemplateId)
          : undefined,
        embedFonts: true,
        deterministicDate: "20260101000000",
      },
    },
    destination: { kind: "memory" },
  });
}

function fullScoreMusicXmlRequest(
  snapshot: import("@/lib/export/types").CanonicalExportSnapshot
) {
  return normalizeScoreExportRequest({
    id: asExportRequestId(`pub-bundle:musicxml:${String(snapshot.id)}`),
    documentId: snapshot.documentId,
    expectedRevision: snapshot.sourceRevision,
    format: "musicxml",
    scope: { type: "fullScore" },
    options: { pitchDisplay: "written" },
    destination: { kind: "memory" },
  });
}

function fullScoreMidiRequest(
  snapshot: import("@/lib/export/types").CanonicalExportSnapshot
) {
  return normalizeScoreExportRequest({
    id: asExportRequestId(`pub-bundle:midi:${String(snapshot.id)}`),
    documentId: snapshot.documentId,
    expectedRevision: snapshot.sourceRevision,
    format: "midi",
    scope: { type: "fullScore" },
    options: {
      midi: {
        interpretationMode: "notationAccurate",
        trackPolicy: "partDefinition",
      },
    },
    destination: { kind: "memory" },
  });
}

function fullScorePdfPath(metadataTitle: string): string {
  const stem = sanitizePublicationSurfaceText(metadataTitle || "Score")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .trim()
    .slice(0, 80);
  return `scores/${stem || "full-score"}.pdf`;
}

function scoreMusicXmlPath(metadataTitle: string): string {
  const stem = sanitizePublicationSurfaceText(metadataTitle || "Score")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .trim()
    .slice(0, 80);
  return `musicxml/${stem || "score"}.musicxml`;
}

function scoreMidiPath(metadataTitle: string): string {
  const stem = sanitizePublicationSurfaceText(metadataTitle || "Score")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .trim()
    .slice(0, 80);
  return `midi/${stem || "score"}.mid`;
}

export async function exportPublicationPackage(
  input: PublicationPackageInput
): Promise<PublicationPackageResult> {
  const diagnostics: ExportDiagnostic[] = [];
  const { snapshot, request } = input;

  if (String(snapshot.id) !== String(request.exportSnapshotId)) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PUBLICATION_SNAPSHOT_MISMATCH,
        "error",
        "Publication package request exportSnapshotId does not match snapshot",
        [String(request.exportSnapshotId), String(snapshot.id)]
      )
    );
    return {
      package: null,
      archive: null,
      diagnostics: sortExportDiagnostics(diagnostics),
    };
  }

  const metadataResult = normalizePublicationMetadata({
    snapshot,
    overrides: request.metadataOverrides,
    policy: request.metadataPolicy,
  });
  diagnostics.push(...metadataResult.diagnostics);
  if (metadataResult.diagnostics.some((entry) => entry.severity === "error")) {
    return {
      package: null,
      archive: null,
      diagnostics: sortExportDiagnostics(diagnostics),
    };
  }

  const metadata = metadataResult.metadata;
  const files: PublicationPackageFile[] = [];

  if (input.request.includeFullScorePdf) {
    const pdfExported = await exportPdfFromSnapshot(
      snapshot,
      fullScorePdfRequest(snapshot)
    );
    diagnostics.push(...pdfExported.diagnostics);
    if (pdfExported.projection && pdfExported.artifact) {
      const credited = applyPdfPublicationCredits({
        projection: pdfExported.projection,
        metadata,
      });
      const bytes = serializePdfBytes(credited, {
        embedFonts: true,
        deterministicDate: "20260101000000",
      });
      files.push(
        packageFileFromArtifact({
          relativePath: fullScorePdfPath(metadata.title),
          format: "pdf",
          bytes,
        })
      );
    } else {
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.PDF_SERIALIZATION_FAILED,
          "error",
          "Full score PDF export failed",
          []
        )
      );
    }
  }

  if (request.partDefinitionIds.length > 0) {
    const partPlan = buildPartPublicationPlan({
      snapshot,
      request: normalizePartPublicationRequest({
        id: asPartPublicationRequestId(`pub-bundle-parts:${String(request.id)}`),
        exportSnapshotId: request.exportSnapshotId,
        partDefinitionIds: request.partDefinitionIds,
        format: "pdf",
        filenamePolicy: {
          includeWorkTitle: true,
          duplicateResolution: "suffix",
        },
        preflightPolicy: { batchFailureMode: "partial" },
      }),
    });
    diagnostics.push(...partPlan.diagnostics);

    for (const item of partPlan.items) {
      const partRequest = buildPartScoreExportRequest({
        snapshot,
        item,
        format: "pdf",
        pitchDisplay: "written",
      });
      if (!partRequest) continue;
      const derived = derivePartScopedSnapshot({
        snapshot,
        partDefinitionId: item.partDefinitionId,
      });
      if (!derived.scoped) {
        diagnostics.push(...derived.diagnostics);
        continue;
      }
      const exported = await exportPdfFromSnapshot(derived.scoped, partRequest);
      diagnostics.push(...exported.diagnostics);
      if (!exported.projection || !exported.artifact) continue;
      const credited = applyPdfPublicationCredits({
        projection: exported.projection,
        metadata: {
          ...metadata,
          title: `${metadata.title} — ${item.partName}`,
        },
      });
      const bytes = serializePdfBytes(credited, {
        embedFonts: true,
        deterministicDate: "20260101000000",
      });
      const relativePath = `parts/${item.filenames.pdf ?? buildPartFilename({
        workTitle: metadata.title,
        partName: item.partName,
        format: "pdf",
        policy: { includeWorkTitle: true },
      })}`;
      files.push(
        packageFileFromArtifact({
          relativePath,
          format: "pdf",
          bytes,
        })
      );
    }
  }

  if (request.includeMusicXml) {
    const xmlExported = await exportMusicXmlFromSnapshot(
      snapshot,
      fullScoreMusicXmlRequest(snapshot)
    );
    diagnostics.push(...xmlExported.diagnostics);
    if (xmlExported.projection) {
      const credited = applyMusicXmlPublicationCredits({
        projection: xmlExported.projection,
        metadata,
        policy: request.metadataPolicy,
        encodingDate: request.packageOptions?.reproducibleTimestamp,
      });
      const xml = serializeMusicXmlString(credited);
      files.push(
        packageFileFromArtifact({
          relativePath: scoreMusicXmlPath(metadata.title),
          format: "musicxml",
          bytes: new TextEncoder().encode(xml),
        })
      );
    }
  }

  if (request.includeMidi) {
    const midiExported = await exportStandardMidiFromSnapshot(
      snapshot,
      fullScoreMidiRequest(snapshot)
    );
    diagnostics.push(...midiExported.diagnostics);
    if (midiExported.projection) {
      const credited = applyMidiPublicationCredits({
        projection: midiExported.projection,
        metadata,
      });
      const bytes = serializeStandardMidiBytes(credited);
      files.push(
        packageFileFromArtifact({
          relativePath: scoreMidiPath(metadata.title),
          format: "midi",
          bytes,
        })
      );
    }
  }

  if (request.includePreflightReport && input.preflightReport) {
    files.push(preflightReportPackageFile({ report: input.preflightReport }));
  }

  const packageFingerprint = stableExportFingerprint(
    files.flatMap((file) => [file.relativePath, file.checksum.digest])
  );
  const manifestBuilt = buildPublicationPackageManifest({
    snapshot,
    metadata,
    files,
    createdAt: request.packageOptions?.reproducibleTimestamp,
  });
  diagnostics.push(...manifestBuilt.diagnostics);
  if (!manifestBuilt.manifest) {
    return {
      package: null,
      archive: null,
      diagnostics: sortExportDiagnostics(diagnostics),
    };
  }

  const manifestFile = manifestPackageFile({ manifest: manifestBuilt.manifest });
  const bundleFiles = [...files, manifestFile].sort((a, b) =>
    a.relativePath.localeCompare(b.relativePath)
  );

  const assembled = assemblePublicationBundleArchive({
    packageIdSeed: {
      snapshotId: String(snapshot.id),
      requestId: String(request.id),
      packageFingerprint,
    },
    files: bundleFiles,
    manifest: manifestBuilt.manifest,
    diagnostics,
  });

  if (!assembled.package || !assembled.archiveBytes) {
    return {
      package: null,
      archive: null,
      diagnostics: assembled.diagnostics,
    };
  }

  const archive = Object.freeze({
    format: "publicationPackage" as const,
    mimeType: BUNDLE_MIME_TYPE,
    bytes: assembled.archiveBytes,
    filenameHint: `${sanitizePublicationSurfaceText(metadata.title) || "publication"}.zip`,
  });

  return {
    package: assembled.package,
    archive,
    diagnostics: assembled.diagnostics,
  };
}
