/**
 * Phase 7.7 — Assemble deterministic publication bundle archives.
 */

import { serializeCanonical } from "@/lib/export/serialize";
import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  sortExportDiagnostics,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import { buildDeterministicZipArchive } from "./deterministicArchive";
import { computeArtifactChecksum } from "./checksum";
import {
  normalizePackageRelativePath,
  rejectDuplicatePackagePaths,
  validatePackagePath,
} from "./pathSafety";
import type {
  PublicationPackage,
  PublicationPackageFile,
  PublicationPackageManifest,
} from "./types";
import { derivedPublicationPackageId } from "./identity";

export function validatePublicationPackageFiles(input: {
  files: readonly PublicationPackageFile[];
}): readonly ExportDiagnostic[] {
  const diagnostics: ExportDiagnostic[] = [];
  const paths: string[] = [];
  for (const file of input.files) {
    const validated = validatePackagePath({
      relativePath: file.relativePath,
      format: file.format,
    });
    diagnostics.push(...validated.diagnostics);
    if (validated.path) {
      paths.push(validated.path.relativePath);
    }
  }
  diagnostics.push(...rejectDuplicatePackagePaths({ paths }));
  return diagnostics;
}

export function assemblePublicationBundleArchive(input: {
  packageIdSeed: {
    snapshotId: string;
    requestId: string;
    packageFingerprint: string;
  };
  files: readonly PublicationPackageFile[];
  manifest: PublicationPackageManifest;
  diagnostics?: readonly ExportDiagnostic[];
}): {
  readonly package: PublicationPackage | null;
  readonly archiveBytes: Uint8Array | null;
  readonly diagnostics: readonly ExportDiagnostic[];
} {
  const diagnostics = [...(input.diagnostics ?? [])];
  const pathDiagnostics = validatePublicationPackageFiles({
    files: input.files,
  });
  diagnostics.push(...pathDiagnostics);
  if (pathDiagnostics.some((entry) => entry.severity === "error")) {
    return {
      package: null,
      archiveBytes: null,
      diagnostics: sortExportDiagnostics(diagnostics),
    };
  }

  const entries = input.files.map((file) =>
    Object.freeze({
      relativePath: normalizePackageRelativePath(file.relativePath),
      bytes: file.bytes,
    })
  );
  const archive = buildDeterministicZipArchive({ entries });
  diagnostics.push(...archive.diagnostics);
  if (archive.diagnostics.some((entry) => entry.severity === "error")) {
    return {
      package: null,
      archiveBytes: null,
      diagnostics: sortExportDiagnostics(diagnostics),
    };
  }

  const archiveChecksum = computeArtifactChecksum({
    relativePath: "publication.zip",
    bytes: archive.bytes,
  });
  const packageId = derivedPublicationPackageId(input.packageIdSeed);
  const publicationPackage: PublicationPackage = Object.freeze({
    id: packageId,
    files: Object.freeze([...input.files]),
    manifest: input.manifest,
    diagnostics: sortExportDiagnostics(diagnostics),
  });

  return {
    package: publicationPackage,
    archiveBytes: archive.bytes,
    diagnostics: sortExportDiagnostics(diagnostics),
  };
}

export function preflightReportPackageFile(input: {
  report: import("@/lib/export/publicationPreflight").PublicationPreflightReport;
}): PublicationPackageFile {
  const relativePath = "preflight-report.json";
  const bytes = new TextEncoder().encode(serializeCanonical(input.report));
  return Object.freeze({
    relativePath,
    format: "preflightReport",
    bytes,
    checksum: computeArtifactChecksum({ relativePath, bytes }),
  });
}
