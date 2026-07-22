/**
 * Phase 7.5 — Project part publication output requests.
 */

import { asExportRequestId } from "@/lib/export/identity";
import { normalizeScoreExportRequest } from "@/lib/export/normalizeScoreExportRequest";
import type {
  CanonicalExportSnapshot,
  ScoreExportRequest,
} from "@/lib/export/types";
import { derivePartScopedSnapshot } from "./derivePartScopedSnapshot";
import type { PartPublicationPlannedItem } from "./types";

export function buildPartScoreExportRequest(input: {
  snapshot: CanonicalExportSnapshot;
  item: PartPublicationPlannedItem;
  format: "pdf" | "musicxml";
  pitchDisplay: "written" | "concert";
}): ScoreExportRequest | null {
  const derived = derivePartScopedSnapshot({
    snapshot: input.snapshot,
    partDefinitionId: input.item.partDefinitionId,
  });
  if (!derived.scoped) return null;

  const part = derived.scoped.parts[0]!;
  return normalizeScoreExportRequest({
    id: asExportRequestId(
      `part-pub:${String(input.snapshot.id)}:${String(part.id)}:${input.format}`
    ),
    documentId: input.snapshot.documentId,
    expectedRevision: input.snapshot.sourceRevision,
    format: input.format,
    scope: {
      type: "currentPart",
      partDefinitionId: part.id,
    },
    options: {
      pitchDisplay: input.pitchDisplay,
      includeHiddenStaves: false,
      pdf:
        input.format === "pdf"
          ? {
              layoutProfileId: String(part.layoutProfileId),
              pageTemplateId: derived.scoped.engravingDirectives.layoutProfiles.find(
                (profile) => String(profile.id) === String(part.layoutProfileId)
              )?.pageTemplateId
                ? String(
                    derived.scoped.engravingDirectives.layoutProfiles.find(
                      (profile) =>
                        String(profile.id) === String(part.layoutProfileId)
                    )!.pageTemplateId
                  )
                : undefined,
              embedFonts: true,
              deterministicDate: "20260101000000",
            }
          : undefined,
    },
    destination: {
      kind: "memory",
    },
  });
}

export function listDeterministicPartExportRequests(input: {
  snapshot: CanonicalExportSnapshot;
  items: readonly PartPublicationPlannedItem[];
  format: "pdf" | "musicxml" | "both";
  pitchDisplay?: "written" | "concert";
}): readonly ScoreExportRequest[] {
  const requests: ScoreExportRequest[] = [];
  for (const item of [...input.items].sort((a, b) => {
    if (a.ordering !== b.ordering) return a.ordering - b.ordering;
    return String(a.partDefinitionId).localeCompare(String(b.partDefinitionId));
  })) {
    const pitchDisplay = input.pitchDisplay ?? "written";
    if (input.format === "pdf" || input.format === "both") {
      const request = buildPartScoreExportRequest({
        snapshot: input.snapshot,
        item,
        format: "pdf",
        pitchDisplay,
      });
      if (request) requests.push(request);
    }
    if (input.format === "musicxml" || input.format === "both") {
      const request = buildPartScoreExportRequest({
        snapshot: input.snapshot,
        item,
        format: "musicxml",
        pitchDisplay,
      });
      if (request) requests.push(request);
    }
  }
  return Object.freeze(requests);
}
