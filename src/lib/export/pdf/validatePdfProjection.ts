/**
 * Phase 7.4 — Validate PDF engraving projections before serialization.
 */

import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import type { PdfEngravingProjection, VectorDrawingCommand } from "./types";

function validateCommand(command: VectorDrawingCommand, index: number): ExportDiagnostic[] {
  const diagnostics: ExportDiagnostic[] = [];
  if (command.kind === "glyph" && !command.glyphId) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PDF_GLYPH_UNRESOLVED,
        "error",
        `Glyph command at index ${index} is missing glyphId`,
        [String(index)]
      )
    );
  }
  const hasFiniteCoord = (value: number | undefined) =>
    value === undefined || Number.isFinite(value);
  if (
    (command.kind === "line" &&
      (!hasFiniteCoord(command.x1) ||
        !hasFiniteCoord(command.y1) ||
        !hasFiniteCoord(command.x2) ||
        !hasFiniteCoord(command.y2))) ||
    (command.kind === "rectangle" &&
      (!hasFiniteCoord(command.x) ||
        !hasFiniteCoord(command.y) ||
        !hasFiniteCoord(command.width) ||
        !hasFiniteCoord(command.height))) ||
    (command.kind === "text" && (!hasFiniteCoord(command.x) || !hasFiniteCoord(command.y)))
  ) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PDF_DRAWING_COMMAND_INVALID,
        "error",
        `Drawing command at index ${index} has invalid coordinates`,
        [String(index)]
      )
    );
  }
  return diagnostics;
}

export function validatePdfProjection(
  projection: PdfEngravingProjection
): readonly ExportDiagnostic[] {
  const diagnostics: ExportDiagnostic[] = [...projection.diagnostics];
  if (projection.pages.length === 0) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PDF_DOCUMENT_VALIDATION_FAILED,
        "error",
        "PDF projection has no pages",
        []
      )
    );
  }
  for (const page of projection.pages) {
    if (page.widthPoints <= 0 || page.heightPoints <= 0) {
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.PDF_PAGE_TEMPLATE_INVALID,
          "error",
          `Page ${page.pageNumber} has invalid dimensions`,
          [String(page.pageNumber)]
        )
      );
    }
    page.drawingCommands.forEach((command, index) => {
      diagnostics.push(...validateCommand(command, index));
    });
  }
  return diagnostics;
}
