/**
 * Phase 3J.8 — Pure planners for page templates, margins, headers/footers.
 * No PDF / print-driver / pixel persistence.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type {
  EngravingDirectiveId,
  LayoutProfileId,
  PageTemplateId,
} from "@/types/orchestralScore";
import {
  asEngravingDirectiveId,
  asPageTemplateId,
} from "@/types/orchestralScore";
import {
  ENGRAVING_DIAGNOSTIC_CODES,
  engravingDiagnostic,
  type EngravingDiagnostic,
} from "./diagnostics";
import { normalizeEngravingChangeSet } from "./changeSet";
import { createEngravingIdFactory } from "./identity";
import type {
  AssignPageTemplateToProfilePayloadV1,
  RemoveHeaderFooterTemplatePayloadV1,
  SetHeaderFooterTemplatePayloadV1,
  SetPageMarginsPayloadV1,
  SetPageOrientationPayloadV1,
  SetPageSizePayloadV1,
  SetPageTemplatePayloadV1,
} from "./commands";
import type {
  EngravingDirective,
  EngravingDirectiveChangeSet,
  HeaderFooterSlot,
  LayoutProfile,
  PageTemplate,
} from "./types";
import {
  resolveContentAreaMm,
  resolvePageDimensionsMm,
  validateHeaderFooterSlots,
  validatePageMargins,
} from "./resolvePageTemplate";

export type PageTemplatePlanDetails = {
  nextDirectives: EngravingDirective[];
  layoutProfiles: LayoutProfile[];
  pageTemplates: PageTemplate[];
  noteIdsUnchanged: true;
  topologyUnchanged: true;
  measuresUnchanged: true;
  scoreEventsUnchanged: true;
  noPdfExportImplemented: true;
  noEvaluatedPageNumbersPersisted: true;
  noSvgGeometryPersisted: true;
};

export type PlanPageTemplateResult =
  | {
      ok: true;
      details: PageTemplatePlanDetails;
      changeSet: EngravingDirectiveChangeSet;
      diagnostics: readonly EngravingDiagnostic[];
    }
  | {
      ok: false;
      details: null;
      changeSet: null;
      diagnostics: readonly EngravingDiagnostic[];
    };

function fail(diagnostics: EngravingDiagnostic[]): PlanPageTemplateResult {
  return {
    ok: false,
    details: null,
    changeSet: null,
    diagnostics: Object.freeze(diagnostics),
  };
}

function revisionConflict(
  expectedRevision: number,
  currentRevision: number
): EngravingDiagnostic | null {
  if (expectedRevision !== currentRevision) {
    return engravingDiagnostic(
      ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_REVISION_CONFLICT,
      "error",
      `expectedRevision ${expectedRevision} !== current ${currentRevision}`
    );
  }
  return null;
}

function pageChangeSet(input: {
  created?: EngravingDirectiveId[];
  updated?: EngravingDirectiveId[];
  removed?: EngravingDirectiveId[];
  profileIds?: LayoutProfileId[];
  headerFooter?: boolean;
  pagePacking?: boolean;
}): EngravingDirectiveChangeSet {
  return normalizeEngravingChangeSet({
    createdDirectiveIds: input.created,
    updatedDirectiveIds: input.updated,
    removedDirectiveIds: input.removed,
    affectedLayoutProfileIds: input.profileIds,
    pagePackingChanged: input.pagePacking !== false,
    headerFooterContextChanged: input.headerFooter === true,
    viewportAnchorRevalidationRequired: true,
  });
}

function success(input: {
  directives: EngravingDirective[];
  profiles: LayoutProfile[];
  templates: PageTemplate[];
  changeSet: EngravingDirectiveChangeSet;
}): PlanPageTemplateResult {
  return {
    ok: true,
    details: {
      nextDirectives: input.directives,
      layoutProfiles: input.profiles,
      pageTemplates: input.templates,
      noteIdsUnchanged: true,
      topologyUnchanged: true,
      measuresUnchanged: true,
      scoreEventsUnchanged: true,
      noPdfExportImplemented: true,
      noEvaluatedPageNumbersPersisted: true,
      noSvgGeometryPersisted: true,
    },
    changeSet: input.changeSet,
    diagnostics: Object.freeze([]),
  };
}

function findTemplate(
  state: CommandBusHistoryState,
  id: PageTemplateId
): PageTemplate | undefined {
  return (state.pageTemplates ?? []).find(
    (t) => String(t.id) === String(id)
  );
}

function upsertTemplate(
  templates: PageTemplate[],
  template: PageTemplate
): PageTemplate[] {
  const without = templates.filter((t) => String(t.id) !== String(template.id));
  return [...without, template];
}

function validateTemplateGeometry(
  template: Pick<PageTemplate, "pageSize" | "orientation" | "margins" | "mirrorMargins" | "firstPagePolicy">
): EngravingDiagnostic | null {
  const dims = resolvePageDimensionsMm(template.pageSize, template.orientation);
  if ("error" in dims) {
    return engravingDiagnostic(
      ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PAGE_SIZE_INVALID,
      "error",
      dims.error
    );
  }
  const marginErr = validatePageMargins(template.margins);
  if (marginErr) {
    return engravingDiagnostic(
      ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PAGE_MARGINS_INVALID,
      "error",
      marginErr
    );
  }
  if (template.firstPagePolicy?.firstPageMargins) {
    const firstErr = validatePageMargins(
      template.firstPagePolicy.firstPageMargins
    );
    if (firstErr) {
      return engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PAGE_MARGINS_INVALID,
        "error",
        firstErr
      );
    }
  }
  const area = resolveContentAreaMm({
    pageSize: template.pageSize,
    orientation: template.orientation,
    margins: template.margins,
    mirrorMargins: template.mirrorMargins,
    pageSide: "odd",
  });
  if ("error" in area) {
    return engravingDiagnostic(
      ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PAGE_CONTENT_AREA_NON_POSITIVE,
      "error",
      area.error
    );
  }
  if (template.mirrorMargins) {
    const evenArea = resolveContentAreaMm({
      pageSize: template.pageSize,
      orientation: template.orientation,
      margins: template.margins,
      mirrorMargins: true,
      pageSide: "even",
    });
    if ("error" in evenArea) {
      return engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PAGE_CONTENT_AREA_NON_POSITIVE,
        "error",
        evenArea.error
      );
    }
  }
  return null;
}

export function planSetPageTemplate(input: {
  state: CommandBusHistoryState;
  payload: SetPageTemplatePayloadV1;
  expectedRevision: number;
  currentRevision: number;
  idFactory?: EditingIdFactory;
}): PlanPageTemplateResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);

  if (!input.payload.name || input.payload.name.trim() === "") {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PAGE_SIZE_INVALID,
        "error",
        "Page template name is required"
      ),
    ]);
  }

  const ids = input.idFactory
    ? createEngravingIdFactory(input.idFactory)
    : null;
  const templateId =
    input.payload.pageTemplateId ??
    ids?.nextPageTemplateId() ??
    asPageTemplateId(
      `pt-${input.payload.name.trim().toLowerCase().replace(/\s+/g, "-")}`
    );

  const existing = findTemplate(input.state, templateId);
  const template: PageTemplate = {
    id: templateId,
    name: input.payload.name.trim(),
    pageSize: input.payload.pageSize,
    orientation: input.payload.orientation,
    margins: { ...input.payload.margins },
    mirrorMargins: input.payload.mirrorMargins === true,
    headerFooterSlots: existing?.headerFooterSlots
      ? [...existing.headerFooterSlots]
      : [],
    firstPagePolicy: input.payload.firstPagePolicy,
    unknownTokenPolicy: input.payload.unknownTokenPolicy ?? "reject",
  };

  const geom = validateTemplateGeometry(template);
  if (geom) return fail([geom]);

  return success({
    directives: [...(input.state.engravingDirectives ?? [])],
    profiles: [...(input.state.layoutProfiles ?? [])],
    templates: upsertTemplate(
      [...(input.state.pageTemplates ?? [])],
      template
    ),
    changeSet: pageChangeSet({
      pagePacking: true,
    }),
  });
}

export function planSetPageSize(input: {
  state: CommandBusHistoryState;
  payload: SetPageSizePayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanPageTemplateResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);
  const existing = findTemplate(input.state, input.payload.pageTemplateId);
  if (!existing) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PAGE_TEMPLATE_NOT_FOUND,
        "error",
        "Page template not found",
        [String(input.payload.pageTemplateId)]
      ),
    ]);
  }
  const template: PageTemplate = {
    ...existing,
    pageSize: input.payload.pageSize,
  };
  const geom = validateTemplateGeometry(template);
  if (geom) return fail([geom]);
  return success({
    directives: [...(input.state.engravingDirectives ?? [])],
    profiles: [...(input.state.layoutProfiles ?? [])],
    templates: upsertTemplate(
      [...(input.state.pageTemplates ?? [])],
      template
    ),
    changeSet: pageChangeSet({ pagePacking: true }),
  });
}

export function planSetPageOrientation(input: {
  state: CommandBusHistoryState;
  payload: SetPageOrientationPayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanPageTemplateResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);
  if (
    input.payload.orientation !== "portrait" &&
    input.payload.orientation !== "landscape"
  ) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PAGE_SIZE_INVALID,
        "error",
        "Invalid page orientation"
      ),
    ]);
  }
  const existing = findTemplate(input.state, input.payload.pageTemplateId);
  if (!existing) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PAGE_TEMPLATE_NOT_FOUND,
        "error",
        "Page template not found",
        [String(input.payload.pageTemplateId)]
      ),
    ]);
  }
  const template: PageTemplate = {
    ...existing,
    orientation: input.payload.orientation,
  };
  const geom = validateTemplateGeometry(template);
  if (geom) return fail([geom]);
  return success({
    directives: [...(input.state.engravingDirectives ?? [])],
    profiles: [...(input.state.layoutProfiles ?? [])],
    templates: upsertTemplate(
      [...(input.state.pageTemplates ?? [])],
      template
    ),
    changeSet: pageChangeSet({ pagePacking: true }),
  });
}

export function planSetPageMargins(input: {
  state: CommandBusHistoryState;
  payload: SetPageMarginsPayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanPageTemplateResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);
  const existing = findTemplate(input.state, input.payload.pageTemplateId);
  if (!existing) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PAGE_TEMPLATE_NOT_FOUND,
        "error",
        "Page template not found",
        [String(input.payload.pageTemplateId)]
      ),
    ]);
  }
  const template: PageTemplate = {
    ...existing,
    margins: { ...input.payload.margins },
    mirrorMargins:
      input.payload.mirrorMargins !== undefined
        ? input.payload.mirrorMargins
        : existing.mirrorMargins,
    firstPagePolicy: input.payload.firstPageMargins
      ? {
          ...(existing.firstPagePolicy ?? {}),
          firstPageMargins: { ...input.payload.firstPageMargins },
        }
      : existing.firstPagePolicy,
  };
  const geom = validateTemplateGeometry(template);
  if (geom) return fail([geom]);
  return success({
    directives: [...(input.state.engravingDirectives ?? [])],
    profiles: [...(input.state.layoutProfiles ?? [])],
    templates: upsertTemplate(
      [...(input.state.pageTemplates ?? [])],
      template
    ),
    changeSet: pageChangeSet({ pagePacking: true }),
  });
}

export function planSetHeaderFooterTemplate(input: {
  state: CommandBusHistoryState;
  payload: SetHeaderFooterTemplatePayloadV1;
  expectedRevision: number;
  currentRevision: number;
  idFactory?: EditingIdFactory;
}): PlanPageTemplateResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);
  const existing = findTemplate(input.state, input.payload.pageTemplateId);
  if (!existing) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PAGE_TEMPLATE_NOT_FOUND,
        "error",
        "Page template not found",
        [String(input.payload.pageTemplateId)]
      ),
    ]);
  }

  const policy = existing.unknownTokenPolicy ?? "reject";
  const slotCheck = validateHeaderFooterSlots(input.payload.slots, policy);
  if (!slotCheck.ok) {
    const code =
      slotCheck.code === "token"
        ? ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_HEADER_FOOTER_TOKEN_UNKNOWN
        : slotCheck.code === "unsafe"
          ? ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_HEADER_FOOTER_UNSAFE_TEXT
          : ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_HEADER_FOOTER_INVALID;
    return fail([
      engravingDiagnostic(code, "error", slotCheck.reason),
    ]);
  }

  let nextSlots: HeaderFooterSlot[];
  if (input.payload.replaceAll) {
    nextSlots = input.payload.slots.map((s) => ({ ...s }));
  } else {
    const byArea = new Map<string, HeaderFooterSlot>();
    for (const s of existing.headerFooterSlots ?? []) {
      byArea.set(s.area, { ...s });
    }
    for (const s of input.payload.slots) {
      byArea.set(s.area, { ...s });
    }
    nextSlots = [...byArea.values()];
  }

  const fullCheck = validateHeaderFooterSlots(nextSlots, policy);
  if (!fullCheck.ok) {
    const code =
      fullCheck.code === "token"
        ? ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_HEADER_FOOTER_TOKEN_UNKNOWN
        : fullCheck.code === "unsafe"
          ? ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_HEADER_FOOTER_UNSAFE_TEXT
          : ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_HEADER_FOOTER_INVALID;
    return fail([engravingDiagnostic(code, "error", fullCheck.reason)]);
  }

  const template: PageTemplate = {
    ...existing,
    headerFooterSlots: nextSlots,
  };

  return success({
    directives: [...(input.state.engravingDirectives ?? [])],
    profiles: [...(input.state.layoutProfiles ?? [])],
    templates: upsertTemplate(
      [...(input.state.pageTemplates ?? [])],
      template
    ),
    changeSet: pageChangeSet({
      headerFooter: true,
      pagePacking: false,
    }),
  });
}

export function planRemoveHeaderFooterTemplate(input: {
  state: CommandBusHistoryState;
  payload: RemoveHeaderFooterTemplatePayloadV1;
  expectedRevision: number;
  currentRevision: number;
}): PlanPageTemplateResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);
  const existing = findTemplate(input.state, input.payload.pageTemplateId);
  if (!existing) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PAGE_TEMPLATE_NOT_FOUND,
        "error",
        "Page template not found",
        [String(input.payload.pageTemplateId)]
      ),
    ]);
  }

  const areas = input.payload.areas;
  const nextSlots =
    !areas || areas.length === 0
      ? []
      : (existing.headerFooterSlots ?? []).filter(
          (s) => !areas.includes(s.area)
        );

  const template: PageTemplate = {
    ...existing,
    headerFooterSlots: nextSlots,
  };

  const existingDirs = input.state.engravingDirectives ?? [];
  const nextDirs = existingDirs.filter((d) => {
    const drop =
      d.family === "headerFooterOverride" &&
      d.payload &&
      typeof d.payload === "object" &&
      "pageTemplateId" in d.payload &&
      String(
        (d.payload as { pageTemplateId: PageTemplateId }).pageTemplateId
      ) === String(template.id) &&
      (!areas || areas.length === 0);
    return !drop;
  });

  return success({
    directives: nextDirs,
    profiles: [...(input.state.layoutProfiles ?? [])],
    templates: upsertTemplate(
      [...(input.state.pageTemplates ?? [])],
      template
    ),
    changeSet: pageChangeSet({
      headerFooter: true,
      pagePacking: false,
    }),
  });
}

export function planAssignPageTemplateToProfile(input: {
  state: CommandBusHistoryState;
  payload: AssignPageTemplateToProfilePayloadV1;
  expectedRevision: number;
  currentRevision: number;
  idFactory?: EditingIdFactory;
}): PlanPageTemplateResult {
  const rev = revisionConflict(input.expectedRevision, input.currentRevision);
  if (rev) return fail([rev]);

  const template = findTemplate(input.state, input.payload.pageTemplateId);
  if (!template) {
    return fail([
      engravingDiagnostic(
        ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PAGE_TEMPLATE_NOT_FOUND,
        "error",
        "Page template not found",
        [String(input.payload.pageTemplateId)]
      ),
    ]);
  }

  const profiles = [...(input.state.layoutProfiles ?? [])];
  let profile = profiles.find(
    (p) => String(p.id) === String(input.payload.layoutProfileId)
  );
  if (!profile) {
    profile = {
      id: input.payload.layoutProfileId,
      kind: "fullScore",
      name: String(input.payload.layoutProfileId),
      target: { type: "fullScore" },
      enabled: true,
      pageTemplateId: input.payload.pageTemplateId,
    };
    profiles.push(profile);
  } else {
    const idx = profiles.findIndex(
      (p) => String(p.id) === String(input.payload.layoutProfileId)
    );
    profiles[idx] = {
      ...profile,
      pageTemplateId: input.payload.pageTemplateId,
    };
  }

  const ids = input.idFactory
    ? createEngravingIdFactory(input.idFactory)
    : null;
  const directiveId =
    ids?.nextEngravingDirectiveId() ??
    asEngravingDirectiveId(
      `pt-assign-${input.payload.layoutProfileId}`
    );
  const existingDirs = (input.state.engravingDirectives ?? []).filter(
    (d) =>
      !(
        d.family === "pageTemplateAssignment" &&
        String(d.layoutProfileId) === String(input.payload.layoutProfileId)
      )
  );
  const directive: EngravingDirective = {
    id: directiveId,
    layoutProfileId: input.payload.layoutProfileId,
    enabled: true,
    family: "pageTemplateAssignment",
    scope: { type: "document" },
    payload: { pageTemplateId: input.payload.pageTemplateId },
  };

  return success({
    directives: [...existingDirs, directive],
    profiles,
    templates: [...(input.state.pageTemplates ?? [])],
    changeSet: pageChangeSet({
      created: [directiveId],
      profileIds: [input.payload.layoutProfileId],
      pagePacking: true,
    }),
  });
}
