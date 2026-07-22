/**
 * Phase 7.7 — Publication artifact file writer boundary.
 */

import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import type {
  ExportDestinationDescriptor,
  ExportSerializedArtifact,
  ExportWriteResult,
} from "@/lib/export/types";
import type { PublicationPackageFile } from "./types";

export type PublicationWriteDestination =
  | { readonly kind: "memory" }
  | { readonly kind: "browserDownload"; readonly filenameHint: string }
  | {
      readonly kind: "filePath";
      readonly relativePath: string;
      readonly writeBytes: (
        relativePath: string,
        bytes: Uint8Array
      ) => Promise<void>;
    };

export type PublicationFileWriter = {
  writePackageFile(
    file: PublicationPackageFile,
    destination: PublicationWriteDestination
  ): Promise<ExportWriteResult>;
  writeArtifact(
    artifact: ExportSerializedArtifact,
    destination: ExportDestinationDescriptor
  ): Promise<ExportWriteResult>;
};

export type InMemoryPublicationDestination = {
  readonly kind: "memory";
  readonly files: Map<string, Uint8Array>;
};

export function createInMemoryPublicationDestination(): InMemoryPublicationDestination {
  return {
    kind: "memory",
    files: new Map(),
  };
}

export function createPublicationFileWriter(input?: {
  memory?: InMemoryPublicationDestination;
}): PublicationFileWriter {
  const memory = input?.memory ?? createInMemoryPublicationDestination();

  return {
    async writePackageFile(file, destination) {
      const diagnostics: ExportDiagnostic[] = [];
      try {
        if (destination.kind === "memory") {
          memory.files.set(file.relativePath, file.bytes);
          return { ok: true, diagnostics };
        }
        if (destination.kind === "browserDownload") {
          return {
            ok: true,
            diagnostics,
            filenameHint: destination.filenameHint || file.relativePath,
          };
        }
        await destination.writeBytes(file.relativePath, file.bytes);
        return { ok: true, diagnostics };
      } catch (error) {
        diagnostics.push(
          exportDiagnostic(
            EXPORT_DIAGNOSTIC_CODES.EXPORT_FILE_WRITE_FAILED,
            "error",
            error instanceof Error ? error.message : "Publication file write failed",
            [file.relativePath]
          )
        );
        return { ok: false, diagnostics };
      }
    },
    async writeArtifact(artifact, destination) {
      const diagnostics: ExportDiagnostic[] = [];
      try {
        if (destination.kind === "memory") {
          memory.files.set(
            artifact.filenameHint,
            artifact.bytes
          );
          return { ok: true, diagnostics };
        }
        if (destination.kind === "browserDownload") {
          return {
            ok: true,
            diagnostics,
            filenameHint:
              destination.filenameHint ?? artifact.filenameHint,
          };
        }
        if (destination.kind === "filePath") {
          diagnostics.push(
            exportDiagnostic(
              EXPORT_DIAGNOSTIC_CODES.EXPORT_DESTINATION_INVALID,
              "error",
              "File path destinations require an explicit publication writeBytes handler",
              [destination.path]
            )
          );
          return { ok: false, diagnostics };
        }
        diagnostics.push(
          exportDiagnostic(
            EXPORT_DIAGNOSTIC_CODES.EXPORT_DESTINATION_INVALID,
            "error",
            "Unsupported publication write destination",
            []
          )
        );
        return { ok: false, diagnostics };
      } catch (error) {
        diagnostics.push(
          exportDiagnostic(
            EXPORT_DIAGNOSTIC_CODES.EXPORT_FILE_WRITE_FAILED,
            "error",
            error instanceof Error ? error.message : "Artifact write failed",
            [artifact.filenameHint]
          )
        );
        return { ok: false, diagnostics };
      }
    },
  };
}
