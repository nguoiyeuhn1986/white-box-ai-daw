/**
 * Phase 7.4 — Font resolver boundary for PDF export.
 */

import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import type { PdfFontRequirement } from "./types";

export const APPROVED_NOTATION_FONT = "Bravura Text";
export const APPROVED_TEXT_FONT = "Times New Roman";
export const APPROVED_FALLBACK_TEXT_FONT = "Helvetica";

const APPROVED_FONTS = new Set([
  APPROVED_TEXT_FONT,
  APPROVED_FALLBACK_TEXT_FONT,
  "Helvetica",
  "Times-Roman",
]);

export function resolvePdfFontFamily(input: {
  requestedFamily: string;
  diagnostics: ExportDiagnostic[];
}): { family: string; usedFallback: boolean } {
  if (APPROVED_FONTS.has(input.requestedFamily)) {
    return { family: input.requestedFamily, usedFallback: false };
  }
  if (input.requestedFamily === APPROVED_NOTATION_FONT) {
    input.diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PDF_FONT_MISSING,
        "error",
        `Missing approved notation font: ${input.requestedFamily}`,
        [input.requestedFamily]
      )
    );
    return { family: APPROVED_FALLBACK_TEXT_FONT, usedFallback: true };
  }
  input.diagnostics.push(
    exportDiagnostic(
      EXPORT_DIAGNOSTIC_CODES.PDF_FONT_FALLBACK_UNSAFE,
      "warning",
      `Using safe text fallback for unapproved font: ${input.requestedFamily}`,
      [input.requestedFamily]
    )
  );
  return { family: APPROVED_FALLBACK_TEXT_FONT, usedFallback: true };
}

export function collectFontRequirements(
  fontFamilies: readonly string[]
): PdfFontRequirement[] {
  const unique = [...new Set(fontFamilies)].sort();
  return unique.map((fontFamily) =>
    Object.freeze({
      fontFamily,
      fontStyle: "normal" as const,
      fontWeight: "normal" as const,
      required: fontFamily === APPROVED_NOTATION_FONT,
      resolved:
        fontFamily === APPROVED_NOTATION_FONT
          ? false
          : APPROVED_FONTS.has(fontFamily),
      fallbackFamily:
        fontFamily === APPROVED_NOTATION_FONT
          ? APPROVED_FALLBACK_TEXT_FONT
          : APPROVED_FONTS.has(fontFamily)
            ? undefined
            : APPROVED_FALLBACK_TEXT_FONT,
    })
  );
}

export function preflightPdfFonts(input: {
  requirements: readonly PdfFontRequirement[];
}): ExportDiagnostic[] {
  const diagnostics: ExportDiagnostic[] = [];
  for (const req of input.requirements) {
    if (req.required && !req.resolved) {
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.PDF_FONT_MISSING,
          req.fallbackFamily ? "warning" : "error",
          `Required font unavailable: ${req.fontFamily}`,
          [req.fontFamily]
        )
      );
    }
  }
  return diagnostics;
}
