/**
 * Phase 7.5 — Build deterministic part publication plans.
 */

import type { PartDefinitionId } from "@/lib/instrumentTopology/partDefinitionTypes";
import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  sortExportDiagnostics,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import type { CanonicalExportSnapshot } from "@/lib/export/types";
import {
  buildPartFilename,
  resolveDuplicateFilenames,
  validatePartFilename,
} from "./filenamePolicy";
import { normalizePartPublicationRequest } from "./normalizePartPublicationRequest";
import type { PartPublicationPlan, PartPublicationRequest } from "./types";

export function buildPartPublicationPlan(input: {
  snapshot: CanonicalExportSnapshot;
  request: PartPublicationRequest;
}): PartPublicationPlan {
  const diagnostics: ExportDiagnostic[] = [];
  const request = normalizePartPublicationRequest(input.request);

  if (String(input.snapshot.id) !== String(request.exportSnapshotId)) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PUBLICATION_SNAPSHOT_MISMATCH,
        "error",
        "Publication request exportSnapshotId does not match snapshot",
        [String(request.exportSnapshotId), String(input.snapshot.id)]
      )
    );
    return {
      requestId: request.id,
      exportSnapshotId: request.exportSnapshotId,
      items: Object.freeze([]),
      diagnostics: sortExportDiagnostics(diagnostics),
    };
  }

  const partsById = new Map(
    input.snapshot.parts.map((part) => [String(part.id), part] as const)
  );

  const orderedPartIds = [...request.partDefinitionIds].sort((a, b) => {
    const left = partsById.get(String(a));
    const right = partsById.get(String(b));
    if (!left || !right) {
      return String(a).localeCompare(String(b));
    }
    if (left.ordering !== right.ordering) return left.ordering - right.ordering;
    return String(left.id).localeCompare(String(right.id));
  });

  const filenameEntries: { partDefinitionId: string; filename: string }[] = [];
  const planned = [];

  for (const partDefinitionId of orderedPartIds) {
    const part = partsById.get(String(partDefinitionId));
    if (!part) {
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.PUBLICATION_PART_NOT_FOUND,
          "error",
          "Requested part definition is not present in export snapshot",
          [String(partDefinitionId)]
        )
      );
      continue;
    }

    const filenames: { pdf?: string; musicxml?: string } = {};
    if (request.format === "pdf" || request.format === "both") {
      const filename = buildPartFilename({
        workTitle: input.snapshot.metadata.title,
        partName: part.name,
        format: "pdf",
        policy: request.filenamePolicy,
      });
      filenames.pdf = filename;
      filenameEntries.push({
        partDefinitionId: String(part.id),
        filename,
      });
      diagnostics.push(
        ...validatePartFilename(filename, [String(part.id), "pdf"])
      );
    }
    if (request.format === "musicxml" || request.format === "both") {
      const filename = buildPartFilename({
        workTitle: input.snapshot.metadata.title,
        partName: part.name,
        format: "musicxml",
        policy: request.filenamePolicy,
      });
      filenames.musicxml = filename;
      filenameEntries.push({
        partDefinitionId: String(part.id),
        filename,
      });
      diagnostics.push(
        ...validatePartFilename(filename, [String(part.id), "musicxml"])
      );
    }

    planned.push(
      Object.freeze({
        partDefinitionId: part.id as PartDefinitionId,
        ordering: part.ordering,
        partName: part.name,
        shortName: part.shortName ?? part.name,
        filenames: Object.freeze(filenames),
      })
    );
  }

  const duplicateResolution = resolveDuplicateFilenames({
    filenames: filenameEntries,
    policy: request.filenamePolicy,
  });
  diagnostics.push(...duplicateResolution.diagnostics);

  const items = planned.map((item) => {
    const resolved = duplicateResolution.resolved.get(String(item.partDefinitionId));
    if (!resolved) return item;
    const extension = resolved.includes(".")
      ? resolved.slice(resolved.lastIndexOf("."))
      : "";
    const stem = resolved.slice(0, resolved.length - extension.length);
    return Object.freeze({
      ...item,
      filenames: Object.freeze({
        pdf:
          item.filenames.pdf !== undefined
            ? `${stem}.pdf`
            : undefined,
        musicxml:
          item.filenames.musicxml !== undefined
            ? `${stem}.musicxml`
            : undefined,
      }),
    });
  });

  return {
    requestId: request.id,
    exportSnapshotId: request.exportSnapshotId,
    items: Object.freeze(items),
    diagnostics: sortExportDiagnostics(diagnostics),
  };
}
