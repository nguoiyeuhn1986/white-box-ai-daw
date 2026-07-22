/**
 * Phase 7.6 — Publication preflight test harness.
 */

import {
  buildCanonicalExportSnapshot,
  normalizeScoreExportRequest,
  runPublicationPreflight,
  type CanonicalExportSnapshot,
  type PublicationPreflightReport,
  type ScoreExportRequest,
} from "@/lib/export";
import {
  baseMusicXmlRequest,
  buildExportInput,
  note,
  tracksWith,
} from "@/lib/export/musicxml/__tests__/fixtures";
import {
  basePdfRequest,
  pageTemplateA4,
  PDF_PROFILE_ID,
  PDF_TEMPLATE_A4,
  withPdfLayout,
} from "@/lib/export/pdf/__tests__/fixtures";
import {
  buildPublicationSource,
  partIdForTemplate,
  withPublicationOrchestra,
} from "@/lib/export/partPublication/__tests__/fixtures";
import { asCueDirectiveId } from "@/lib/instrumentTopology/cueDirectiveTypes";
import { asCanonicalInstrumentId } from "@/lib/instrumentTopology/types";
import { asInstrumentChangeEventId } from "@/lib/instrumentTopology/doublingChangeTypes";
import {
  asLayoutProfileId,
  asPageTemplateId,
  type OrchestralScoreDocument,
} from "@/types/orchestralScore";
import type { LayoutProfile } from "@/lib/engravingLayoutEditing/types";
import { asHairpinId } from "@/types/expressiveMarks";
import { asPedalSpanId, asOttavaSpanId } from "@/types/performanceMarks";

export const PREFLIGHT_DOC_ID = "phase76-preflight";

export function basePreflightRequest(
  overrides: Partial<ScoreExportRequest> = {}
): ScoreExportRequest {
  return basePdfRequest({
    id: overrides.id,
    documentId: PREFLIGHT_DOC_ID,
    ...overrides,
  });
}

export function buildPreflightSnapshot(
  options: Parameters<typeof buildExportInput>[0] = {},
  request?: ScoreExportRequest
): CanonicalExportSnapshot {
  const source = buildExportInput({
    documentId: PREFLIGHT_DOC_ID,
    ...options,
    mutate: (input) => {
      withPdfLayout()(input as never);
      options.mutate?.(input);
    },
  });
  const built = buildCanonicalExportSnapshot({
    source,
    request:
      request ??
      basePreflightRequest({
        documentId: PREFLIGHT_DOC_ID,
      }),
  });
  if (!built.snapshot) {
    throw new Error(
      built.diagnostics.map((diagnostic) => diagnostic.message).join("; ")
    );
  }
  return built.snapshot;
}

export function buildPartPreflightSnapshot(
  templateKey: string,
  options: Parameters<typeof buildExportInput>[0] = {}
): CanonicalExportSnapshot {
  const source = buildPublicationSource({
    documentId: PREFLIGHT_DOC_ID,
    ...options,
  });
  const partId = partIdForTemplate(source.document, templateKey);
  const built = buildCanonicalExportSnapshot({
    source,
    request: basePreflightRequest({
      documentId: PREFLIGHT_DOC_ID,
      scope: { type: "currentPart", partDefinitionId: partId },
      options: {
        pitchDisplay: "written",
        pdf: {
          layoutProfileId: `part-layout:${String(
            source.document.instruments.find((i) => i.templateKey === templateKey)!.id
          )}`,
          pageTemplateId: String(PDF_TEMPLATE_A4),
        },
      },
    }),
  });
  if (!built.snapshot) {
    throw new Error(
      built.diagnostics.map((diagnostic) => diagnostic.message).join("; ")
    );
  }
  return built.snapshot;
}

export function runPreflight(
  options: Parameters<typeof buildExportInput>[0] = {},
  request?: ScoreExportRequest
): PublicationPreflightReport {
  const snapshot = buildPreflightSnapshot(options, request);
  return runPublicationPreflight({
    snapshot,
    request:
      request ??
      basePreflightRequest({
        documentId: PREFLIGHT_DOC_ID,
      }),
  });
}

export function runPartPreflight(
  templateKey: string,
  options: Parameters<typeof buildExportInput>[0] = {},
  policy?: import("@/lib/export/publicationPreflight").PublicationPreflightPolicy
): PublicationPreflightReport {
  const source = buildPublicationSource({
    documentId: PREFLIGHT_DOC_ID,
    ...options,
  });
  const partId = partIdForTemplate(source.document, templateKey);
  const request = basePreflightRequest({
    documentId: PREFLIGHT_DOC_ID,
    scope: { type: "currentPart", partDefinitionId: partId },
    options: {
      pitchDisplay: "written",
      pdf: {
        layoutProfileId: `part-layout:${String(
          source.document.instruments.find((i) => i.templateKey === templateKey)!.id
        )}`,
        pageTemplateId: String(PDF_TEMPLATE_A4),
      },
    },
  });
  const scoped = buildCanonicalExportSnapshot({ source, request });
  return runPublicationPreflight({
    snapshot: scoped.snapshot!,
    request,
    policy,
    tracks: source.tracks,
  });
}

export function compactPartPageMutate(input: { document: OrchestralScoreDocument }) {
  input.document.pageTemplates = [
    pageTemplateA4({
      pageSize: Object.freeze({ type: "custom", widthMm: 120, heightMm: 100 }),
    }),
  ];
}

export function withOrchestraLayout(
  mutate?: (input: { document: OrchestralScoreDocument }) => void
) {
  return (input: { document: OrchestralScoreDocument }) => {
    withPublicationOrchestra(mutate as never)(input as never);
  };
}

export {
  note,
  tracksWith,
  buildExportInput,
  pageTemplateA4,
  PDF_PROFILE_ID,
  PDF_TEMPLATE_A4,
  asCueDirectiveId,
  asCanonicalInstrumentId,
  asInstrumentChangeEventId,
  asLayoutProfileId,
  asPageTemplateId,
  asHairpinId,
  asPedalSpanId,
  asOttavaSpanId,
  partIdForTemplate,
  buildPublicationSource,
};
