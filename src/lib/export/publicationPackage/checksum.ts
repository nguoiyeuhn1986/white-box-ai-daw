/**
 * Phase 7.7 — Narrow checksum adapter for publication artifacts.
 */

import { createHash } from "node:crypto";
import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import type { PublicationChecksumEntry } from "./types";

export function computeArtifactChecksum(input: {
  relativePath: string;
  bytes: Uint8Array;
}): PublicationChecksumEntry {
  const digest = createHash("sha256").update(input.bytes).digest("hex");
  return Object.freeze({
    path: input.relativePath,
    algorithm: "sha256",
    digest,
  });
}

export function verifyArtifactChecksum(input: {
  entry: PublicationChecksumEntry;
  bytes: Uint8Array;
}): readonly ExportDiagnostic[] {
  const computed = computeArtifactChecksum({
    relativePath: input.entry.path,
    bytes: input.bytes,
  });
  if (computed.digest !== input.entry.digest) {
    return [
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PUBLICATION_CHECKSUM_FAILED,
        "error",
        "Artifact checksum verification failed",
        [input.entry.path, input.entry.digest, computed.digest]
      ),
    ];
  }
  return [];
}
