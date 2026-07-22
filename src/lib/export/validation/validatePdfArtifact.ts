/**
 * Phase 7.8 — PDF artifact structural validation.
 */

import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  sortExportDiagnostics,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import { parsePdf } from "@/lib/export/pdf";
import type { PdfEngravingProjection } from "@/lib/export/pdf/types";
import { validationCheck } from "./checks";
import type { ExportValidationCheck } from "./types";

export function validatePdfStructural(bytes: Uint8Array): {
  readonly checks: readonly ExportValidationCheck[];
  readonly diagnostics: readonly ExportDiagnostic[];
} {
  const checks: ExportValidationCheck[] = [];
  const diagnostics: ExportDiagnostic[] = [];

  if (bytes.length < 8) {
    checks.push(
      validationCheck({
        id: "pdf.signature",
        name: "PDF signature",
        passed: false,
        message: "Artifact too small to be a PDF",
      })
    );
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.EXPORT_VALIDATION_FORMAT_INVALID,
        "error",
        "PDF artifact is too small",
        []
      )
    );
    return { checks, diagnostics };
  }

  let parsed;
  try {
    parsed = parsePdf(bytes);
  } catch (error) {
    checks.push(
      validationCheck({
        id: "pdf.parse",
        name: "PDF parser",
        passed: false,
        message: error instanceof Error ? error.message : "Parse failed",
      })
    );
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.EXPORT_ROUNDTRIP_PARSE_FAILED,
        "error",
        "PDF parse failed",
        []
      )
    );
    return { checks, diagnostics };
  }

  const signatureOk = parsed.header.startsWith("%PDF-");
  checks.push(
    validationCheck({
      id: "pdf.signature",
      name: "PDF signature",
      passed: signatureOk,
      message: signatureOk ? "Valid PDF signature" : "Invalid PDF signature",
    })
  );

  checks.push(
    validationCheck({
      id: "pdf.pageCount",
      name: "Page count",
      passed: parsed.pageCount > 0,
      message:
        parsed.pageCount > 0
          ? `${parsed.pageCount} pages detected`
          : "No pages detected",
    })
  );

  checks.push(
    validationCheck({
      id: "pdf.pageTree",
      name: "Page tree",
      passed: parsed.pageDimensions.length > 0,
      message:
        parsed.pageDimensions.length > 0
          ? "Page dimensions resolved"
          : "Missing page dimensions",
    })
  );

  for (const [index, dimension] of parsed.pageDimensions.entries()) {
    checks.push(
      validationCheck({
        id: `pdf.pageSize.${index}`,
        name: "Page size",
        passed: dimension.width > 0 && dimension.height > 0,
        message: `Page ${index + 1}: ${dimension.width}x${dimension.height}`,
        entityIds: [String(index)],
      })
    );
  }

  const hasContent = /stream[\s\S]*?endstream/i.test(new TextDecoder().decode(bytes));
  checks.push(
    validationCheck({
      id: "pdf.contentStreams",
      name: "Content streams",
      passed: hasContent,
      message: hasContent ? "Non-empty content streams present" : "No content streams",
      severity: hasContent ? "info" : "warning",
    })
  );

  checks.push(
    validationCheck({
      id: "pdf.fonts",
      name: "Font resources",
      passed: parsed.hasFont,
      message: parsed.hasFont ? "Font resources present" : "No font resources",
      severity: parsed.hasFont ? "info" : "warning",
    })
  );

  if (!signatureOk || parsed.pageCount <= 0) {
    diagnostics.push(
      exportDiagnostic(
        signatureOk
          ? EXPORT_DIAGNOSTIC_CODES.PDF_DOCUMENT_VALIDATION_FAILED
          : EXPORT_DIAGNOSTIC_CODES.EXPORT_VALIDATION_FORMAT_INVALID,
        "error",
        signatureOk
          ? "PDF structural validation failed"
          : "PDF artifact has invalid signature",
        []
      )
    );
  }

  return { checks, diagnostics: sortExportDiagnostics(diagnostics) };
}

export function validatePdfMetadata(input: {
  bytes: Uint8Array;
  projection?: PdfEngravingProjection;
}): readonly ExportValidationCheck[] {
  const parsed = parsePdf(input.bytes);
  const checks: ExportValidationCheck[] = [];
  if (input.projection?.metadata.title) {
    checks.push(
      validationCheck({
        id: "pdf.metadata.title",
        name: "PDF title metadata",
        passed: parsed.title?.includes(input.projection.metadata.title) ?? false,
        message: "PDF title metadata present",
      })
    );
  }
  if (input.projection?.metadata.composer) {
    checks.push(
      validationCheck({
        id: "pdf.metadata.author",
        name: "PDF author metadata",
        passed:
          parsed.creator?.includes("pdf-export") ||
          parsed.title?.includes(input.projection.metadata.composer) ||
          false,
        message: "PDF author/creator metadata inspectable",
        severity: "info",
      })
    );
  }
  if (input.projection) {
    checks.push(
      validationCheck({
        id: "pdf.pageCount.projection",
        name: "Expected page count",
        passed: parsed.pageCount === input.projection.pageCount,
        message: `Expected ${input.projection.pageCount} pages`,
      })
    );
  }
  return checks;
}

export function validatePdfArtifact(input: {
  bytes: Uint8Array;
  projection?: PdfEngravingProjection;
}): {
  readonly structuralChecks: readonly ExportValidationCheck[];
  readonly semanticChecks: readonly ExportValidationCheck[];
  readonly diagnostics: readonly ExportDiagnostic[];
} {
  const structural = validatePdfStructural(input.bytes);
  const semanticChecks = validatePdfMetadata({
    bytes: input.bytes,
    projection: input.projection,
  });
  return {
    structuralChecks: structural.checks,
    semanticChecks,
    diagnostics: structural.diagnostics,
  };
}
