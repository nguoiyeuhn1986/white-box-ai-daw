/**
 * Phase 7.1 — Validate export requests before snapshot construction.
 */

import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  sortExportDiagnostics,
  type ExportDiagnostic,
} from "./diagnostics";
import type { ScoreExportRequest } from "./types";
import { SUPPORTED_SCORE_EXPORT_FORMATS } from "./types";

export function validateScoreExportRequest(
  request: ScoreExportRequest
): readonly ExportDiagnostic[] {
  const diagnostics: ExportDiagnostic[] = [];

  if (!request.id || !request.documentId) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.EXPORT_REQUEST_INVALID,
        "error",
        "Export request missing id or documentId",
        []
      )
    );
  }

  if (!Number.isInteger(request.expectedRevision) || request.expectedRevision < 0) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.EXPORT_REQUEST_INVALID,
        "error",
        "expectedRevision must be a non-negative integer",
        [String(request.expectedRevision)]
      )
    );
  }

  if (!SUPPORTED_SCORE_EXPORT_FORMATS.includes(request.format)) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.EXPORT_FORMAT_UNSUPPORTED,
        "error",
        `Unsupported export format: ${request.format}`,
        [request.format]
      )
    );
  }

  if (request.scope.type === "currentPart" && !request.scope.partDefinitionId) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.EXPORT_SCOPE_INVALID,
        "error",
        "currentPart scope requires partDefinitionId",
        []
      )
    );
  }

  if (request.scope.type === "partSet") {
    if (!request.scope.partDefinitionIds.length) {
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.EXPORT_SCOPE_INVALID,
          "error",
          "partSet scope requires at least one partDefinitionId",
          []
        )
      );
    }
  }

  if (request.scope.type === "measureRange") {
    if (!request.scope.startMeasureId || !request.scope.endMeasureId) {
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.EXPORT_MEASURE_RANGE_INVALID,
          "error",
          "measureRange scope requires startMeasureId and endMeasureId",
          []
        )
      );
    }
    if (
      request.scope.surface.type === "part" &&
      !request.scope.surface.partDefinitionId
    ) {
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.EXPORT_SCOPE_INVALID,
          "error",
          "measureRange part surface requires partDefinitionId",
          []
        )
      );
    }
  }

  if (request.destination.kind === "browserDownload") {
    if (!request.destination.filenameHint.trim()) {
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.EXPORT_DESTINATION_INVALID,
          "error",
          "browserDownload destination requires filenameHint",
          []
        )
      );
    }
  }

  if (request.destination.kind === "filePath") {
    if (!request.destination.path.trim()) {
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.EXPORT_DESTINATION_INVALID,
          "error",
          "filePath destination requires path",
          []
        )
      );
    }
  }

  return sortExportDiagnostics(diagnostics);
}
