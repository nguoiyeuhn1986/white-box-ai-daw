/**
 * Phase 7.4 — Project canonical export snapshots into PDF engraving projections.
 */

import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  sortExportDiagnostics,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import type {
  CanonicalExportSnapshot,
  ExportProjectionResult,
  ScoreExportRequest,
} from "@/lib/export/types";
import { buildPageDrawingCommands } from "./buildEngravingCommands";
import { collectFontRequirements, preflightPdfFonts } from "./fontResolver";
import {
  packSystemsIntoPdfPages,
  resolveExportLayout,
} from "./resolveExportLayout";
import type { PdfEngravingProjection, PdfPageProjection, VectorDrawingCommand } from "./types";

function visibleStaffCount(snapshot: CanonicalExportSnapshot): number {
  const visibleInstruments = new Set(
    snapshot.instruments.filter((inst) => inst.visible).map((inst) => String(inst.id))
  );
  const staves = snapshot.orchestralSemantics.staves.filter((staff) =>
    visibleInstruments.has(String(staff.instrumentId))
  );
  return Math.max(1, staves.length || snapshot.instruments.length || 1);
}

export function projectPdfEngravingExport(
  snapshot: CanonicalExportSnapshot,
  request: ScoreExportRequest
): ExportProjectionResult<PdfEngravingProjection> {
  const diagnostics: ExportDiagnostic[] = [];
  const layout = resolveExportLayout({ snapshot, request });
  diagnostics.push(...layout.diagnostics);

  if (!layout.layoutProfileId || !layout.pageTemplate || !layout.resolvedTemplate) {
    return {
      projection: null,
      diagnostics: sortExportDiagnostics(diagnostics),
    };
  }

  const staffCount = visibleStaffCount(snapshot);
  const packed = packSystemsIntoPdfPages({
    snapshot,
    template: layout.pageTemplate,
    resolvedTemplate: layout.resolvedTemplate,
    materializedMeasures: layout.materializedMeasures,
    staffCount,
  });
  diagnostics.push(...packed.diagnostics);

  const pitchDisplay = request.options.pitchDisplay ?? "concert";
  const pages: PdfPageProjection[] = packed.pages.map((page) => {
    const built = buildPageDrawingCommands({
      snapshot,
      page,
      pitchDisplay,
      staffCount,
      diagnostics,
    });
    return Object.freeze({
      ...page,
      drawingCommands: Object.freeze(built.commands) as readonly VectorDrawingCommand[],
      semanticReferences: Object.freeze(built.semanticReferences),
    });
  });

  const fontFamilies = pages
    .flatMap((page) => page.drawingCommands)
    .flatMap((cmd) => {
      if (cmd.kind === "text" || cmd.kind === "glyph") return [cmd.fontFamily];
      return [];
    });
  const fontRequirements = collectFontRequirements(fontFamilies);
  diagnostics.push(...preflightPdfFonts({ requirements: fontRequirements }));

  const projection: PdfEngravingProjection = Object.freeze({
    snapshotId: snapshot.id,
    layoutProfileId: layout.layoutProfileId,
    pageTemplate: layout.resolvedTemplate,
    pitchDisplay,
    pageCount: pages.length,
    pages: Object.freeze(pages),
    fontRequirements: Object.freeze(fontRequirements),
    metadata: Object.freeze({
      title: snapshot.metadata.title,
      composer: snapshot.metadata.composer,
      subtitle: undefined,
      partName: snapshot.parts[0]?.name,
    }),
    diagnostics: Object.freeze(sortExportDiagnostics(diagnostics)),
  });

  return {
    projection,
    diagnostics: sortExportDiagnostics(diagnostics),
  };
}

export const pdfEngravingExportProjector = {
  project: projectPdfEngravingExport,
};
