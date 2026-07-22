/**
 * Phase 7.9 — Export surface gate test harness.
 */

import {
  asExportRequestId,
  asPublicationPackageRequestId,
  buildCanonicalExportSnapshot,
  normalizeScoreExportRequest,
  type ExportDocumentInput,
  type ScoreExportRequest,
} from "@/lib/export";
import {
  baseMusicXmlRequest,
  buildExportInput,
  note,
  tracksWith,
} from "@/lib/export/musicxml/__tests__/fixtures";
import { basePdfRequest } from "@/lib/export/pdf/__tests__/fixtures";
import { baseMidiRequest } from "@/lib/export/midi/__tests__/fixtures";
import {
  basePackageRequest,
  buildPackageSnapshot,
} from "@/lib/export/publicationPackage/__tests__/fixtures";
import {
  partIdForTemplate,
  withPublicationOrchestra,
} from "@/lib/export/partPublication/__tests__/fixtures";
import { withPdfLayout } from "@/lib/export/pdf/__tests__/fixtures";
import { buildExportDocumentInput } from "@/lib/exportCenter/buildExportDocumentInput";
import type { PartDefinitionId } from "@/lib/instrumentTopology/partDefinitionTypes";

export const SURFACE_DOC_ID = "phase79-export-surface";

export function buildSurfaceSource(
  options: Parameters<typeof buildExportInput>[0] = {}
): ExportDocumentInput {
  const draft = buildExportInput({
    documentId: SURFACE_DOC_ID,
    tracks: tracksWith(
      note({
        id: "s79-n1",
        pitch: "C4",
        time: 0,
        instrument: "violin1",
        track: "strings",
      })
    ),
    mutate: (input) => {
      withPublicationOrchestra()(input);
      withPdfLayout()(input as never);
      options.mutate?.(input);
    },
    ...options,
  });
  return buildExportDocumentInput({
    document: draft.document,
    tracks: draft.tracks,
    scoreEvents: draft.scoreEvents,
    scoreRevision: draft.scoreRevision,
    timeSignature: draft.timeSignature,
    globalTempo: draft.globalTempo,
    globalKey: draft.globalKey,
  });
}

export function surfaceRequest(
  overrides: Partial<ScoreExportRequest> = {}
): ScoreExportRequest {
  return normalizeScoreExportRequest({
    id: asExportRequestId("export-req-79"),
    documentId: SURFACE_DOC_ID,
    expectedRevision: 1,
    format: "musicxml",
    scope: { type: "fullScore" },
    options: { pitchDisplay: "written" },
    destination: { kind: "memory" },
    ...overrides,
  });
}

export function pdfSurfaceRequest(
  overrides: Partial<ScoreExportRequest> = {}
): ScoreExportRequest {
  return basePdfRequest({
    documentId: SURFACE_DOC_ID,
    destination: { kind: "memory" },
    ...overrides,
  });
}

export function midiSurfaceRequest(
  overrides: Partial<ScoreExportRequest> = {}
): ScoreExportRequest {
  return baseMidiRequest({
    documentId: SURFACE_DOC_ID,
    destination: { kind: "memory" },
    ...overrides,
  });
}

export function compressedSurfaceRequest(): ScoreExportRequest {
  return surfaceRequest({ format: "compressedMusicxml" });
}

export function partSetRequest(partIds: readonly PartDefinitionId[]): ScoreExportRequest {
  return pdfSurfaceRequest({
    scope: { type: "partSet", partDefinitionIds: partIds },
  });
}

export function currentPartRequest(partId: PartDefinitionId): ScoreExportRequest {
  return pdfSurfaceRequest({
    scope: { type: "currentPart", partDefinitionId: partId },
  });
}

export function rangeRequest(source: ExportDocumentInput): ScoreExportRequest {
  const measureIds = [...source.document.timeline.measures]
    .sort((a, b) => a.order - b.order)
    .map((measure) => measure.id);
  const start = measureIds[0]!;
  const end = measureIds[Math.min(1, measureIds.length - 1)]!;
  return pdfSurfaceRequest({
    scope: {
      type: "measureRange",
      startMeasureId: start,
      endMeasureId: end,
      surface: { type: "fullScore" },
    },
  });
}

export function publicationBundleForSnapshot(
  snapshotId: import("@/lib/export/identity").ExportSnapshotId
) {
  return basePackageRequest({
    exportSnapshotId: snapshotId,
    includeFullScorePdf: true,
    includeMusicXml: true,
    includeMidi: true,
    includePreflightReport: true,
    id: asPublicationPackageRequestId("pub-pkg-req-79"),
  });
}

export function violinPartId(source: ExportDocumentInput): PartDefinitionId {
  return partIdForTemplate(source.document, "violin1");
}

export function buildSurfaceSnapshot(request: ScoreExportRequest = surfaceRequest()) {
  const source = buildSurfaceSource();
  return buildCanonicalExportSnapshot({ source, request });
}

export { buildPackageSnapshot };
