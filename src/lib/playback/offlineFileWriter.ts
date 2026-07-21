/**
 * Phase 6.8 — File writer boundary for offline render output.
 *
 * Domain/render planner does not assume browser download behavior.
 * No arbitrary shell execution.
 */

import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  type PlaybackDiagnostic,
} from "./diagnostics";
import type { OfflineAudioBitDepth, OfflineRenderOutputFile } from "./offlineRenderTypes";

const SHELL_PATTERN = /[|&;`$(){}[\]<>!#\\]/;
const PATH_TRAVERSAL = /\.\./;

export type OfflineRenderOverwritePolicy = "reject" | "replace";

export type OfflineRenderWriteDestination = {
  readonly directory: string;
  readonly filenameStem: string;
};

export type OfflineRenderWrittenFile = {
  readonly role: OfflineRenderOutputFile["role"];
  readonly stemId: string;
  readonly path: string;
  readonly byteLength: number;
  readonly valid: boolean;
};

export type OfflineRenderFileWriteRequest = {
  readonly destination: OfflineRenderWriteDestination;
  readonly files: readonly OfflineRenderOutputFile[];
  readonly overwritePolicy: OfflineRenderOverwritePolicy;
  readonly supportedFormats: readonly ("wav")[];
  readonly supportedBitDepths: readonly OfflineAudioBitDepth[];
};

export interface OfflineRenderFileWriter {
  validateDestination(
    request: OfflineRenderFileWriteRequest
  ): readonly PlaybackDiagnostic[];
  writeFiles(
    request: OfflineRenderFileWriteRequest
  ): Promise<{
    written: readonly OfflineRenderWrittenFile[];
    diagnostics: readonly PlaybackDiagnostic[];
  }>;
  disposeIncomplete(paths: readonly string[]): Promise<void>;
}

export function normalizeOfflineRenderFilename(stem: string, role: string, id: string): string {
  const safeStem = stem.replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/_+/g, "_");
  const safeId = id.replace(/[^a-zA-Z0-9._-]+/g, "_");
  const suffix = role === "master" ? "master" : `${role}-${safeId}`;
  return `${safeStem}.${suffix}.wav`;
}

export function validateOfflineRenderWriteDestination(
  request: OfflineRenderFileWriteRequest
): readonly PlaybackDiagnostic[] {
  const diagnostics: PlaybackDiagnostic[] = [];
  const { destination, files, supportedFormats, supportedBitDepths } = request;

  if (!destination.directory || destination.directory.trim().length === 0) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_WRITE_FAILED,
        "error",
        "Output directory is required",
        []
      )
    );
  }

  if (SHELL_PATTERN.test(destination.directory) || SHELL_PATTERN.test(destination.filenameStem)) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_WRITE_FAILED,
        "error",
        "Output path contains forbidden shell characters",
        []
      )
    );
  }

  if (
    PATH_TRAVERSAL.test(destination.directory) ||
    PATH_TRAVERSAL.test(destination.filenameStem)
  ) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_WRITE_FAILED,
        "error",
        "Output path traversal is not allowed",
        []
      )
    );
  }

  for (const file of files) {
    if (!supportedFormats.includes(file.format)) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_FORMAT_UNSUPPORTED,
          "error",
          `Format "${file.format}" is not supported`,
          [file.stemId]
        )
      );
    }
    if (!supportedBitDepths.includes(file.bitDepth)) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_FORMAT_UNSUPPORTED,
          "error",
          `Bit depth ${file.bitDepth} is not supported`,
          [file.stemId]
        )
      );
    }
    if (!file.valid) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_OUTPUT_INVALID,
          "error",
          "Cannot write invalid output file",
          [file.stemId]
        )
      );
    }
  }

  return Object.freeze(diagnostics);
}

export function createInMemoryOfflineFileWriter(): OfflineRenderFileWriter & {
  readonly records: readonly OfflineRenderWrittenFile[];
  readonly disposedPaths: readonly string[];
} {
  const records: OfflineRenderWrittenFile[] = [];
  const disposedPaths: string[] = [];

  return {
    get records() {
      return Object.freeze([...records]);
    },
    get disposedPaths() {
      return Object.freeze([...disposedPaths]);
    },
    validateDestination(request) {
      return validateOfflineRenderWriteDestination(request);
    },
    async writeFiles(request) {
      const diagnostics = validateOfflineRenderWriteDestination(request);
      if (diagnostics.some((d) => d.severity === "error")) {
        return { written: Object.freeze([]), diagnostics };
      }

      const written: OfflineRenderWrittenFile[] = [];
      for (const file of request.files) {
        if (!file.valid) continue;
        const path = `${request.destination.directory}/${normalizeOfflineRenderFilename(
          request.destination.filenameStem,
          file.role,
          file.stemId
        )}`;
        written.push(
          Object.freeze({
            role: file.role,
            stemId: file.stemId,
            path,
            byteLength: file.data.byteLength,
            valid: true,
          })
        );
      }
      records.push(...written);
      return { written: Object.freeze(written), diagnostics: Object.freeze(diagnostics) };
    },
    async disposeIncomplete(paths) {
      disposedPaths.push(...paths);
    },
  };
}
