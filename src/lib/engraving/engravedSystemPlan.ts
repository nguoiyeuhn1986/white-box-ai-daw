import type { Note } from "@/types/music";
import type { MeasureDefinition } from "@/types/scoreTimeline";
import type { InstrumentFamily, MeasureId } from "@/types/orchestralScore";
import type { SystemStaffLayout } from "@/lib/engraving/engravingLayoutTypes";
import type { RenderStaff } from "@/lib/engraving/orchestralRenderModel";
import { buildSystemStaffLayout } from "@/lib/engraving/systemStaffLayout";
import {
  ORCHESTRAL_SYSTEM_GAP,
  countFamilyBreaks,
  estimateSystemHeight,
} from "@/lib/engraving/pageViewLayout";

export const HIGH_DENSITY_NOTE_THRESHOLD = 8;
export const DEFAULT_MEASURES_PER_SYSTEM = 2;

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

export type EngravedSystemPlan = {
  systemId: string;
  systemIndex: number;
  startMeasureIndex: number;
  endMeasureIndex: number;
  measureIds: MeasureId[];
  measureIndices: number[];
  staffLayout: SystemStaffLayout;
  contentHeight: number;
  topPadding: number;
  bottomPadding: number;
  eventDensity: number;
  isExplicitPageBreakBefore: boolean;
  isFirstSystemInScore: boolean;
};

export type EngravedPagePlan = {
  pageIndex: number;
  systems: EngravedSystemPlan[];
};

/** Stable system identity from measure range (not array position alone). */
export function makeSystemId(
  startMeasureIndex: number,
  endMeasureIndex: number
): string {
  return `sys-m${startMeasureIndex}-${endMeasureIndex}`;
}

export function buildEngravedSystemPlans(input: {
  measureCount: number;
  measures: MeasureDefinition[];
  allNotes: Note[];
  measureBeats: number;
  renderStaves: RenderStaff[];
  groups: Parameters<typeof buildSystemStaffLayout>[0]["groups"];
}): EngravedSystemPlan[] {
  const staffCount = input.renderStaves.length;
  const familyBreaks = countFamilyBreaks(
    input.renderStaves.map((staff) => staff.family as InstrumentFamily)
  );
  const contentHeight = estimateSystemHeight(staffCount, familyBreaks);

  const plans: EngravedSystemPlan[] = [];
  let measureIndex = 0;
  let systemIndex = 0;
  let isFirstSystemInScore = true;

  while (measureIndex < input.measureCount) {
    const measureDef = input.measures[measureIndex];
    const isExplicitPageBreakBefore = Boolean(
      measureDef?.pageBreakBefore && systemIndex > 0
    );

    const density = countNotesInMeasure(
      input.allNotes,
      measureIndex,
      input.measureBeats
    );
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
    const startMeasureIndex = measureIndices[0]!;
    const endMeasureIndex = measureIndices[measureIndices.length - 1]!;
    const measureIds = measureIndices.map((index) => {
      const def = input.measures[index];
      return (def?.id ?? (`measure-${index}` as MeasureId)) as MeasureId;
    });

    const staffLayout = buildSystemStaffLayout({
      systemIndex,
      renderStaves: input.renderStaves,
      groups: input.groups,
    });

    plans.push({
      systemId: makeSystemId(startMeasureIndex, endMeasureIndex),
      systemIndex,
      startMeasureIndex,
      endMeasureIndex,
      measureIds,
      measureIndices,
      staffLayout,
      contentHeight,
      topPadding: 32,
      bottomPadding: 32,
      eventDensity: density,
      isExplicitPageBreakBefore,
      isFirstSystemInScore,
    });

    systemIndex += 1;
    isFirstSystemInScore = false;
    measureIndex += measureIndices.length;
  }

  return plans;
}

export function packSystemsIntoPages(input: {
  systems: EngravedSystemPlan[];
  systemSpacing?: number;
  pageHeight?: number;
}): EngravedPagePlan[] {
  const systemSpacing = input.systemSpacing ?? ORCHESTRAL_SYSTEM_GAP;
  const pageContentHeight = (input.pageHeight ?? 1400) - 120;
  const pages: EngravedPagePlan[] = [];
  let page: EngravedPagePlan = { pageIndex: 0, systems: [] };
  pages.push(page);

  for (const system of input.systems) {
    if (system.isExplicitPageBreakBefore && page.systems.length > 0) {
      page = { pageIndex: pages.length, systems: [] };
      pages.push(page);
    }

    const nextHeight =
      page.systems.reduce((sum, s) => sum + s.contentHeight + systemSpacing, 0) +
      system.contentHeight;
    if (page.systems.length > 0 && nextHeight > pageContentHeight) {
      page = { pageIndex: pages.length, systems: [] };
      pages.push(page);
    }

    page.systems.push(system);
  }

  return pages;
}

export function findSystemPlanForMeasure(
  systems: EngravedSystemPlan[],
  measureIndex: number
): EngravedSystemPlan | undefined {
  return systems.find(
    (system) =>
      measureIndex >= system.startMeasureIndex &&
      measureIndex <= system.endMeasureIndex
  );
}

export function findPageIndexForSystem(
  pages: EngravedPagePlan[],
  systemId: string
): number {
  const index = pages.findIndex((page) =>
    page.systems.some((system) => system.systemId === systemId)
  );
  return index >= 0 ? index : 0;
}

export function findPageIndexForMeasure(
  pages: EngravedPagePlan[],
  measureIndex: number
): number {
  const index = pages.findIndex((page) =>
    page.systems.some(
      (system) =>
        measureIndex >= system.startMeasureIndex &&
        measureIndex <= system.endMeasureIndex
    )
  );
  return index >= 0 ? index : 0;
}

export function engravedPageToOrchestralPagePlan(page: EngravedPagePlan): {
  pageIndex: number;
  systems: {
    systemIndex: number;
    measureIndices: number[];
    isFirstSystemOnPage: boolean;
    isFirstSystemInScore: boolean;
  }[];
} {
  return {
    pageIndex: page.pageIndex,
    systems: page.systems.map((system, index) => ({
      systemIndex: system.systemIndex,
      measureIndices: system.measureIndices,
      isFirstSystemOnPage: index === 0,
      isFirstSystemInScore: system.isFirstSystemInScore,
    })),
  };
}
