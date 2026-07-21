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
    }),
    destination: Object.freeze({ ...request.destination }),
  });
}
