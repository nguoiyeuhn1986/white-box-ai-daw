import type { EngravedPagePlan, EngravedSystemPlan } from "@/lib/engraving/engravedSystemPlan";
import type { ContinuousSystemPlacement } from "@/lib/engraving/continuousViewLayout";
import {
  ORCHESTRAL_PAGE_MIN_HEIGHT,
  ORCHESTRAL_PAGE_WIDTH,
  ORCHESTRAL_SYSTEM_GAP,
  resolvePageMargins,
  type PageMargins,
} from "@/lib/engraving/pageViewLayout";

export const PAGE_TITLE_BLOCK_HEIGHT = 56;

export type PageSystemPlacement = ContinuousSystemPlacement & {
  pageIndex: number;
  isFirstSystemOnPage: boolean;
};

export type PageViewSystemLayout = {
  pageIndex: number;
  width: number;
  pageHeight: number;
  titleBlockHeight: number;
  systemGap: number;
  systems: PageSystemPlacement[];
};

/**
 * Stack systems for one page in page-local coordinates (y starts at 0 for
 * each system slot host; absolute `y` is for page composition).
 */
export function buildPageViewSystemLayout(input: {
  page: EngravedPagePlan;
  pageMargins?: Partial<PageMargins>;
  pageWidth?: number;
  systemSpacing?: number;
  includeTitleBlock?: boolean;
}): PageViewSystemLayout {
  const margins = resolvePageMargins(input.pageMargins);
  const width = input.pageWidth ?? ORCHESTRAL_PAGE_WIDTH;
  const systemGap = input.systemSpacing ?? ORCHESTRAL_SYSTEM_GAP;
  const includeTitle =
    Boolean(input.includeTitleBlock) && input.page.pageIndex === 0;
  const titleBlockHeight = includeTitle ? PAGE_TITLE_BLOCK_HEIGHT : 0;

  let y = margins.top + titleBlockHeight;
  const systems: PageSystemPlacement[] = [];

  for (let i = 0; i < input.page.systems.length; i++) {
    const engraved = input.page.systems[i]!;
    const height = Math.max(1, Math.ceil(engraved.contentHeight));
    systems.push({
      systemId: engraved.systemId,
      systemIndex: engraved.systemIndex,
      y,
      height,
      startMeasureIndex: engraved.startMeasureIndex,
      endMeasureIndex: engraved.endMeasureIndex,
      measureIndices: engraved.measureIndices,
      isExplicitPageBreakBoundary: false,
      isFirstSystemInScore: engraved.isFirstSystemInScore,
      pageIndex: input.page.pageIndex,
      isFirstSystemOnPage: i === 0,
    });
    y += height + systemGap;
  }

  const pageHeight = Math.max(
    ORCHESTRAL_PAGE_MIN_HEIGHT,
    y + margins.bottom
  );

  return {
    pageIndex: input.page.pageIndex,
    width,
    pageHeight,
    titleBlockHeight,
    systemGap,
    systems,
  };
}

/** Placement usable by renderOrchestralSystemArtifact (yStart is always 0). */
export function toArtifactPlacement(
  placement: PageSystemPlacement
): ContinuousSystemPlacement {
  return {
    systemId: placement.systemId,
    systemIndex: placement.systemIndex,
    y: 0,
    height: placement.height,
    startMeasureIndex: placement.startMeasureIndex,
    endMeasureIndex: placement.endMeasureIndex,
    measureIndices: placement.measureIndices,
    isExplicitPageBreakBoundary: placement.isExplicitPageBreakBoundary,
    isFirstSystemInScore: placement.isFirstSystemInScore,
  };
}

export function findEngravedOnPage(
  page: EngravedPagePlan,
  systemId: string
): EngravedSystemPlan | undefined {
  return page.systems.find((system) => system.systemId === systemId);
}
