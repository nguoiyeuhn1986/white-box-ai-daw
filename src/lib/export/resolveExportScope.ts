/**
 * Phase 7.1 — Resolve export scope to canonical instrument/staff/measure sets.
 */

import {
  buildDefaultPartDefinitions,
  resolvePartStaffSet,
  type PartCatalogDocument,
} from "@/lib/instrumentTopology/resolvePartDefinition";
import type { PartDefinition, PartDefinitionId } from "@/lib/instrumentTopology/partDefinitionTypes";
import type { InstrumentId, MeasureId, OrchestralScoreDocument, StaffId } from "@/types/orchestralScore";
import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  sortExportDiagnostics,
  type ExportDiagnostic,
} from "./diagnostics";
import type { ExportDocumentInput, ResolvedExportScope, ScoreExportRequest } from "./types";

export type ResolveExportScopeResult = {
  readonly scope: ResolvedExportScope | null;
  readonly diagnostics: readonly ExportDiagnostic[];
};

function orderedMeasures(document: OrchestralScoreDocument): MeasureId[] {
  return [...document.timeline.measures]
    .sort((a, b) => a.order - b.order || String(a.id).localeCompare(String(b.id)))
    .map((m) => m.id);
}

function partCatalog(document: OrchestralScoreDocument): PartCatalogDocument {
  return {
    instruments: document.instruments,
    staves: document.staves,
    instrumentDoublings: document.instrumentDoublings,
    partDefinitions: document.partDefinitions,
    layoutProfiles: document.layoutProfiles,
  };
}

function resolveParts(document: OrchestralScoreDocument): PartDefinition[] {
  const existing = document.partDefinitions ?? [];
  if (existing.length > 0) {
    return [...existing].sort(
      (a, b) => a.ordering - b.ordering || String(a.id).localeCompare(String(b.id))
    );
  }
  return buildDefaultPartDefinitions(partCatalog(document));
}

function findPart(
  parts: readonly PartDefinition[],
  partDefinitionId: PartDefinitionId
): PartDefinition | undefined {
  return parts.find((part) => String(part.id) === String(partDefinitionId));
}

function measureRangeIds(
  measureOrder: readonly MeasureId[],
  startMeasureId: MeasureId,
  endMeasureId: MeasureId
): MeasureId[] | null {
  const startIndex = measureOrder.findIndex((id) => String(id) === String(startMeasureId));
  const endIndex = measureOrder.findIndex((id) => String(id) === String(endMeasureId));
  if (startIndex < 0 || endIndex < 0) return null;
  const from = Math.min(startIndex, endIndex);
  const to = Math.max(startIndex, endIndex);
  return measureOrder.slice(from, to + 1);
}

function uniqueSortedIds<T extends string>(ids: readonly T[]): readonly T[] {
  return Object.freeze([...new Set(ids.map(String))].sort() as T[]);
}

export function resolveExportScope(input: {
  source: ExportDocumentInput;
  request: ScoreExportRequest;
}): ResolveExportScopeResult {
  const diagnostics: ExportDiagnostic[] = [];
  const document = input.source.document;
  const parts = resolveParts(document);
  const measureOrder = orderedMeasures(document);

  let surface: ResolvedExportScope["surface"] = "fullScore";
  let selectedParts: PartDefinition[] = parts;
  let measureIds: MeasureId[] = measureOrder;

  switch (input.request.scope.type) {
    case "fullScore":
      break;
    case "currentPart": {
      const part = findPart(parts, input.request.scope.partDefinitionId);
      if (!part) {
        diagnostics.push(
          exportDiagnostic(
            EXPORT_DIAGNOSTIC_CODES.EXPORT_PART_NOT_FOUND,
            "error",
            "Part definition not found for currentPart scope",
            [String(input.request.scope.partDefinitionId)]
          )
        );
        return { scope: null, diagnostics: sortExportDiagnostics(diagnostics) };
      }
      surface = "currentPart";
      selectedParts = [part];
      break;
    }
    case "partSet": {
      const resolved: PartDefinition[] = [];
      for (const partId of input.request.scope.partDefinitionIds) {
        const part = findPart(parts, partId);
        if (!part) {
          diagnostics.push(
            exportDiagnostic(
              EXPORT_DIAGNOSTIC_CODES.EXPORT_PART_NOT_FOUND,
              "error",
              "Part definition not found in partSet scope",
              [String(partId)]
            )
          );
          continue;
        }
        resolved.push(part);
      }
      if (!resolved.length) {
        return { scope: null, diagnostics: sortExportDiagnostics(diagnostics) };
      }
      selectedParts = resolved;
      surface = resolved.length === 1 ? "currentPart" : "fullScore";
      break;
    }
    case "measureRange": {
      const range = measureRangeIds(
        measureOrder,
        input.request.scope.startMeasureId,
        input.request.scope.endMeasureId
      );
      if (!range) {
        diagnostics.push(
          exportDiagnostic(
            EXPORT_DIAGNOSTIC_CODES.EXPORT_MEASURE_RANGE_INVALID,
            "error",
            "Measure range endpoints are invalid for the document timeline",
            [
              String(input.request.scope.startMeasureId),
              String(input.request.scope.endMeasureId),
            ]
          )
        );
        return { scope: null, diagnostics: sortExportDiagnostics(diagnostics) };
      }
      measureIds = range;
      if (input.request.scope.surface.type === "part") {
        const part = findPart(parts, input.request.scope.surface.partDefinitionId);
        if (!part) {
          diagnostics.push(
            exportDiagnostic(
              EXPORT_DIAGNOSTIC_CODES.EXPORT_PART_NOT_FOUND,
              "error",
              "Part definition not found for measureRange part surface",
              [String(input.request.scope.surface.partDefinitionId)]
            )
          );
          return { scope: null, diagnostics: sortExportDiagnostics(diagnostics) };
        }
        surface = "currentPart";
        selectedParts = [part];
      }
      break;
    }
    default:
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.EXPORT_SCOPE_INVALID,
          "error",
          "Unknown export scope type",
          []
        )
      );
      return { scope: null, diagnostics: sortExportDiagnostics(diagnostics) };
  }

  const instrumentIds = uniqueSortedIds(
    selectedParts.flatMap((part) => part.instrumentIds)
  );
  const staffIds = uniqueSortedIds(
    selectedParts.flatMap((part) =>
      resolvePartStaffSet({ part, staves: document.staves })
    )
  ) as StaffId[];

  const layoutProfileIds = uniqueSortedIds(
    selectedParts.map((part) => String(part.layoutProfileId))
  );

  const profiles = document.layoutProfiles ?? [];
  const enabledProfileIds = new Set(
    profiles.filter((profile) => profile.enabled).map((profile) => String(profile.id))
  );
  for (const profileId of layoutProfileIds) {
    if (!enabledProfileIds.has(profileId) && profiles.some((p) => String(p.id) === profileId)) {
      // referenced profile exists but may be disabled — still included as semantic reference
    }
  }

  if (!instrumentIds.length && input.request.scope.type !== "fullScore") {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.EXPORT_SCOPE_INVALID,
        "error",
        "Resolved export scope contains no instruments",
        []
      )
    );
    return { scope: null, diagnostics: sortExportDiagnostics(diagnostics) };
  }

  const fullScoreInstrumentIds =
    input.request.scope.type === "fullScore"
      ? uniqueSortedIds(document.instruments.map((inst) => inst.id))
      : instrumentIds;

  const scope: ResolvedExportScope = Object.freeze({
    requestScope: input.request.scope,
    surface,
    instrumentIds: fullScoreInstrumentIds as InstrumentId[],
    staffIds,
    partDefinitionIds: uniqueSortedIds(
      selectedParts.map((part) => part.id)
    ) as PartDefinitionId[],
    measureIds: uniqueSortedIds(measureIds) as MeasureId[],
    layoutProfileIds,
  });

  return { scope, diagnostics: sortExportDiagnostics(diagnostics) };
}
