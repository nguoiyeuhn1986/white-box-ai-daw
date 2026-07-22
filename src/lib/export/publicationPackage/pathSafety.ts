/**
 * Phase 7.7 — Package path and filename safety validation.
 */

import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";

const FORBIDDEN_PATH_CHARS = /[<>:"|?*\u0000-\u001f]/;
const ABSOLUTE_PATH_PATTERN = /^(?:[a-zA-Z]:[\\/]|\\\\|\/)/;
const TRAVERSAL_PATTERN = /(?:^|\/)\.\.(?:\/|$)/;
const RESERVED_WINDOWS_NAMES =
  /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;
const MAX_PACKAGE_PATH_LENGTH = 180;

const FORMAT_EXTENSIONS: Record<string, readonly string[]> = {
  musicxml: ["musicxml", "xml"],
  compressedMusicxml: ["mxl"],
  midi: ["mid", "midi"],
  pdf: ["pdf"],
  publicationPackage: ["zip"],
  manifest: ["json"],
  preflightReport: ["json"],
};

export type ValidatedPackagePath = {
  readonly relativePath: string;
  readonly format: string;
  readonly extension: string;
};

export function normalizePackageRelativePath(path: string): string {
  return path
    .replace(/\\/g, "/")
    .normalize("NFC")
    .replace(/^\/+/, "")
    .replace(/\/+/g, "/");
}

export function validatePackagePath(input: {
  relativePath: string;
  format: string;
}): {
  readonly path: ValidatedPackagePath | null;
  readonly diagnostics: readonly ExportDiagnostic[];
} {
  const diagnostics: ExportDiagnostic[] = [];
  const raw = input.relativePath.trim();
  if (!raw) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PUBLICATION_FILENAME_INVALID,
        "error",
        "Package path is empty",
        []
      )
    );
    return { path: null, diagnostics };
  }

  const relativePath = normalizePackageRelativePath(raw);
  if (ABSOLUTE_PATH_PATTERN.test(relativePath)) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PUBLICATION_PATH_TRAVERSAL_BLOCKED,
        "error",
        "Absolute paths are not allowed in publication packages",
        [relativePath]
      )
    );
  }
  if (TRAVERSAL_PATTERN.test(relativePath)) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PUBLICATION_PATH_TRAVERSAL_BLOCKED,
        "error",
        "Path traversal segments are not allowed",
        [relativePath]
      )
    );
  }
  if (FORBIDDEN_PATH_CHARS.test(relativePath)) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PUBLICATION_FILENAME_INVALID,
        "error",
        "Package path contains forbidden characters",
        [relativePath]
      )
    );
  }
  if (relativePath.length > MAX_PACKAGE_PATH_LENGTH) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PUBLICATION_FILENAME_INVALID,
        "error",
        "Package path exceeds maximum length",
        [relativePath]
      )
    );
  }

  const segments = relativePath.split("/");
  for (const segment of segments) {
    if (RESERVED_WINDOWS_NAMES.test(segment.replace(/\.[^.]+$/, ""))) {
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.PUBLICATION_FILENAME_INVALID,
          "error",
          "Package path uses a reserved device name",
          [segment]
        )
      );
    }
  }

  const extension = relativePath.includes(".")
    ? relativePath.slice(relativePath.lastIndexOf(".") + 1).toLowerCase()
    : "";
  const allowed = FORMAT_EXTENSIONS[input.format];
  if (!allowed || !allowed.includes(extension)) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PUBLICATION_EXTENSION_MISMATCH,
        "error",
        "Package path extension does not match artifact format",
        [relativePath, input.format, extension]
      )
    );
  }

  if (diagnostics.some((entry) => entry.severity === "error")) {
    return { path: null, diagnostics };
  }

  return {
    path: Object.freeze({
      relativePath,
      format: input.format,
      extension,
    }),
    diagnostics,
  };
}

export function rejectDuplicatePackagePaths(input: {
  paths: readonly string[];
}): readonly ExportDiagnostic[] {
  const seen = new Map<string, string>();
  const diagnostics: ExportDiagnostic[] = [];
  for (const path of input.paths) {
    const normalized = normalizePackageRelativePath(path);
    if (seen.has(normalized)) {
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.PUBLICATION_DUPLICATE_PATH,
          "error",
          "Duplicate package path detected",
          [normalized, seen.get(normalized)!]
        )
      );
      continue;
    }
    seen.set(normalized, path);
  }
  return diagnostics;
}
