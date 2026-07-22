/**
 * Phase 7.7 — MusicXML compressed (.mxl) container builder.
 */

import { serializeCanonical } from "@/lib/export/serialize";
import type { MusicXmlExportProjection } from "@/lib/export/musicxml/types";
import { serializeMusicXmlString } from "@/lib/export/musicxml";
import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import { buildDeterministicZipArchive } from "./deterministicArchive";
import { computeArtifactChecksum } from "./checksum";
import type { PublicationPackageFile } from "./types";

const MXL_SCORE_PATH = "score.xml";
const MXL_CONTAINER_PATH = "META-INF/container.xml";

function containerXml(rootFile: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="${rootFile}" media-type="application/vnd.recordare.musicxml+xml"/>
  </rootfiles>
</container>`;
}

export function buildCompressedMusicXmlEntries(input: {
  projection: MusicXmlExportProjection;
  scorePath?: string;
}): {
  readonly entries: readonly { relativePath: string; bytes: Uint8Array }[];
  readonly diagnostics: readonly ExportDiagnostic[];
} {
  const diagnostics: ExportDiagnostic[] = [];
  const scorePath = input.scorePath ?? MXL_SCORE_PATH;
  try {
    const xml = serializeMusicXmlString(input.projection);
    const scoreBytes = new TextEncoder().encode(xml);
    const containerBytes = new TextEncoder().encode(containerXml(scorePath));
    return {
      entries: Object.freeze([
        Object.freeze({
          relativePath: MXL_CONTAINER_PATH,
          bytes: containerBytes,
        }),
        Object.freeze({
          relativePath: scorePath,
          bytes: scoreBytes,
        }),
      ]),
      diagnostics,
    };
  } catch (error) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PUBLICATION_ARCHIVE_FAILED,
        "error",
        error instanceof Error ? error.message : "MXL container build failed",
        []
      )
    );
    return { entries: Object.freeze([]), diagnostics };
  }
}

export function buildCompressedMusicXmlPackageFile(input: {
  projection: MusicXmlExportProjection;
}): {
  readonly file: PublicationPackageFile | null;
  readonly diagnostics: readonly ExportDiagnostic[];
} {
  const built = buildCompressedMusicXmlEntries({
    projection: input.projection,
  });
  const diagnostics = [...built.diagnostics];
  if (built.entries.length === 0) {
    return { file: null, diagnostics };
  }
  const archive = buildDeterministicZipArchive({ entries: built.entries });
  diagnostics.push(...archive.diagnostics);
  if (archive.diagnostics.some((entry) => entry.severity === "error")) {
    return { file: null, diagnostics };
  }
  const relativePath = "score.mxl";
  const checksum = computeArtifactChecksum({
    relativePath,
    bytes: archive.bytes,
  });
  return {
    file: Object.freeze({
      relativePath,
      format: "compressedMusicxml",
      bytes: archive.bytes,
      checksum,
    }),
    diagnostics,
  };
}

export function manifestJsonForPackage(input: {
  manifest: import("./types").PublicationPackageManifest;
}): Uint8Array {
  return new TextEncoder().encode(serializeCanonical(input.manifest));
}
