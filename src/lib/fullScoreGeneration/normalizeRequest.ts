/**
 * Phase 5.1 — Request normalization (deterministic, pure, non-mutating).
 */

import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import type { InstrumentId, NoteId, TrackId } from "@/types/orchestralScore";
import {
  GENERATION_DIAGNOSTIC_CODES,
  generationDiagnostic,
  sortGenerationDiagnostics,
} from "./diagnostics";
import { normalizeGenerationConstraints } from "./normalizeConstraints";
import type {
  FullScoreGenerationRequest,
  GenerationDestinationScope,
  GenerationSourceScope,
  NormalizeRequestResult,
} from "./types";

function cloneRational(r: { numerator: number; denominator: number }) {
  return normalizeRational({
    numerator: r.numerator,
    denominator: r.denominator,
  });
}

function normalizeSource(source: GenerationSourceScope): GenerationSourceScope {
  if (source.type === "selectedNotes") {
    return Object.freeze({
      type: "selectedNotes" as const,
      noteIds: Object.freeze(
        [...new Set(source.noteIds.map(String))]
          .sort()
          .map((id) => id as NoteId)
      ),
    });
  }
  if (source.type === "measureRange") {
    return Object.freeze({
      type: "measureRange" as const,
      startMeasureId: source.startMeasureId,
      endMeasureId: source.endMeasureId,
      instrumentIds: source.instrumentIds
        ? Object.freeze(
            [...new Set(source.instrumentIds.map(String))]
              .sort()
              .map((id) => id as InstrumentId)
          )
        : undefined,
    });
  }
  return Object.freeze({
    type: "trackRange" as const,
    trackIds: Object.freeze(
      [...new Set(source.trackIds.map(String))]
        .sort()
        .map((id) => id as TrackId)
    ),
    start: Object.freeze({
      measureId: source.start.measureId,
      position: cloneRational(source.start.position),
    }),
    end: Object.freeze({
      measureId: source.end.measureId,
      position: cloneRational(source.end.position),
    }),
  });
}

function normalizeDestination(
  destination: GenerationDestinationScope
): GenerationDestinationScope {
  return Object.freeze({
    instrumentIds: Object.freeze(
      [...new Set(destination.instrumentIds.map(String))]
        .sort()
        .map((id) => id as InstrumentId)
    ),
    start: Object.freeze({
      measureId: destination.start.measureId,
      position: cloneRational(destination.start.position),
    }),
    end: Object.freeze({
      measureId: destination.end.measureId,
      position: cloneRational(destination.end.position),
    }),
    existingContentPolicy: "requireEmpty",
  });
}

/**
 * Normalize a generation request without mutating the input object.
 */
export function normalizeGenerationRequest(
  input: FullScoreGenerationRequest
): NormalizeRequestResult {
  const diagnostics = [];

  if (input.strategy.determinism !== "strict") {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_FEATURE_UNSUPPORTED,
        "error",
        "Only strategy.determinism strict is supported",
        [String(input.strategy.determinism)]
      )
    );
  }

  if (typeof input.seed !== "string" || input.seed.length === 0) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_SOURCE_SCOPE_INVALID,
        "error",
        "Generation seed must be a non-empty string",
        []
      )
    );
  }

  const constraintsResult = normalizeGenerationConstraints(input.constraints);
  diagnostics.push(...constraintsResult.diagnostics);

  if (!constraintsResult.ok || !constraintsResult.constraints) {
    return {
      ok: false,
      request: null,
      diagnostics: sortGenerationDiagnostics(diagnostics),
    };
  }

  const request: FullScoreGenerationRequest = Object.freeze({
    id: input.id,
    documentId: input.documentId,
    expectedRevision: input.expectedRevision,
    source: normalizeSource(input.source),
    destination: normalizeDestination(input.destination),
    objective: input.objective,
    constraints: constraintsResult.constraints,
    strategy: Object.freeze({
      styleProfileId: input.strategy.styleProfileId,
      textureProfile: input.strategy.textureProfile,
      determinism: "strict" as const,
    }),
    seed: input.seed,
    options: Object.freeze({
      allowRepairProposals: Boolean(input.options.allowRepairProposals),
      previewOnly: Boolean(input.options.previewOnly),
    }),
  });

  return {
    ok: diagnostics.every((d) => d.severity !== "error"),
    request,
    diagnostics: sortGenerationDiagnostics(diagnostics),
  };
}
