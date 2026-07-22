/**
 * Phase 7.4 — Resolve export layout profile and page template from snapshot.
 */

import type { LayoutProfileId } from "@/types/orchestralScore";
import type { MeasureDefinition } from "@/types/scoreTimeline";
import {
  resolveLayoutProfileForSurface,
  resolvePageTemplateForProfile,
  resolvePageTemplateById,
  resolvePageDimensionsMm,
  resolveContentAreaMm,
  recalculatePageCountFromPageTemplate,
  resolveHeaderFooterText,
  selectHeaderFooterSlot,
} from "@/lib/engravingLayoutEditing";
import {
  materializeMeasureBreakFlags,
} from "@/lib/engravingLayoutEditing/resolveBreakFlags";
import type { HeaderFooterArea, HeaderFooterSlot } from "@/lib/engravingLayoutEditing/types";
import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import type { CanonicalExportSnapshot, ScoreExportRequest } from "@/lib/export/types";
import type { PageTemplate } from "@/lib/engravingLayoutEditing/types";
import { mmToPoints } from "./units";
import type { HeaderFooterTokenContext } from "@/lib/engravingLayoutEditing/resolvePageTemplate";
import type { PdfPageProjection, PdfSystemPlacement, ResolvedPageTemplate } from "./types";

function headerFooterArea(
  pageIndex: number,
  kind: "header" | "footer"
): HeaderFooterArea {
  if (pageIndex === 0) {
    return kind === "header" ? "firstPageHeader" : "firstPageFooter";
  }
  const pageNumber = pageIndex + 1;
  if (pageNumber % 2 === 0) {
    return kind === "header" ? "leftPageHeader" : "leftPageFooter";
  }
  return kind === "header" ? "rightPageHeader" : "rightPageFooter";
}

function pickHeaderFooterSlot(
  slots: readonly HeaderFooterSlot[] | undefined,
  pageIndex: number,
  kind: "header" | "footer"
): HeaderFooterSlot | null {
  return selectHeaderFooterSlot(slots, headerFooterArea(pageIndex, kind));
}

const PDF_LAYOUT_POLICIES = Object.freeze({
  keepTogether: "keepTogether",
  hideEmpty: "hideEmpty",
});

void PDF_LAYOUT_POLICIES;

const DEFAULT_SYSTEM_HEIGHT_MM = 28;
const DEFAULT_SYSTEM_GAP_MM = 8;

export type ExportLayoutResolution = {
  readonly layoutProfileId: LayoutProfileId | null;
  readonly pageTemplate: PageTemplate | null;
  readonly resolvedTemplate: ResolvedPageTemplate | null;
  readonly materializedMeasures: readonly MeasureDefinition[];
  readonly diagnostics: readonly ExportDiagnostic[];
};

function defaultPageTemplate(): PageTemplate {
  return Object.freeze({
    id: "pdf-default-template" as import("@/types/orchestralScore").PageTemplateId,
    name: "PDF Default A4",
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
        area: "firstPageHeader" as const,
        text: "{{scoreTitle}}",
        alignment: "center" as const,
        styleToken: "bold" as const,
      }),
      Object.freeze({
        area: "firstPageFooter" as const,
        text: "{{composer}} — Page {{pageNumber}} of {{pageCount}}",
        alignment: "center" as const,
        styleToken: "default" as const,
      }),
    ]),
    firstPagePolicy: Object.freeze({
      pageNumberingStart: 1,
      firstSystemOffsetMm: 8,
    }),
  });
}

export function resolveExportLayout(input: {
  snapshot: CanonicalExportSnapshot;
  request: ScoreExportRequest;
}): ExportLayoutResolution {
  const diagnostics: ExportDiagnostic[] = [];
  const engraving = input.snapshot.engravingDirectives;
  const surface =
    input.snapshot.scope.surface === "currentPart" ? "currentPart" : "fullScore";
  const projectInstrumentId = input.snapshot.instruments[0]?.id;

  const profileResult = resolveLayoutProfileForSurface({
    profiles: engraving.layoutProfiles,
    surface,
    projectInstrumentId,
    preferredProfileId: input.request.options.pdf?.layoutProfileId as LayoutProfileId | undefined,
  });
  diagnostics.push(
    ...profileResult.diagnostics.map((d) =>
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PDF_LAYOUT_PROFILE_MISSING,
        d.severity === "error" ? "error" : "warning",
        d.message,
        d.entityIds ?? []
      )
    )
  );

  let pageTemplate: PageTemplate | null = null;
  if (profileResult.profile) {
    pageTemplate =
      (input.request.options.pdf?.pageTemplateId
        ? resolvePageTemplateById({
            pageTemplates: engraving.pageTemplates,
            pageTemplateId:
              input.request.options.pdf.pageTemplateId as import("@/types/orchestralScore").PageTemplateId,
          })
        : null) ??
      resolvePageTemplateForProfile({
        pageTemplates: engraving.pageTemplates,
        layoutProfiles: engraving.layoutProfiles,
        layoutProfileId: profileResult.profile.id,
      });
  }

  if (!pageTemplate) {
    if (!profileResult.profile) {
    return {
      layoutProfileId: null,
      pageTemplate: null,
      resolvedTemplate: null,
      materializedMeasures: [],
      diagnostics,
    };
    }
    pageTemplate = defaultPageTemplate();
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PDF_PAGE_TEMPLATE_INVALID,
        "warning",
        "No page template found; using deterministic PDF default A4 template",
        [String(profileResult.profile.id)]
      )
    );
  }

  const dims = resolvePageDimensionsMm(
    pageTemplate.pageSize,
    pageTemplate.orientation
  );
  if ("error" in dims) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PDF_PAGE_TEMPLATE_INVALID,
        "error",
        dims.error,
        [String(pageTemplate.id)]
      )
    );
    return {
      layoutProfileId: profileResult.profile?.id ?? null,
      pageTemplate,
      resolvedTemplate: null,
      materializedMeasures: [],
      diagnostics,
    };
  }

  const resolvedTemplate: ResolvedPageTemplate = Object.freeze({
    id: pageTemplate.id,
    name: pageTemplate.name,
    pageSize: pageTemplate.pageSize,
    orientation: pageTemplate.orientation,
    margins: pageTemplate.margins,
    mirrorMargins: pageTemplate.mirrorMargins,
    dimensionsMm: dims,
    dimensionsPoints: Object.freeze({
      widthPoints: mmToPoints(dims.widthMm),
      heightPoints: mmToPoints(dims.heightMm),
    }),
  });

  const baseMeasures: MeasureDefinition[] = input.snapshot.measures.map((m) =>
    Object.freeze({
      id: m.id,
      order: m.order,
      implicit: m.implicit,
      timeSignature: m.timeSignature,
      systemBreakBefore: false,
      pageBreakBefore: false,
    })
  );

  const materializedMeasures = profileResult.profile
    ? materializeMeasureBreakFlags({
        layoutProfileId: profileResult.profile.id,
        directives: engraving.engravingDirectives,
        measures: baseMeasures,
      })
    : baseMeasures;

  return {
    layoutProfileId: profileResult.profile?.id ?? null,
    pageTemplate,
    resolvedTemplate,
    materializedMeasures,
    diagnostics,
  };
}

export function packSystemsIntoPdfPages(input: {
  snapshot: CanonicalExportSnapshot;
  template: PageTemplate;
  resolvedTemplate: ResolvedPageTemplate;
  materializedMeasures: readonly MeasureDefinition[];
  staffCount: number;
}): {
  pages: PdfPageProjection[];
  diagnostics: ExportDiagnostic[];
} {
  const diagnostics: ExportDiagnostic[] = [];
  const measureCount = input.materializedMeasures.length;
  if (measureCount === 0) {
    return { pages: [], diagnostics };
  }

  const systems: PdfSystemPlacement[] = [];
  let measureIndex = 0;
  let systemIndex = 0;
  while (measureIndex < measureCount) {
    const measure = input.materializedMeasures[measureIndex]!;
    if (measure.pageBreakBefore && systems.length > 0) {
      systems[systems.length - 1] = Object.freeze({
        ...systems[systems.length - 1]!,
        measureIds: Object.freeze([...systems[systems.length - 1]!.measureIds]),
      });
    }
    const startIndex = measureIndex;
    const measureIds: string[] = [String(measure.id)];
    measureIndex += 1;
    while (
      measureIndex < measureCount &&
      !input.materializedMeasures[measureIndex]!.systemBreakBefore &&
      !input.materializedMeasures[measureIndex]!.pageBreakBefore &&
      measureIds.length < 2
    ) {
      measureIds.push(String(input.materializedMeasures[measureIndex]!.id));
      measureIndex += 1;
    }
    const heightMm =
      DEFAULT_SYSTEM_HEIGHT_MM +
      Math.max(0, input.staffCount - 1) * 6;
    systems.push(
      Object.freeze({
        systemId: `sys-${systemIndex}`,
        systemIndex,
        yOffsetPoints: 0,
        heightPoints: mmToPoints(heightMm),
        measureIds: Object.freeze(measureIds),
      })
    );
    systemIndex += 1;
    void startIndex;
  }

  const systemHeightsMm = systems.map((s) => s.heightPoints / mmToPoints(1));
  const packed = recalculatePageCountFromPageTemplate({
    template: input.template,
    systemHeightsMm,
    betweenSystemGapsMm: systems.map(() => DEFAULT_SYSTEM_GAP_MM),
  });

  const pages: PdfPageProjection[] = [];
  let systemCursor = 0;
  for (let pageIndex = 0; pageIndex < packed.systemsPerPage.length; pageIndex++) {
    const count = packed.systemsPerPage[pageIndex]!;
    const pageSystems = systems.slice(systemCursor, systemCursor + count);
    systemCursor += count;
    const pageNumber =
      (input.template.firstPagePolicy?.pageNumberingStart ?? 1) + pageIndex;
    const pageSide: "odd" | "even" = pageNumber % 2 === 0 ? "even" : "odd";
    const contentArea = resolveContentAreaMm({
      pageSize: input.template.pageSize,
      orientation: input.template.orientation,
      margins: input.template.margins,
      mirrorMargins: input.template.mirrorMargins,
      pageSide,
      firstPagePolicy: input.template.firstPagePolicy,
      isFirstPage: pageIndex === 0,
    });
    if ("error" in contentArea) {
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.PDF_PAGE_TEMPLATE_INVALID,
          "error",
          contentArea.error,
          [String(pageIndex)]
        )
      );
      continue;
    }

    const tokenContext: HeaderFooterTokenContext = {
      scoreTitle: input.snapshot.metadata.title,
      composer: input.snapshot.metadata.composer,
      pageNumber,
      pageCount: packed.pageCount,
      partName: input.snapshot.parts[0]?.name,
    };
    const headerSlot = pickHeaderFooterSlot(
      input.template.headerFooterSlots,
      pageIndex,
      "header"
    );
    const footerSlot = pickHeaderFooterSlot(
      input.template.headerFooterSlots,
      pageIndex,
      "footer"
    );
    const headerResolved = headerSlot
      ? resolveHeaderFooterText({ text: headerSlot.text, context: tokenContext })
      : { ok: true as const, text: "" };
    const footerResolved = footerSlot
      ? resolveHeaderFooterText({ text: footerSlot.text, context: tokenContext })
      : { ok: true as const, text: "" };

    let yCursor = mmToPoints(contentArea.topMm);
    const placedSystems = pageSystems.map((system) => {
      const placed = Object.freeze({
        ...system,
        yOffsetPoints: yCursor,
      });
      yCursor += system.heightPoints + mmToPoints(DEFAULT_SYSTEM_GAP_MM);
      return placed;
    });

    pages.push(
      Object.freeze({
        pageNumber,
        widthPoints: input.resolvedTemplate.dimensionsPoints.widthPoints,
        heightPoints: input.resolvedTemplate.dimensionsPoints.heightPoints,
        contentArea,
        headerText: headerResolved.ok ? headerResolved.text : "",
        footerText: footerResolved.ok ? footerResolved.text : "",
        systems: Object.freeze(placedSystems),
        drawingCommands: Object.freeze([]),
        semanticReferences: Object.freeze([]),
      })
    );
  }

  return { pages, diagnostics };
}
