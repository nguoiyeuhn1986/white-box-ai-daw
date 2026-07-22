/**
 * Phase 7.5 — Normalize part publication requests.
 */

import type { PartDefinitionId } from "@/lib/instrumentTopology/partDefinitionTypes";
import { asPartPublicationRequestId } from "./identity";
import type { PartPublicationRequest } from "./types";

export function normalizePartPublicationRequest(
  request: PartPublicationRequest
): PartPublicationRequest {
  return Object.freeze({
    id: asPartPublicationRequestId(String(request.id)),
    exportSnapshotId: request.exportSnapshotId,
    partDefinitionIds: Object.freeze(
      [...request.partDefinitionIds].sort((a, b) =>
        String(a).localeCompare(String(b))
      ) as PartDefinitionId[]
    ),
    format: request.format,
    filenamePolicy: Object.freeze({
      movementLabel: request.filenamePolicy.movementLabel,
      includeMovement: request.filenamePolicy.includeMovement ?? true,
      includeWorkTitle: request.filenamePolicy.includeWorkTitle ?? true,
      maxFilenameLength: request.filenamePolicy.maxFilenameLength ?? 120,
      unicodeNormalization: request.filenamePolicy.unicodeNormalization ?? "NFC",
      duplicateResolution: request.filenamePolicy.duplicateResolution ?? "suffix",
    }),
    preflightPolicy: Object.freeze({
      batchFailureMode: request.preflightPolicy.batchFailureMode ?? "strict",
      maxConcurrency: Math.max(
        1,
        Math.min(8, request.preflightPolicy.maxConcurrency ?? 4)
      ),
    }),
  });
}
