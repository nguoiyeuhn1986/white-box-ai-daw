/**
 * Phase 7.5 — Deterministic portable part filenames.
 */

import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import type { PartFilenamePolicy } from "./types";

const FORBIDDEN_FILENAME_CHARS = /[<>:"/\\|?*\u0000-\u001f]/g;
const RESERVED_WINDOWS_NAMES =
  /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i;
const ABSOLUTE_PATH_PATTERN = /^(?:[a-zA-Z]:[\\/]|\\\\|\/)/;

export function sanitizeFilenameSegment(value: string): string {
  return value
    .normalize("NFC")
    .replace(FORBIDDEN_FILENAME_CHARS, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\.+$/g, "")
    .slice(0, 80);
}

export function buildPartFilenameStem(input: {
  workTitle: string;
  partName: string;
  policy: PartFilenamePolicy;
}): string {
  const title = sanitizeFilenameSegment(input.workTitle || "Score");
  const movement =
    input.policy.includeMovement && input.policy.movementLabel
      ? sanitizeFilenameSegment(input.policy.movementLabel)
      : "";
  const part = sanitizeFilenameSegment(input.partName);
  const segments = [
    input.policy.includeWorkTitle === false ? undefined : title,
    movement || undefined,
    part,
  ].filter((segment): segment is string => Boolean(segment && segment.length));
  return segments.join(" - ");
}

export function buildPartFilename(input: {
  workTitle: string;
  partName: string;
  format: "pdf" | "musicxml";
  policy: PartFilenamePolicy;
}): string {
  const normalizedStem = buildPartFilenameStem(input).normalize(
    input.policy.unicodeNormalization ?? "NFC"
  );
  const extension = input.format === "pdf" ? "pdf" : "musicxml";
  const maxLength = input.policy.maxFilenameLength ?? 120;
  const reservedForExtension = extension.length + 1;
  const stem =
    normalizedStem.length + reservedForExtension > maxLength
      ? normalizedStem.slice(0, Math.max(1, maxLength - reservedForExtension))
      : normalizedStem;
  return `${stem}.${extension}`;
}

export function validatePartFilename(
  filename: string,
  entityIds: readonly string[] = []
): ExportDiagnostic[] {
  const diagnostics: ExportDiagnostic[] = [];
  if (!filename || filename.trim().length === 0) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PUBLICATION_FILENAME_INVALID,
        "error",
        "Filename is empty",
        entityIds
      )
    );
    return diagnostics;
  }
  if (FORBIDDEN_FILENAME_CHARS.test(filename)) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PUBLICATION_FILENAME_INVALID,
        "error",
        "Filename contains forbidden characters",
        [filename, ...entityIds]
      )
    );
  }
  const base = filename.replace(/\.[^.]+$/, "");
  if (RESERVED_WINDOWS_NAMES.test(base)) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PUBLICATION_FILENAME_INVALID,
        "error",
        "Filename uses a reserved system name",
        [filename, ...entityIds]
      )
    );
  }
  if (ABSOLUTE_PATH_PATTERN.test(filename)) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PUBLICATION_FILENAME_INVALID,
        "error",
        "Filename must not contain an absolute path",
        [filename, ...entityIds]
      )
    );
  }
  return diagnostics;
}

export function resolveDuplicateFilenames(input: {
  filenames: readonly { partDefinitionId: string; filename: string }[];
  policy: PartFilenamePolicy;
}): {
  readonly resolved: ReadonlyMap<string, string>;
  readonly diagnostics: readonly ExportDiagnostic[];
} {
  const diagnostics: ExportDiagnostic[] = [];
  const seen = new Map<string, string>();
  const resolved = new Map<string, string>();

  for (const entry of input.filenames) {
    const base = entry.filename.replace(/\.[^.]+$/, "");
    const extension = entry.filename.includes(".")
      ? entry.filename.slice(entry.filename.lastIndexOf("."))
      : "";
    let candidate = entry.filename;
    let suffix = 2;
    while (seen.has(candidate) && seen.get(candidate) !== entry.partDefinitionId) {
      if (input.policy.duplicateResolution === "error") {
        diagnostics.push(
          exportDiagnostic(
            EXPORT_DIAGNOSTIC_CODES.PUBLICATION_FILENAME_DUPLICATE,
            "error",
            "Duplicate filename detected in publication batch",
            [entry.partDefinitionId, candidate]
          )
        );
        break;
      }
      candidate = `${base}-${suffix}${extension}`;
      suffix += 1;
    }
    seen.set(candidate, entry.partDefinitionId);
    resolved.set(entry.partDefinitionId, candidate);
  }

  return { resolved, diagnostics };
}
