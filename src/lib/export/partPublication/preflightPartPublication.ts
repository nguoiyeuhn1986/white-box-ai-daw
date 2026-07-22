/**
 * Phase 7.5 — Part publication preflight checks.
 */

import { isForceCombineRangeSafe } from "@/lib/engravingLayoutEditing/resolveMultimeasureRests";
import type { LayoutProfileId } from "@/types/orchestralScore";
import type { PartDefinitionId } from "@/lib/instrumentTopology/partDefinitionTypes";
import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  sortExportDiagnostics,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import type { CanonicalExportSnapshot } from "@/lib/export/types";
import { derivePartScopedSnapshot } from "./derivePartScopedSnapshot";
import { validatePartFilename } from "./filenamePolicy";
import { resolvePartPublicationProjection } from "./resolvePartPublicationProjection";
import type { PartPublicationPlannedItem } from "./types";

export function preflightPartPublicationItem(input: {
  snapshot: CanonicalExportSnapshot;
  partDefinitionId: PartDefinitionId;
  planned?: PartPublicationPlannedItem;
  tracks?: import("@/types/music").Tracks;
  pitchDisplayOverride?: "written" | "concert";
}): readonly ExportDiagnostic[] {
  const diagnostics: ExportDiagnostic[] = [];
  const derived = derivePartScopedSnapshot({
    snapshot: input.snapshot,
    partDefinitionId: input.partDefinitionId,
  });
  diagnostics.push(...derived.diagnostics);
  if (!derived.scoped) {
    return sortExportDiagnostics(diagnostics);
  }

  const resolved = resolvePartPublicationProjection({
    snapshot: input.snapshot,
    partDefinitionId: input.partDefinitionId,
    tracks: input.tracks,
    pitchDisplayOverride: input.pitchDisplayOverride,
  });
  diagnostics.push(...resolved.diagnostics);

  if (input.planned) {
    for (const filename of Object.values(input.planned.filenames)) {
      if (!filename) continue;
      diagnostics.push(
        ...validatePartFilename(filename, [String(input.partDefinitionId)])
      );
    }
  }

  const part = derived.scoped.parts[0]!;
  const mmrGroups = resolved.projection?.multimeasureRestGroups ?? [];
  for (const group of mmrGroups) {
    const safety = isForceCombineRangeSafe({
      state: {
        timeline: {
          measures: derived.scoped.measures.map((measure) => ({
            id: measure.id,
            order: measure.order,
            implicit: measure.implicit,
            timeSignature: measure.timeSignature,
          })),
        },
        engravingDirectives: derived.scoped.engravingDirectives.engravingDirectives,
        layoutProfiles: derived.scoped.engravingDirectives.layoutProfiles,
        noteRouting: derived.scoped.notation.noteRouting,
        scoreEvents: derived.scoped.scoreEvents,
        scoreTopology: {
          instruments: derived.scoped.instruments.map((instrument) => ({
            id: instrument.id,
            family: instrument.family,
          })),
          staves: derived.scoped.orchestralSemantics.staves.map((staff) => ({
            id: staff.id,
            instrumentId: staff.instrumentId,
            staffIndex: staff.staffIndex,
          })),
          instrumentChanges: derived.scoped.orchestralSemantics.instrumentChanges,
        },
      },
      layoutProfileId: part.layoutProfileId as LayoutProfileId,
      startMeasureId: group.startMeasureId,
      endMeasureId: group.endMeasureId,
    });
    if (!safety.safe) {
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.PUBLICATION_MMR_BARRIER_UNRESOLVED,
          "error",
          "Multimeasure-rest group crosses an unresolved barrier",
          [
            String(part.id),
            String(group.startMeasureId),
            String(group.endMeasureId),
            ...safety.reasons,
          ]
        )
      );
    }
  }

  if (
    diagnostics.some(
      (entry) =>
        entry.code === EXPORT_DIAGNOSTIC_CODES.PDF_PAGE_OVERFLOW ||
        entry.code === EXPORT_DIAGNOSTIC_CODES.PUBLICATION_UNSAFE_PAGE_TURN
    )
  ) {
    return sortExportDiagnostics(diagnostics);
  }

  return sortExportDiagnostics(diagnostics);
}

export function preflightPartPublicationBatch(input: {
  snapshot: CanonicalExportSnapshot;
  items: readonly PartPublicationPlannedItem[];
  tracks?: import("@/types/music").Tracks;
}): readonly ExportDiagnostic[] {
  const diagnostics: ExportDiagnostic[] = [];
  for (const item of input.items) {
    diagnostics.push(
      ...preflightPartPublicationItem({
        snapshot: input.snapshot,
        partDefinitionId: item.partDefinitionId,
        planned: item,
        tracks: input.tracks,
      })
    );
  }
  return sortExportDiagnostics(diagnostics);
}
