import type { Note } from "@/types/music";
import type { OrchestralScoreDocument, StaffId } from "@/types/orchestralScore";
import type { OrchestralRenderModel, RenderStaff } from "@/lib/engraving/orchestralRenderModel";
import type {
  EngravingGroupConnector,
  GroupBarlineSpan,
  SystemStaffLayout,
} from "@/lib/engraving/engravingLayoutTypes";
import { buildSystemStaffLayout } from "@/lib/engraving/systemStaffLayout";
import { sanitizeMeasure } from "@/lib/sanitizeNotesForVexFlow";
import { parseTimeSignature } from "@/lib/notationUtils";
import {
  collectAllRenderNotes,
  planOrchestralPages,
  resolveOrchestralTimeSignature,
  type OrchestralPagePlan,
} from "@/lib/engraving/vexflow/vexflowPageRenderer";
import { TWO_STAFF_BRACE_TEMPLATE_KEYS } from "@/lib/orchestralScore/groups/orchestralGroupTopology";
import {
  ORCHESTRAL_SYSTEM_GAP,
  computeConnectorBounds,
  computePageViewGeometry,
  computeSystemVerticalLayout,
  diagnosePageLayout,
  resolvePageMargins,
  type ConnectorBounds,
  type LayoutDiagnostic,
  type PageViewGeometry,
} from "@/lib/engraving/pageViewLayout";

export type RenderedStaffSnapshot = {
  staffId: StaffId;
  instrumentId: RenderStaff["instrumentId"];
  templateKey?: string;
  family: RenderStaff["family"];
  clef: RenderStaff["clef"];
  role: RenderStaff["role"];
  staffIndex: number;
  systemStaffIndex: number;
  label: string;
  labelKind: "full" | "short";
  noteCount: number;
  renderedNoteCount: number;
  droppedNoteIds: string[];
  staffY: number;
};

export type RenderedSystemSnapshot = {
  systemIndex: number;
  measureIndices: number[];
  nameKind: "full" | "short";
  staves: RenderedStaffSnapshot[];
  connectors: EngravingGroupConnector[];
  groupBarlineSpans: GroupBarlineSpan[];
  layout: SystemStaffLayout;
  staffYs: number[];
  systemHeight: number;
  measureWidths: number[];
  geometry: PageViewGeometry;
  connectorBounds: ConnectorBounds[];
  layoutDiagnostics: LayoutDiagnostic[];
};

export type RenderedPageSnapshot = {
  pageIndex: number;
  systems: RenderedSystemSnapshot[];
  pageWidth: number;
  pageHeight: number;
};

export type RenderedOrchestralPageModel = {
  pages: RenderedPageSnapshot[];
  visibleStaves: RenderStaff[];
  totalSourceNotes: number;
  totalRenderedNotes: number;
  droppedNoteIds: string[];
  timeSignature: string;
  revision: string;
  /** First-system page geometry (dev visual QA). */
  geometry: PageViewGeometry;
  layoutDiagnostics: LayoutDiagnostic[];
};

export type OrchestralSmokeIssueCode =
  | "NO_PAGES"
  | "MISSING_RENDERED_STAFF"
  | "STRING_AS_GRAND_STAFF"
  | "KEYBOARD_STAFF_COUNT"
  | "MISSING_BRACE"
  | "LABEL_KIND_MISMATCH"
  | "GROUP_MISSING_STAFF"
  | "NON_CONTIGUOUS_CONNECTOR"
  | "NOTE_COUNT_LOSS"
  | "STAFF_VERTICAL_OVERLAP"
  | "LABEL_NOTATION_COLLISION"
  | "SYSTEM_WIDTH_TOO_SMALL"
  | "MEASURE_WIDTH_TOO_SMALL"
  | "CONNECTOR_BOUNDS_INVALID";

export type OrchestralSmokeIssue = {
  code: OrchestralSmokeIssueCode;
  message: string;
  staffId?: StaffId;
  groupId?: string;
  noteIds?: string[];
};

export type OrchestralSmokeValidationResult = {
  ok: boolean;
  issues: OrchestralSmokeIssue[];
  snapshot: {
    pageCount: number;
    staffCount: number;
    braceCount: number;
    bracketCount: number;
    barlineSpanCount: number;
    totalSourceNotes: number;
    totalRenderedNotes: number;
    firstSystemNameKind?: "full" | "short";
    laterSystemNameKinds: ("full" | "short")[];
    pageWidth?: number;
    pageHeight?: number;
    labelColumnWidth?: number;
    staffStartX?: number;
    staffEndX?: number;
    systemWidth?: number;
    systemHeight?: number;
    measureWidths?: number[];
    staffYs?: number[];
  };
};

function templateKeyForStaff(
  document: OrchestralScoreDocument,
  staff: RenderStaff
): string | undefined {
  return document.instruments.find((instrument) => instrument.id === staff.instrumentId)
    ?.templateKey;
}

function countRenderedNotesInStaff(
  notes: Note[],
  measureCount: number,
  measureBeats: number
): { renderedNoteCount: number; droppedNoteIds: string[] } {
  const droppedNoteIds: string[] = [];
  let renderedNoteCount = 0;
  const accounted = new Set<string>();

  for (let measureIndex = 0; measureIndex < measureCount; measureIndex++) {
    const start = measureIndex * measureBeats;
    const end = start + measureBeats;
    const inMeasure = notes.filter(
      (note) => note.velocity > 0 && note.time >= start - 0.001 && note.time < end - 0.001
    );
    const sanitized = sanitizeMeasure(notes, measureIndex, measureBeats);
    const noteTickables = sanitized.tickables.filter((tickable) => tickable.kind === "note");
    renderedNoteCount += noteTickables.length;

    if (!sanitized.valid || noteTickables.length < inMeasure.length) {
      const surplus = Math.max(0, inMeasure.length - noteTickables.length);
      for (let i = 0; i < surplus; i++) {
        const note = inMeasure[inMeasure.length - 1 - i];
        if (note && !accounted.has(note.id)) {
          droppedNoteIds.push(note.id);
          accounted.add(note.id);
        }
      }
    }

    for (const note of inMeasure) {
      accounted.add(note.id);
    }
  }

  for (const note of notes) {
    if (note.velocity <= 0) continue;
    if (!accounted.has(note.id)) {
      droppedNoteIds.push(note.id);
    }
  }

  return { renderedNoteCount, droppedNoteIds };
}

export function buildRenderedOrchestralPageModel(input: {
  model: OrchestralRenderModel;
  document: OrchestralScoreDocument;
  notesByStaff: Map<StaffId, Note[]>;
}): RenderedOrchestralPageModel {
  const timeSignature = resolveOrchestralTimeSignature(input.model);
  const { measureBeats } = parseTimeSignature(timeSignature);
  const measureCount = Math.max(1, input.document.timeline.measures.length);
  const allNotes = collectAllRenderNotes(input.notesByStaff);
  const margins = resolvePageMargins(input.document.layoutSettings.pageMargins);
  const pagePlans = planOrchestralPages({
    measureCount,
    measures: input.document.timeline.measures,
    allNotes,
    measureBeats,
    staffCount: input.model.staves.length,
    staffFamilies: input.model.staves.map((staff) => staff.family),
    systemSpacing: ORCHESTRAL_SYSTEM_GAP,
  });

  const allLayoutDiagnostics: LayoutDiagnostic[] = [];
  let firstGeometry: PageViewGeometry | undefined;

  const pages: RenderedPageSnapshot[] = pagePlans.map((pagePlan: OrchestralPagePlan) => {
    let yCursor = margins.top + (pagePlan.pageIndex === 0 ? 56 : 0);
    const systems: RenderedSystemSnapshot[] = pagePlan.systems.map((systemPlan) => {
      const layout = buildSystemStaffLayout({
        systemIndex: systemPlan.systemIndex,
        renderStaves: input.model.staves,
        groups: input.document.groups,
      });
      const geometry = computePageViewGeometry({
        margins,
        measuresInSystem: systemPlan.measureIndices.length,
      });
      const vertical = computeSystemVerticalLayout(layout.staves, yCursor);
      const connectorBounds = computeConnectorBounds(layout.connectors, vertical.staffYs);
      const layoutDiagnostics = diagnosePageLayout({
        geometry,
        staffYs: vertical.staffYs,
        connectors: layout.connectors,
        connectorBounds,
      });
      allLayoutDiagnostics.push(...layoutDiagnostics);
      if (!firstGeometry) firstGeometry = geometry;

      const staves: RenderedStaffSnapshot[] = layout.staves.map((staffLayout) => {
        const renderStaff = input.model.staves.find((staff) => staff.staffId === staffLayout.staffId)!;
        const notes = input.notesByStaff.get(staffLayout.staffId) ?? [];
        const { renderedNoteCount, droppedNoteIds } = countRenderedNotesInStaff(
          notes,
          measureCount,
          measureBeats
        );
        return {
          staffId: staffLayout.staffId,
          instrumentId: staffLayout.instrumentId,
          templateKey: templateKeyForStaff(input.document, renderStaff),
          family: staffLayout.family,
          clef: staffLayout.clef,
          role: staffLayout.role,
          staffIndex: staffLayout.staffIndex,
          systemStaffIndex: staffLayout.systemStaffIndex,
          label: staffLayout.label,
          labelKind: staffLayout.labelKind,
          noteCount: notes.filter((note) => note.velocity > 0).length,
          renderedNoteCount,
          droppedNoteIds,
          staffY: vertical.staffYs[staffLayout.systemStaffIndex] ?? yCursor,
        };
      });

      const snapshot: RenderedSystemSnapshot = {
        systemIndex: systemPlan.systemIndex,
        measureIndices: systemPlan.measureIndices,
        nameKind: layout.nameKind,
        staves,
        connectors: layout.connectors,
        groupBarlineSpans: layout.groupBarlineSpans,
        layout,
        staffYs: vertical.staffYs,
        systemHeight: vertical.systemHeight,
        measureWidths: geometry.measureWidths,
        geometry,
        connectorBounds,
        layoutDiagnostics,
      };
      yCursor += vertical.systemHeight + ORCHESTRAL_SYSTEM_GAP;
      return snapshot;
    });

    const pageHeight = Math.max(
      yCursor + margins.bottom,
      firstGeometry?.pageHeight ?? 1400
    );

    return {
      pageIndex: pagePlan.pageIndex,
      systems,
      pageWidth: firstGeometry?.pageWidth ?? 1100,
      pageHeight,
    };
  });

  const firstSystemStaves = pages[0]?.systems[0]?.staves ?? [];
  const droppedNoteIds = [
    ...new Set(firstSystemStaves.flatMap((staff) => staff.droppedNoteIds)),
  ];
  const totalRenderedNotes = firstSystemStaves.reduce(
    (sum, staff) => sum + staff.renderedNoteCount,
    0
  );

  const geometry =
    firstGeometry ??
    computePageViewGeometry({
      margins,
      measuresInSystem: 2,
    });

  return {
    pages,
    visibleStaves: input.model.staves,
    totalSourceNotes: allNotes.filter((note) => note.velocity > 0).length,
    totalRenderedNotes,
    droppedNoteIds,
    timeSignature,
    revision: input.model.revision,
    geometry,
    layoutDiagnostics: allLayoutDiagnostics,
  };
}

export function validateRenderedOrchestralPageModel(
  pageModel: RenderedOrchestralPageModel,
  document: OrchestralScoreDocument
): OrchestralSmokeValidationResult {
  const issues: OrchestralSmokeIssue[] = [];
  const firstSystem = pageModel.pages[0]?.systems[0];
  const allSystems = pageModel.pages.flatMap((page) => page.systems);

  if (pageModel.pages.length === 0 || !firstSystem) {
    issues.push({
      code: "NO_PAGES",
      message: "Rendered page model has no pages/systems",
    });
  }

  const renderedStaffIds = new Set(firstSystem?.staves.map((staff) => staff.staffId) ?? []);
  for (const staff of pageModel.visibleStaves) {
    if (!renderedStaffIds.has(staff.staffId)) {
      issues.push({
        code: "MISSING_RENDERED_STAFF",
        message: `Visible RenderStaff ${staff.staffId} missing from rendered page model`,
        staffId: staff.staffId,
      });
    }
  }

  const byTemplate = new Map<string, RenderedStaffSnapshot[]>();
  for (const staff of firstSystem?.staves ?? []) {
    if (!staff.templateKey) continue;
    const bucket = byTemplate.get(staff.templateKey) ?? [];
    bucket.push(staff);
    byTemplate.set(staff.templateKey, bucket);
  }

  for (const [templateKey, staves] of byTemplate) {
    const isBraceInstrument = TWO_STAFF_BRACE_TEMPLATE_KEYS.has(templateKey);
    if (!isBraceInstrument && staves.length > 1) {
      issues.push({
        code: "STRING_AS_GRAND_STAFF",
        message: `Non-keyboard instrument ${templateKey} rendered as ${staves.length} staves`,
        staffId: staves[0]?.staffId,
      });
    }
    if (templateKey === "piano" || templateKey === "harp") {
      if (staves.length !== 2) {
        issues.push({
          code: "KEYBOARD_STAFF_COUNT",
          message: `${templateKey} must render exactly two staves (got ${staves.length})`,
        });
      }
      const hasBrace = (firstSystem?.connectors ?? []).some(
        (connector) =>
          connector.kind === "brace" &&
          staves.every((staff) => connector.staffIds.includes(staff.staffId))
      );
      if (!hasBrace) {
        issues.push({
          code: "MISSING_BRACE",
          message: `${templateKey} is missing a brace connector spanning both staves`,
        });
      }
    }
  }

  if (firstSystem && firstSystem.nameKind !== "full") {
    issues.push({
      code: "LABEL_KIND_MISMATCH",
      message: `First system expected full labels, got ${firstSystem.nameKind}`,
    });
  }
  for (const system of allSystems) {
    if (system.systemIndex === 0) continue;
    if (system.nameKind !== "short") {
      issues.push({
        code: "LABEL_KIND_MISMATCH",
        message: `System ${system.systemIndex} expected short labels, got ${system.nameKind}`,
      });
    }
  }

  const visibleIds = new Set(pageModel.visibleStaves.map((staff) => staff.staffId));
  for (const group of document.groups) {
    for (const staffId of group.staffIds) {
      if (!document.staves.some((staff) => staff.id === staffId)) {
        issues.push({
          code: "GROUP_MISSING_STAFF",
          message: `Group ${group.id} references missing staff ${staffId}`,
          groupId: group.id,
          staffId,
        });
      }
    }
  }

  for (const connector of firstSystem?.connectors ?? []) {
    if (!connector.isContiguous) {
      issues.push({
        code: "NON_CONTIGUOUS_CONNECTOR",
        message: `Connector ${connector.groupId} (${connector.kind}) is not contiguous`,
        groupId: connector.groupId,
      });
    }
    for (const staffId of connector.staffIds) {
      if (!visibleIds.has(staffId)) {
        issues.push({
          code: "GROUP_MISSING_STAFF",
          message: `Connector ${connector.groupId} references non-visible staff ${staffId}`,
          groupId: connector.groupId,
          staffId,
        });
      }
    }
  }

  if (pageModel.droppedNoteIds.length > 0) {
    issues.push({
      code: "NOTE_COUNT_LOSS",
      message: `${pageModel.droppedNoteIds.length} note(s) dropped between source and rendered page model`,
      noteIds: pageModel.droppedNoteIds,
    });
  }

  for (const diagnostic of pageModel.layoutDiagnostics) {
    issues.push({
      code: diagnostic.code,
      message: diagnostic.message,
    });
  }

  const braceCount = (firstSystem?.connectors ?? []).filter((c) => c.kind === "brace").length;
  const bracketCount = (firstSystem?.connectors ?? []).filter((c) => c.kind === "bracket").length;

  return {
    ok: issues.length === 0,
    issues,
    snapshot: {
      pageCount: pageModel.pages.length,
      staffCount: firstSystem?.staves.length ?? 0,
      braceCount,
      bracketCount,
      barlineSpanCount: firstSystem?.groupBarlineSpans.length ?? 0,
      totalSourceNotes: pageModel.totalSourceNotes,
      totalRenderedNotes: pageModel.totalRenderedNotes,
      firstSystemNameKind: firstSystem?.nameKind,
      laterSystemNameKinds: allSystems
        .filter((system) => system.systemIndex > 0)
        .map((system) => system.nameKind),
      pageWidth: pageModel.geometry.pageWidth,
      pageHeight: pageModel.pages[0]?.pageHeight ?? pageModel.geometry.pageHeight,
      labelColumnWidth: pageModel.geometry.labelColumnWidth,
      staffStartX: pageModel.geometry.staffStartX,
      staffEndX: pageModel.geometry.staffEndX,
      systemWidth: pageModel.geometry.systemWidth,
      systemHeight: firstSystem?.systemHeight,
      measureWidths: firstSystem?.measureWidths,
      staffYs: firstSystem?.staffYs,
    },
  };
}
