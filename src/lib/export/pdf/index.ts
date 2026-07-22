/**
 * Phase 7.4 — Public PDF export surface.
 */

export {
  exportPdfFromSnapshot,
  type PdfExportResult,
} from "./exportPdf";

export {
  projectPdfEngravingExport,
  pdfEngravingExportProjector,
} from "./projectPdfEngraving";

export {
  serializePdf,
  serializePdfBytes,
  defaultPdfVectorBackend,
} from "./serializePdf";

export { validatePdfProjection } from "./validatePdfProjection";
export { parsePdf, isValidPdf, type ParsedPdfDocument } from "./parsePdf";

export {
  APPROVED_NOTATION_FONT,
  APPROVED_TEXT_FONT,
  APPROVED_FALLBACK_TEXT_FONT,
  collectFontRequirements,
  preflightPdfFonts,
  resolvePdfFontFamily,
} from "./fontResolver";

export { mmToPoints, pointsToMm, PDF_POINTS_PER_INCH } from "./units";

export type { PdfExportOptions } from "@/lib/export/types";

export type {
  PdfEngravingProjection,
  PdfPageProjection,
  PdfSystemPlacement,
  PdfSemanticReference,
  PdfFontRequirement,
  PdfRenderContext,
  PdfVectorBackend,
  ResolvedPageTemplate,
  VectorDrawingCommand,
  VectorLineCommand,
  VectorRectangleCommand,
  VectorCurveCommand,
  VectorPathCommand,
  VectorTextCommand,
  VectorGlyphCommand,
  VectorClippingRegionCommand,
  VectorTransformCommand,
} from "./types";
