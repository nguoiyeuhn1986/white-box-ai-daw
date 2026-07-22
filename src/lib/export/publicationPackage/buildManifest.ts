/**
 * Phase 7.7 — Build publication package manifest and checksum index.
 */

import { serializeCanonical } from "@/lib/export/serialize";
import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import type { CanonicalExportSnapshot } from "@/lib/export/types";
import type {
  PublicationChecksumEntry,
  PublicationManifestArtifact,
  PublicationMetadata,
  PublicationPackageFile,
  PublicationPackageManifest,
} from "./types";
import { PUBLICATION_PACKAGE_VERSION } from "./types";

function sortChecksums(
  entries: readonly PublicationChecksumEntry[]
): readonly PublicationChecksumEntry[] {
  return Object.freeze(
    [...entries].sort((a, b) => a.path.localeCompare(b.path))
  );
}

function sortArtifacts(
  artifacts: readonly PublicationManifestArtifact[]
): readonly PublicationManifestArtifact[] {
  return Object.freeze(
    [...artifacts].sort((a, b) => a.relativePath.localeCompare(b.relativePath))
  );
}

export function buildPublicationPackageManifest(input: {
  snapshot: CanonicalExportSnapshot;
  metadata: PublicationMetadata;
  files: readonly PublicationPackageFile[];
  createdAt?: string;
}): {
  readonly manifest: PublicationPackageManifest | null;
  readonly diagnostics: readonly ExportDiagnostic[];
} {
  const diagnostics: ExportDiagnostic[] = [];
  if (!input.metadata.title.trim()) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PUBLICATION_MANIFEST_INVALID,
        "error",
        "Manifest requires work metadata title",
        []
      )
    );
    return { manifest: null, diagnostics };
  }

  const generatedArtifacts = sortArtifacts(
    input.files.map((file) =>
      Object.freeze({
        relativePath: file.relativePath,
        format: file.format,
        byteLength: file.bytes.byteLength,
        checksum: file.checksum,
      })
    )
  );
  const checksums = sortChecksums(
    input.files.map((file) => file.checksum)
  );

  const manifest: PublicationPackageManifest = Object.freeze({
    packageVersion: PUBLICATION_PACKAGE_VERSION,
    documentId: input.snapshot.documentId,
    sourceRevision: input.snapshot.sourceRevision,
    sourceFingerprint: input.snapshot.sourceFingerprint,
    workMetadata: input.metadata,
    generatedArtifacts,
    checksums,
    createdAt: input.createdAt,
  });

  try {
    serializeCanonical(manifest);
  } catch (error) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PUBLICATION_MANIFEST_INVALID,
        "error",
        error instanceof Error ? error.message : "Manifest is not serializable",
        []
      )
    );
    return { manifest: null, diagnostics };
  }

  return { manifest, diagnostics };
}

export function manifestPackageFile(input: {
  manifest: PublicationPackageManifest;
}): PublicationPackageFile {
  const bytes = new TextEncoder().encode(serializeCanonical(input.manifest));
  const relativePath = "manifest.json";
  const checksum = computeArtifactChecksum({
    relativePath,
    bytes,
  });
  return Object.freeze({
    relativePath,
    format: "manifest",
    bytes,
    checksum,
  });
}

import { computeArtifactChecksum } from "./checksum";
