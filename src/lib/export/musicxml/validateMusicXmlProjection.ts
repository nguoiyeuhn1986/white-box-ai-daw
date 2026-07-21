/**
 * Phase 7.2 — Internal semantic validation for MusicXML projections.
 */

import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import type { MusicXmlExportProjection } from "./types";

export function validateMusicXmlProjection(
  projection: MusicXmlExportProjection
): readonly ExportDiagnostic[] {
  const diagnostics: ExportDiagnostic[] = [];
  if (projection.partList.length !== projection.parts.length) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.MUSICXML_PART_MAPPING_INVALID,
        "error",
        "part-list length does not match parts length",
        []
      )
    );
  }
  for (let i = 0; i < projection.partList.length; i++) {
    const scorePart = projection.partList[i];
    const part = projection.parts[i];
    if (!scorePart || !part || scorePart.id !== part.id) {
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.MUSICXML_PART_MAPPING_INVALID,
          "error",
          `Part mapping mismatch at index ${i}`,
          []
        )
      );
    }
  }
  for (const part of projection.parts) {
    for (const measure of part.measures) {
      for (const note of measure.notes ?? []) {
        if (note.voice !== undefined && note.voice < 1) {
          diagnostics.push(
            exportDiagnostic(
              EXPORT_DIAGNOSTIC_CODES.MUSICXML_VOICE_MAPPING_INVALID,
              "error",
              `Invalid voice ${note.voice}`,
              []
            )
          );
        }
        if (note.staff !== undefined && note.staff < 1) {
          diagnostics.push(
            exportDiagnostic(
              EXPORT_DIAGNOSTIC_CODES.MUSICXML_STAFF_MAPPING_INVALID,
              "error",
              `Invalid staff ${note.staff}`,
              []
            )
          );
        }
      }
    }
  }
  return diagnostics;
}
