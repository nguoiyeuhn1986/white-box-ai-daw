import type { Note } from "@/types/music";
import type { MeasureDefinition } from "@/types/scoreTimeline";
import type { ScoreGroup, StaffId } from "@/types/orchestralScore";
import type { OrchestralRenderModel } from "@/lib/engraving/orchestralRenderModel";
import { Renderer } from "vexflow";
import {
  createOrchestralDiagnostic,
  type OrchestralRenderDiagnostic,
} from "@/lib/engraving/vexflow/vexflowDiagnostics";
import {
  buildSystemLayoutForPlan,
  renderOrchestralSystem,
  type OrchestralSystemPlan,
} from "@/lib/engraving/vexflow/vexflowSystemRenderer";
import {
  ORCHESTRAL_PAGE_MIN_HEIGHT,
  ORCHESTRAL_PAGE_WIDTH,
  ORCHESTRAL_SYSTEM_GAP,
  computePageViewGeometry,
  computeSystemVerticalLayout,
  countFamilyBreaks,
  estimateSystemHeight,
  resolvePageMargins,
  type PageMargins,
  type PageViewGeometry,
} from "@/lib/engraving/pageViewLayout";
import {
  buildEngravedSystemPlans,
  packSystemsIntoPages,
  engravedPageToOrchestralPagePlan,
  countNotesInMeasure,
  measuresPerSystemForIndex,
  HIGH_DENSITY_NOTE_THRESHOLD,
  DEFAULT_MEASURES_PER_SYSTEM,
} from "@/lib/engraving/engravedSystemPlan";

export {
  ORCHESTRAL_PAGE_WIDTH,
  ORCHESTRAL_LABEL_COLUMN_WIDTH,
  ORCHESTRAL_SYSTEM_GAP,
  ORCHESTRAL_SINGLE_STAFF_HEIGHT,
  ORCHESTRAL_INTER_STAFF_GAP,
  ORCHESTRAL_GROUP_GAP,
} from "@/lib/engraving/pageViewLayout";

export {
  countNotesInMeasure,
  measuresPerSystemForIndex,
  HIGH_DENSITY_NOTE_THRESHOLD,
  DEFAULT_MEASURES_PER_SYSTEM,
};

/** @deprecated Use estimateSystemHeight / computeSystemVerticalLayout — kept for import compatibility. */
export const ORCHESTRAL_PAGE_HEIGHT = ORCHESTRAL_PAGE_MIN_HEIGHT;
export const DEFAULT_STAFF_SPACING =
  52 /* SINGLE_STAFF_HEIGHT */ + 16; /* INTER_STAFF_GAP */

export type OrchestralPagePlan = {
  pageIndex: number;
  systems: OrchestralSystemPlan[];
};

export type OrchestralPageRenderMeta = {
  geometry: PageViewGeometry;
  pageHeight: number;
  systemHeights: number[];
  staffYsBySystem: number[][];
  measureWidthsBySystem: number[][];
};

export function planOrchestralPages(input: {
  measureCount: number;
  measures: MeasureDefinition[];
  allNotes: Note[];
  measureBeats: number;
  staffCount: number;
  /** Optional family list for more accurate system height estimates. */
  staffFamilies?: OrchestralRenderModel["staves"][number]["family"][];
  /** When provided with groups, uses the shared engraved system planner. */
  renderStaves?: OrchestralRenderModel["staves"];
  groups?: ScoreGroup[];
  /** @deprecated Ignored — vertical spacing comes from pageViewLayout constants. */
  staffSpacing?: number;
  systemSpacing?: number;
  pageHeight?: number;
}): OrchestralPagePlan[] {
  if (input.renderStaves && input.renderStaves.length > 0) {
    const systems = buildEngravedSystemPlans({
      measureCount: input.measureCount,
      measures: input.measures,
      allNotes: input.allNotes,
      measureBeats: input.measureBeats,
      renderStaves: input.renderStaves,
      groups: input.groups ?? [],
    });
    return packSystemsIntoPages({
      systems,
      systemSpacing: input.systemSpacing ?? ORCHESTRAL_SYSTEM_GAP,
      pageHeight: input.pageHeight,
    }).map(engravedPageToOrchestralPagePlan);
  }

  // Lightweight path for callers that only need page packing (no staff layouts).
  const systemSpacing = input.systemSpacing ?? ORCHESTRAL_SYSTEM_GAP;
  const familyBreaks = input.staffFamilies
    ? countFamilyBreaks(input.staffFamilies)
    : Math.max(0, Math.floor(input.staffCount / 8));
  const systemHeight = estimateSystemHeight(input.staffCount, familyBreaks);
  const pageContentHeight = (input.pageHeight ?? ORCHESTRAL_PAGE_MIN_HEIGHT) - 120;
  const maxSystemsPerPage = Math.max(
    1,
    Math.floor(pageContentHeight / (systemHeight + systemSpacing))
  );

  const pages: OrchestralPagePlan[] = [];
  let page: OrchestralPagePlan = { pageIndex: 0, systems: [] };
  pages.push(page);

  let measureIndex = 0;
  let systemIndex = 0;
  let isFirstSystemInScore = true;

  while (measureIndex < input.measureCount) {
    const measureDef = input.measures[measureIndex];
    if (measureDef?.pageBreakBefore && page.systems.length > 0) {
      page = { pageIndex: pages.length, systems: [] };
      pages.push(page);
    }

    const density = countNotesInMeasure(input.allNotes, measureIndex, input.measureBeats);
    const span = measuresPerSystemForIndex(
      measureIndex,
      input.measureCount,
      input.measures,
      density
    );
    const measureIndices: number[] = [];
    for (let i = 0; i < span && measureIndex + i < input.measureCount; i++) {
      measureIndices.push(measureIndex + i);
    }

    page.systems.push({
      systemIndex,
      measureIndices,
      isFirstSystemOnPage: page.systems.length === 0,
      isFirstSystemInScore,
    });

    systemIndex += 1;
    isFirstSystemInScore = false;
    measureIndex += measureIndices.length;

    if (page.systems.length >= maxSystemsPerPage && measureIndex < input.measureCount) {
      page = { pageIndex: pages.length, systems: [] };
      pages.push(page);
    }
  }

  return pages;
}

export function resolveOrchestralTimeSignature(
  model: OrchestralRenderModel
): string {
  for (const entry of model.scoreEvents) {
    if (entry.event.type === "timeSignature") {
      return `${entry.event.payload.numerator}/${entry.event.payload.denominator}`;
    }
  }
  return "4/4";
}

/**
 * @deprecated Phase 2E.6 — live Page View uses IncrementalPageScoreSurface
 * with shared system artifacts. Kept for smoke/fixture helpers.
 */
export function renderOrchestralScorePage(input: {
  pagePlan: OrchestralPagePlan;
  model: OrchestralRenderModel;
  groups: ScoreGroup[];
  notesByStaff: Map<StaffId, Note[]>;
  container: HTMLDivElement;
  documentMeasures: MeasureDefinition[];
  /** @deprecated Ignored — vertical spacing comes from pageViewLayout. */
  staffSpacing?: number;
  systemSpacing?: number;
  pageMargins?: Partial<PageMargins>;
  pageWidth?: number;
  title?: string;
  composer?: string;
  onMeta?: (meta: OrchestralPageRenderMeta) => void;
}): OrchestralRenderDiagnostic | null {
  if (input.model.staves.length === 0) {
    return createOrchestralDiagnostic("INVALID_RENDER_MODEL", "No visible staves to render");
  }

  if (input.model.pitchDisplay === "transposed") {
    return createOrchestralDiagnostic(
      "UNSUPPORTED_PITCH_DISPLAY",
      "Transposed pitch display is not supported in Phase 2C"
    );
  }

  const margins = resolvePageMargins(input.pageMargins);
  const systemSpacing = input.systemSpacing ?? ORCHESTRAL_SYSTEM_GAP;
  const timeSignature = resolveOrchestralTimeSignature(input.model);
  const measuresPerSystem = Math.max(
    1,
    ...input.pagePlan.systems.map((system) => system.measureIndices.length)
  );
  const baseGeometry = computePageViewGeometry({
    pageWidth: input.pageWidth ?? ORCHESTRAL_PAGE_WIDTH,
    margins,
    measuresInSystem: measuresPerSystem,
  });

  let estimatedY = margins.top;
  if (input.pagePlan.pageIndex === 0 && (input.title || input.composer)) {
    estimatedY += 56;
  }
  for (const systemPlan of input.pagePlan.systems) {
    const systemLayout = buildSystemLayoutForPlan(
      systemPlan.systemIndex,
      input.model.staves,
      input.groups
    );
    const vertical = computeSystemVerticalLayout(systemLayout.staves, estimatedY);
    estimatedY += vertical.systemHeight + systemSpacing;
  }
  const pageHeight = Math.max(ORCHESTRAL_PAGE_MIN_HEIGHT, estimatedY + margins.bottom);

  input.container.innerHTML = "";
  const renderer = new Renderer(input.container, Renderer.Backends.SVG);
  renderer.resize(baseGeometry.pageWidth, pageHeight);
  const ctx = renderer.getContext();
  ctx.setFillStyle("#1a1a1a");
  ctx.setStrokeStyle("#1a1a1a");

  let yCursor = margins.top;

  if (input.pagePlan.pageIndex === 0 && (input.title || input.composer)) {
    ctx.setFont("Times New Roman", 18, "bold");
    if (input.title) ctx.fillText(input.title, margins.left, yCursor + 18);
    yCursor += 28;
    if (input.composer) {
      ctx.setFont("Times New Roman", 12, "normal");
      ctx.fillText(input.composer, margins.left, yCursor + 12);
    }
    yCursor += 28;
  }

  const systemHeights: number[] = [];
  const staffYsBySystem: number[][] = [];
  const measureWidthsBySystem: number[][] = [];
  let lastGeometry = baseGeometry;

  for (const systemPlan of input.pagePlan.systems) {
    const systemLayout = buildSystemLayoutForPlan(
      systemPlan.systemIndex,
      input.model.staves,
      input.groups
    );

    const geometry = computePageViewGeometry({
      pageWidth: baseGeometry.pageWidth,
      pageHeight,
      margins,
      measuresInSystem: systemPlan.measureIndices.length,
    });
    lastGeometry = geometry;

    const result = renderOrchestralSystem({
      plan: systemPlan,
      systemLayout,
      renderEvents: input.model.scoreEvents,
      documentMeasures: input.documentMeasures,
      notesByStaff: input.notesByStaff,
      timeSignature,
      ctx,
      yStart: yCursor,
      geometry,
    });

    if (result.diagnostic) {
      return result.diagnostic;
    }

    systemHeights.push(result.height);
    staffYsBySystem.push(result.staffYs);
    measureWidthsBySystem.push(geometry.measureWidths);
    yCursor += result.height + systemSpacing;
  }

  ctx.setFont("Times New Roman", 10, "normal");
  ctx.fillText(
    String(input.pagePlan.pageIndex + 1),
    baseGeometry.pageWidth - margins.right - 12,
    pageHeight - margins.bottom
  );

  input.onMeta?.({
    geometry: { ...lastGeometry, pageHeight },
    pageHeight,
    systemHeights,
    staffYsBySystem,
    measureWidthsBySystem,
  });

  return null;
}

export function collectAllRenderNotes(notesByStaff: Map<StaffId, Note[]>): Note[] {
  return [...notesByStaff.values()].flat();
}

export function totalOrchestralPages(plans: OrchestralPagePlan[]): number {
  return Math.max(1, plans.length);
}
