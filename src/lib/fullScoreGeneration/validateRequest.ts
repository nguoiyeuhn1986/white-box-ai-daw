/**
 * Phase 5.1 — Request validation against serializable context.
 */

import {
  GENERATION_DIAGNOSTIC_CODES,
  generationDiagnostic,
  sortGenerationDiagnostics,
  type GenerationDiagnostic,
} from "./diagnostics";
import { comparePositionsCanonical } from "./fingerprint";
import { normalizeGenerationRequest } from "./normalizeRequest";
import { validateGenerationDestination } from "./validateDestination";
import type {
  FullScoreGenerationRequest,
  SerializableGenerationContext,
  ValidateRequestResult,
} from "./types";

function validateSource(
  request: FullScoreGenerationRequest,
  context: SerializableGenerationContext
): readonly GenerationDiagnostic[] {
  const diagnostics: GenerationDiagnostic[] = [];
  const knownNotes = new Set(context.noteIds.map(String));
  const knownTracks = new Set(context.trackIds.map(String));
  const knownInstruments = new Set(context.instrumentIds.map(String));
  const measureOrder = context.measureIds.map(String);
  const source = request.source;

  if (source.type === "selectedNotes") {
    if (source.noteIds.length === 0) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_SOURCE_EMPTY,
          "error",
          "Selected-notes source is empty",
          []
        )
      );
    }
    const missing = source.noteIds
      .map(String)
      .filter((id) => !knownNotes.has(id));
    if (missing.length > 0) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_SOURCE_NOT_FOUND,
          "error",
          "One or more source noteIds are not present in context",
          missing.sort()
        )
      );
    }
  } else if (source.type === "measureRange") {
    const startIdx = measureOrder.indexOf(String(source.startMeasureId));
    const endIdx = measureOrder.indexOf(String(source.endMeasureId));
    if (startIdx < 0 || endIdx < 0) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_SOURCE_SCOPE_INVALID,
          "error",
          "Measure-range source references unknown measureIds",
          [String(source.startMeasureId), String(source.endMeasureId)]
        )
      );
    } else if (startIdx > endIdx) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_SOURCE_SCOPE_INVALID,
          "error",
          "Measure-range start must not follow end in timeline order",
          [String(source.startMeasureId), String(source.endMeasureId)]
        )
      );
    }
    for (const id of source.instrumentIds ?? []) {
      if (!knownInstruments.has(String(id))) {
        diagnostics.push(
          generationDiagnostic(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_SOURCE_NOT_FOUND,
            "error",
            "Measure-range instrumentId not found in context",
            [String(id)]
          )
        );
      }
    }
  } else {
    if (source.trackIds.length === 0) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_SOURCE_EMPTY,
          "error",
          "Track-range source has empty trackIds",
          []
        )
      );
    }
    const missingTracks = source.trackIds
      .map(String)
      .filter((id) => !knownTracks.has(id));
    if (missingTracks.length > 0) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_SOURCE_NOT_FOUND,
          "error",
          "Track-range trackIds not found in context",
          missingTracks.sort()
        )
      );
    }
    if (
      comparePositionsCanonical(source.start, source.end, measureOrder) >= 0
    ) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_SOURCE_SCOPE_INVALID,
          "error",
          "Track-range start must be strictly before end",
          [
            String(source.start.measureId),
            String(source.end.measureId),
          ]
        )
      );
    }
  }

  return diagnostics;
}

function validateInstrumentPolicies(
  request: FullScoreGenerationRequest
): readonly GenerationDiagnostic[] {
  const diagnostics: GenerationDiagnostic[] = [];
  const allowed = new Set(
    request.constraints.allowedInstrumentIds.map(String)
  );
  const forbidden = new Set(
    (request.constraints.forbiddenInstrumentIds ?? []).map(String)
  );

  for (const id of request.destination.instrumentIds) {
    const key = String(id);
    if (forbidden.has(key) || !allowed.has(key)) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_INSTRUMENT_NOT_ALLOWED,
          "error",
          "Destination instrument is not allowed by constraints",
          [key]
        )
      );
    }
  }

  for (const id of request.constraints.requiredInstrumentIds ?? []) {
    if (!request.destination.instrumentIds.map(String).includes(String(id))) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_CONSTRAINT_CONFLICT,
          "error",
          "Required instrument is missing from destination.instrumentIds",
          [String(id)]
        )
      );
    }
  }

  return diagnostics;
}

/**
 * Validate a generation request. Normalizes first (does not mutate input).
 */
export function validateGenerationRequest(
  input: FullScoreGenerationRequest,
  context: SerializableGenerationContext
): ValidateRequestResult {
  const diagnostics: GenerationDiagnostic[] = [];

  if (input.documentId !== context.documentId) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_SOURCE_SCOPE_INVALID,
        "error",
        "Request documentId does not match context documentId",
        [input.documentId, context.documentId]
      )
    );
  }

  if (input.expectedRevision !== context.currentRevision) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_REVISION_CONFLICT,
        "error",
        `expectedRevision ${input.expectedRevision} does not match current revision ${context.currentRevision}`,
        [String(input.expectedRevision), String(context.currentRevision)]
      )
    );
  }

  const normalized = normalizeGenerationRequest(input);
  diagnostics.push(...normalized.diagnostics);
  if (!normalized.ok || !normalized.request) {
    return {
      ok: false,
      diagnostics: sortGenerationDiagnostics(diagnostics),
    };
  }

  const request = normalized.request;
  diagnostics.push(...validateSource(request, context));
  diagnostics.push(...validateGenerationDestination(request.destination, context).diagnostics);
  diagnostics.push(...validateInstrumentPolicies(request));

  const sorted = sortGenerationDiagnostics(diagnostics);
  return {
    ok: sorted.every((d) => d.severity !== "error"),
    diagnostics: sorted,
  };
}
