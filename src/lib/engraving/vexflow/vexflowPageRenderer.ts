import type { Note } from "@/types/music";
import type { MeasureDefinition } from "@/types/scoreTimeline";
import type { ScoreGroup, StaffId } from "@/types/orchestralScore";
import type { OrchestralRenderModel } from "@/lib/engraving/orchestralRenderModel";
import { Renderer } from "vexflow";
import { SCORE_PADDING_LEFT, STAVE_WIDTH } from "@/lib/notationUtils";
import {
  createOrchestralDiagnostic,
  type OrchestralRenderDiagnostic,
} from "@/lib/engraving/vexflow/vexflowDiagnostics";
import {
  buildSystemLayoutForPlan,
  renderOrchestralSystem,
  type OrchestralSystemPlan,
} from "@/lib/engraving/vexflow/vexflowSystemRenderer";

export const ORCHESTRAL_PAGE_WIDTH = 820;
export const ORCHESTRAL_PAGE_HEIGHT = 1056;
export const ORCHESTRAL_LABEL_COLUMN_WIDTH = 72;
export const ORCHESTRAL_SYSTEM_GAP = 48;
export const DEFAULT_STAFF_SPACING = 72;
export const HIGH_DENSITY_NOTE_THRESHOLD = 8;
export const DEFAULT_MEASURES_PER_SYSTEM = 2;

export type OrchestralPagePlan = {
  pageIndex: number;
  systems: OrchestralSystemPlan[];
};

export function countNotesInMeasure(
  notes: Note[],
  measureIndex: number,
  measureBeats: number
): number {
  const start = measureIndex * measureBeats;
  const end = start + measureBeats;
  return notes.filter(
    (note) => note.velocity > 0 && note.time >= start - 0.001 && note.time < end - 0.001
  ).length;
}

export function measuresPerSystemForIndex(
  measureIndex: number,
  measureCount: number,
  measures: MeasureDefinition[],
  noteCount: number
): number {
  if (measureIndex >= measureCount) return 0;
  if (noteCount >= HIGH_DENSITY_NOTE_THRESHOLD) return 1;
  const next = measures[measureIndex + 1];
  if (next?.systemBreakBefore) return 1;
  if (measureIndex + 1 >= measureCount) return 1;
  return DEFAULT_MEASURES_PER_SYSTEM;
}

export function planOrchestralPages(input: {
  measureCount: number;
  measures: MeasureDefinition[];
  allNotes: Note[];
  measureBeats: number;
  staffCount: number;
  staffSpacing?: number;
  systemSpacing?: number;
}): OrchestralPagePlan[] {
  const staffSpacing = input.staffSpacing ?? DEFAULT_STAFF_SPACING;
  const systemSpacing = input.systemSpacing ?? ORCHESTRAL_SYSTEM_GAP;
  const systemHeight = input.staffCount * staffSpacing + 24;
  const maxSystemsPerPage = Math.max(
    1,
    Math.floor((ORCHESTRAL_PAGE_HEIGHT - 120) / (systemHeight + systemSpacing))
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

export function renderOrchestralScorePage(input: {
  pagePlan: OrchestralPagePlan;
  model: OrchestralRenderModel;
  groups: ScoreGroup[];
  notesByStaff: Map<StaffId, Note[]>;
  container: HTMLDivElement;
  documentMeasures: MeasureDefinition[];
  staffSpacing?: number;
  systemSpacing?: number;
  pageMargins?: { top: number; right: number; bottom: number; left: number };
  title?: string;
  composer?: string;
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

  const margins = input.pageMargins ?? { top: 40, right: 40, bottom: 40, left: 40 };
  const staffSpacing = input.staffSpacing ?? DEFAULT_STAFF_SPACING;
  const systemSpacing = input.systemSpacing ?? ORCHESTRAL_SYSTEM_GAP;
  const timeSignature = resolveOrchestralTimeSignature(input.model);
  const measuresPerSystem = Math.max(
    1,
    ...input.pagePlan.systems.map((system) => system.measureIndices.length)
  );
  const pageWidth = Math.max(
    ORCHESTRAL_PAGE_WIDTH,
    margins.left + ORCHESTRAL_LABEL_COLUMN_WIDTH + SCORE_PADDING_LEFT + measuresPerSystem * STAVE_WIDTH + margins.right
  );

  input.container.innerHTML = "";
  const renderer = new Renderer(input.container, Renderer.Backends.SVG);
  renderer.resize(pageWidth, ORCHESTRAL_PAGE_HEIGHT);
  const ctx = renderer.getContext();
  ctx.setFillStyle("#1a1a1a");
  ctx.setStrokeStyle("#1a1a1a");

  let yCursor = margins.top;

  if (input.pagePlan.pageIndex === 0 && (input.title || input.composer)) {
    ctx.setFont("Arial", 16, "bold");
    if (input.title) ctx.fillText(input.title, margins.left, yCursor + 16);
    yCursor += 24;
    if (input.composer) {
      ctx.setFont("Arial", 12, "normal");
      ctx.fillText(input.composer, margins.left, yCursor + 12);
    }
    yCursor += 32;
  }

  for (const systemPlan of input.pagePlan.systems) {
    const systemLayout = buildSystemLayoutForPlan(
      systemPlan.systemIndex,
      input.model.staves,
      input.groups
    );

    const result = renderOrchestralSystem({
      plan: systemPlan,
      systemLayout,
      renderEvents: input.model.scoreEvents,
      documentMeasures: input.documentMeasures,
      notesByStaff: input.notesByStaff,
      timeSignature,
      ctx,
      yStart: yCursor,
      staffSpacing,
      labelX: margins.left,
    });

    if (result.diagnostic) {
      return result.diagnostic;
    }

    yCursor += result.height + systemSpacing;
  }

  ctx.setFont("Arial", 10, "normal");
  ctx.fillText(String(input.pagePlan.pageIndex + 1), pageWidth - margins.right - 12, ORCHESTRAL_PAGE_HEIGHT - margins.bottom);

  return null;
}

export function collectAllRenderNotes(notesByStaff: Map<StaffId, Note[]>): Note[] {
  return [...notesByStaff.values()].flat();
}

export function totalOrchestralPages(plans: OrchestralPagePlan[]): number {
  return Math.max(1, plans.length);
}
