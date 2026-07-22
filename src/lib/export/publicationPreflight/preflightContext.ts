/**
 * Phase 7.6 — Preflight analysis context from PDF projection.
 */

import { projectPdfEngravingExport } from "@/lib/export/pdf";
import type { CanonicalExportSnapshot, ScoreExportRequest } from "@/lib/export/types";
import type { PdfEngravingProjection, PdfPageProjection } from "@/lib/export/pdf/types";
import { resolveExportLayout } from "@/lib/export/pdf/resolveExportLayout";
import { mmToPoints } from "@/lib/export/pdf/units";

export type PreflightLayoutContext = {
  readonly snapshot: CanonicalExportSnapshot;
  readonly request: ScoreExportRequest;
  readonly projection: PdfEngravingProjection | null;
  readonly pages: readonly PdfPageProjection[];
  readonly surface: "fullScore" | "currentPart";
  readonly staffCount: number;
  readonly contentBottomPoints: (page: PdfPageProjection) => number;
  readonly contentTopPoints: (page: PdfPageProjection) => number;
  readonly contentRightPoints: (page: PdfPageProjection) => number;
  readonly contentLeftPoints: (page: PdfPageProjection) => number;
};

function visibleStaffCount(snapshot: CanonicalExportSnapshot): number {
  const visibleInstruments = new Set(
    snapshot.instruments.filter((inst) => inst.visible).map((inst) => String(inst.id))
  );
  const staves = snapshot.orchestralSemantics.staves.filter((staff) =>
    visibleInstruments.has(String(staff.instrumentId))
  );
  return Math.max(1, staves.length || snapshot.instruments.length || 1);
}

export function buildPreflightLayoutContext(input: {
  snapshot: CanonicalExportSnapshot;
  request: ScoreExportRequest;
}): PreflightLayoutContext {
  const projected = projectPdfEngravingExport(input.snapshot, input.request);
  const projection = projected.projection;
  const pages = projection?.pages ?? [];
  const surface =
    input.snapshot.scope.surface === "currentPart" ? "currentPart" : "fullScore";

  return {
    snapshot: input.snapshot,
    request: input.request,
    projection,
    pages,
    surface,
    staffCount: visibleStaffCount(input.snapshot),
    contentBottomPoints: (page) =>
      page.heightPoints - mmToPoints(page.contentArea.bottomMm),
    contentTopPoints: (page) => mmToPoints(page.contentArea.topMm),
    contentRightPoints: (page) =>
      mmToPoints(page.contentArea.leftMm + page.contentArea.widthMm),
    contentLeftPoints: (page) => mmToPoints(page.contentArea.leftMm),
  };
}

export function measureBeatBounds(snapshot: CanonicalExportSnapshot): Map<string, number> {
  const map = new Map<string, number>();
  let beat = 0;
  for (const measure of snapshot.measures) {
    map.set(String(measure.id), beat);
    const ts = measure.timeSignature ?? { numerator: 4, denominator: 4 };
    beat += (ts.numerator / ts.denominator) * 4;
  }
  return map;
}

export function pageMeasureBeatRanges(
  pages: readonly PdfPageProjection[],
  snapshot: CanonicalExportSnapshot
): { pageNumber: number; startBeat: number; endBeat: number; measureIds: string[] }[] {
  const measureStarts = measureBeatBounds(snapshot);
  const measureBeats = snapshot.measures.map((measure) => {
    const ts = measure.timeSignature ?? { numerator: 4, denominator: 4 };
    return (ts.numerator / ts.denominator) * 4;
  });
  const measureEndBeat = (measureId: string): number => {
    const index = snapshot.measures.findIndex(
      (measure) => String(measure.id) === measureId
    );
    if (index < 0) return 0;
    const start = measureStarts.get(measureId) ?? 0;
    return start + (measureBeats[index] ?? 4);
  };

  return pages.map((page) => {
    const measureIds = page.systems.flatMap((system) => [...system.measureIds]);
    const starts = measureIds.map((id) => measureStarts.get(id) ?? 0);
    const ends = measureIds.map((id) => measureEndBeat(id));
    return {
      pageNumber: page.pageNumber,
      startBeat: starts.length ? Math.min(...starts) : 0,
      endBeat: ends.length ? Math.max(...ends) : 0,
      measureIds,
    };
  });
}

export function resolveLayoutForPreflight(input: {
  snapshot: CanonicalExportSnapshot;
  request: ScoreExportRequest;
}) {
  return resolveExportLayout(input);
}
