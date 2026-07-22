/**
 * Phase 7.1 — Normalize export requests to frozen defaults.
 */

import { asExportRequestId } from "./identity";
import type { ScoreExportRequest } from "./types";

export function normalizeScoreExportRequest(
  request: ScoreExportRequest
): ScoreExportRequest {
  const scope =
    request.scope.type === "partSet"
      ? Object.freeze({
          type: "partSet" as const,
          partDefinitionIds: Object.freeze(
            [...request.scope.partDefinitionIds].sort((a, b) =>
              String(a).localeCompare(String(b))
            )
          ),
        })
      : Object.freeze({ ...request.scope });

  return Object.freeze({
    id: asExportRequestId(String(request.id)),
    documentId: request.documentId,
    expectedRevision: request.expectedRevision,
    format: request.format,
    scope,
    options: Object.freeze({
      pitchDisplay: request.options.pitchDisplay ?? "concert",
      includeHiddenStaves: request.options.includeHiddenStaves ?? false,
      includeGenerationProvenance: request.options.includeGenerationProvenance ?? false,
      midi: Object.freeze({
        interpretationMode:
          request.options.midi?.interpretationMode ?? "notationAccurate",
        trackPolicy: request.options.midi?.trackPolicy ?? "partDefinition",
        portableMappingProfileId: request.options.midi?.portableMappingProfileId,
        reservePercussionChannel:
          request.options.midi?.reservePercussionChannel ?? false,
      }),
      pdf: Object.freeze({
        layoutProfileId: request.options.pdf?.layoutProfileId,
        pageTemplateId: request.options.pdf?.pageTemplateId,
        embedFonts: request.options.pdf?.embedFonts ?? true,
        deterministicDate: request.options.pdf?.deterministicDate,
      }),
    }),
    destination: Object.freeze({ ...request.destination }),
  });
}
