/**
 * Phase 7.4 — PDF export test harness.
 */

import {
  asExportRequestId,
  buildCanonicalExportSnapshot,
  exportPdfFromSnapshot,
  normalizeScoreExportRequest,
  projectPdfEngravingExport,
  serializePdfBytes,
  type CanonicalExportSnapshot,
  type ScoreExportRequest,
} from "@/lib/export";
import {
  baseMusicXmlRequest,
  buildExportInput,
  buildSnapshot,
  note,
  tracksWith,
} from "@/lib/export/musicxml/__tests__/fixtures";
import {
  asLayoutProfileId,
  asPageTemplateId,
} from "@/types/orchestralScore";
import type { LayoutProfile, PageTemplate } from "@/lib/engravingLayoutEditing/types";

export const PDF_PROFILE_ID = asLayoutProfileId("profile-pdf-full");
export const PDF_TEMPLATE_A4 = asPageTemplateId("pt-pdf-a4");
export const PDF_TEMPLATE_LETTER = asPageTemplateId("pt-pdf-letter");
export const PDF_TEMPLATE_CUSTOM = asPageTemplateId("pt-pdf-custom");

export function basePdfRequest(
  overrides: Partial<ScoreExportRequest> = {}
): ScoreExportRequest {
  return normalizeScoreExportRequest({
    ...baseMusicXmlRequest(),
    id: asExportRequestId("export-req-74"),
    format: "pdf",
    options: {
      pitchDisplay: "concert",
      pdf: {
        layoutProfileId: String(PDF_PROFILE_ID),
        pageTemplateId: String(PDF_TEMPLATE_A4),
        embedFonts: true,
        deterministicDate: "20260101000000",
      },
    },
    ...overrides,
  });
}

export function defaultPdfLayoutProfiles(): LayoutProfile[] {
  return [
    Object.freeze({
      id: PDF_PROFILE_ID,
      kind: "fullScore",
      name: "PDF Full Score",
      target: { type: "fullScore" as const },
      pageTemplateId: PDF_TEMPLATE_A4,
      enabled: true,
    }),
  ];
}

export function pageTemplateA4(overrides: Partial<PageTemplate> = {}): PageTemplate {
  return Object.freeze({
    id: PDF_TEMPLATE_A4,
    name: "A4 Portrait",
    pageSize: "A4",
    orientation: "portrait",
    margins: Object.freeze({
      topMm: 15,
      rightMm: 15,
      bottomMm: 15,
      leftMm: 15,
      bindingMm: 0,
    }),
    mirrorMargins: false,
    headerFooterSlots: Object.freeze([
      Object.freeze({
        area: "firstPageHeader",
        text: "{{scoreTitle}}",
        alignment: "center",
        styleToken: "bold",
      }),
      Object.freeze({
        area: "firstPageFooter",
        text: "{{composer}} — Page {{pageNumber}}",
        alignment: "center",
        styleToken: "default",
      }),
    ]),
    firstPagePolicy: Object.freeze({ pageNumberingStart: 1, firstSystemOffsetMm: 8 }),
    ...overrides,
  });
}

export function pageTemplateLetter(): PageTemplate {
  return pageTemplateA4({
    id: PDF_TEMPLATE_LETTER,
    name: "Letter Portrait",
    pageSize: "Letter",
  });
}

export function pageTemplateLandscape(): PageTemplate {
  return pageTemplateA4({
    id: asPageTemplateId("pt-pdf-landscape"),
    name: "A4 Landscape",
    orientation: "landscape",
  });
}

export function pageTemplateCustom(): PageTemplate {
  return pageTemplateA4({
    id: PDF_TEMPLATE_CUSTOM,
    name: "Custom Size",
    pageSize: Object.freeze({ type: "custom", widthMm: 200, heightMm: 260 }),
  });
}

export function withPdfLayout(
  mutate?: (input: Parameters<typeof buildExportInput>[0] extends { mutate?: (i: infer I) => void } ? I : never) => void,
  template: PageTemplate = pageTemplateA4()
) {
  return (input: Parameters<typeof buildExportInput>[0] extends { mutate?: (i: infer I) => void } ? I : never) => {
    input.document.layoutProfiles = defaultPdfLayoutProfiles();
    input.document.pageTemplates = [template];
    mutate?.(input);
  };
}

export async function exportPdf(
  options: Parameters<typeof buildExportInput>[0] = {},
  request?: ScoreExportRequest
) {
  const source = buildExportInput({
    ...options,
    mutate: withPdfLayout(options.mutate),
  });
  const req = request ?? basePdfRequest();
  const built = buildCanonicalExportSnapshot({ source, request: req });
  const exported = await exportPdfFromSnapshot(built.snapshot!, req);
  return {
    source,
    snapshot: built.snapshot!,
    projection: exported.projection,
    bytes: exported.artifact?.bytes ?? new Uint8Array(),
    diagnostics: exported.diagnostics,
  };
}

export function projectPdf(
  options: Parameters<typeof buildExportInput>[0] = {},
  request?: ScoreExportRequest
) {
  const snapshot = buildSnapshot(
    { ...options, mutate: withPdfLayout(options.mutate) },
    request ?? basePdfRequest()
  );
  return projectPdfEngravingExport(snapshot, request ?? basePdfRequest());
}

export function serializePdfProjection(
  snapshot: CanonicalExportSnapshot,
  request: ScoreExportRequest = basePdfRequest()
) {
  const projected = projectPdfEngravingExport(snapshot, request);
  return serializePdfBytes(projected.projection!, {
    embedFonts: true,
    deterministicDate: "20260101000000",
  });
}

export { note, tracksWith, buildExportInput, buildSnapshot };
