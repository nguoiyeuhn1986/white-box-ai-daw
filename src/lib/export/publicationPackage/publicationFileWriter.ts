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

  const toExportDestination = (
    destination: PublicationWriteDestination
  ): ExportDestinationDescriptor => {
    if (destination.kind === "memory") return { kind: "memory" };
    if (destination.kind === "browserDownload") {
      return {
        kind: "browserDownload",
        filenameHint: destination.filenameHint,
      };
    }
    return { kind: "filePath", path: destination.relativePath };
  };

  return {
    async writePackageFile(file, destination) {
      const diagnostics: ExportDiagnostic[] = [];
      const exportDestination = toExportDestination(destination);
      try {
        if (destination.kind === "memory") {
          memory.files.set(file.relativePath, file.bytes);
          return { ok: true, destination: exportDestination, diagnostics };
        }
        if (destination.kind === "browserDownload") {
          return {
            ok: true,
            destination: exportDestination,
            diagnostics,
          };
        }
        await destination.writeBytes(file.relativePath, file.bytes);
        return { ok: true, destination: exportDestination, diagnostics };
      } catch (error) {
        diagnostics.push(
          exportDiagnostic(
            EXPORT_DIAGNOSTIC_CODES.EXPORT_FILE_WRITE_FAILED,
            "error",
            error instanceof Error ? error.message : "Publication file write failed",
            [file.relativePath]
          )
        );
        return { ok: false, destination: exportDestination, diagnostics };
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
          return { ok: true, destination, diagnostics };
        }
        if (destination.kind === "browserDownload") {
          if (typeof document === "undefined" || typeof URL === "undefined") {
            diagnostics.push(
              exportDiagnostic(
                EXPORT_DIAGNOSTIC_CODES.EXPORT_DESTINATION_INVALID,
                "error",
                "Browser download destination requires a browser document",
                [artifact.filenameHint]
              )
            );
            return { ok: false, destination, diagnostics };
          }
          const blob = new Blob([
            artifact.bytes.buffer as ArrayBuffer,
          ], { type: artifact.mimeType });
          const url = URL.createObjectURL(blob);
          const anchor = document.createElement("a");
          anchor.href = url;
          anchor.download = artifact.filenameHint;
          anchor.rel = "noopener";
          anchor.click();
          queueMicrotask(() => URL.revokeObjectURL(url));
          return {
            ok: true,
            destination,
            diagnostics,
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
          return { ok: false, destination, diagnostics };
        }
        diagnostics.push(
          exportDiagnostic(
            EXPORT_DIAGNOSTIC_CODES.EXPORT_DESTINATION_INVALID,
            "error",
            "Unsupported publication write destination",
            []
          )
        );
        return { ok: false, destination, diagnostics };
      } catch (error) {
        diagnostics.push(
          exportDiagnostic(
            EXPORT_DIAGNOSTIC_CODES.EXPORT_FILE_WRITE_FAILED,
            "error",
            error instanceof Error ? error.message : "Artifact write failed",
            [artifact.filenameHint]
          )
        );
        return { ok: false, destination, diagnostics };
      }
    },
  };
}
