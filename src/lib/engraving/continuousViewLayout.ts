import type { EngravedSystemPlan } from "@/lib/engraving/engravedSystemPlan";
import {
  ORCHESTRAL_DEFAULT_MARGINS,
  ORCHESTRAL_LABEL_COLUMN_WIDTH,
  ORCHESTRAL_PAGE_WIDTH,
  computePageViewGeometry,
  type PageMargins,
  type PageViewGeometry,
} from "@/lib/engraving/pageViewLayout";

export const CONTINUOUS_SYSTEM_GAP = 80;
export const CONTINUOUS_EXPLICIT_PAGE_BREAK_GAP = 150;
export const CONTINUOUS_TOP_PADDING = 40;
export const CONTINUOUS_BOTTOM_PADDING = 48;
export const CONTINUOUS_TITLE_BLOCK_HEIGHT = 56;

export type ContinuousSystemPlacement = {
  systemId: string;
  systemIndex: number;
  y: number;
  height: number;
  startMeasureIndex: number;
  endMeasureIndex: number;
  measureIndices: number[];
  isExplicitPageBreakBoundary: boolean;
  isFirstSystemInScore: boolean;
};

export type ContinuousViewLayout = {
  width: number;
  contentHeight: number;
  topPadding: number;
  bottomPadding: number;
  systemGap: number;
  explicitPageBreakGap: number;
  geometry: PageViewGeometry;
  systems: ContinuousSystemPlacement[];
  titleBlockHeight: number;
};

export function buildContinuousViewLayout(input: {
  systemPlans: EngravedSystemPlan[];
  viewportWidth?: number;
  pageMargins?: Partial<PageMargins>;
  includeTitleBlock?: boolean;
}): ContinuousViewLayout {
  const margins = {
    ...ORCHESTRAL_DEFAULT_MARGINS,
    ...input.pageMargins,
  };
  const width = Math.max(
    ORCHESTRAL_PAGE_WIDTH,
    Math.floor(input.viewportWidth ?? ORCHESTRAL_PAGE_WIDTH)
  );
  const maxMeasures = Math.max(
    1,
    ...input.systemPlans.map((plan) => plan.measureIndices.length),
    1
  );
  const geometry = computePageViewGeometry({
    pageWidth: width,
    margins,
    labelColumnWidth: ORCHESTRAL_LABEL_COLUMN_WIDTH,
    measuresInSystem: maxMeasures,
  });

  const titleBlockHeight = input.includeTitleBlock === false ? 0 : CONTINUOUS_TITLE_BLOCK_HEIGHT;
  const systems: ContinuousSystemPlacement[] = [];
  let y = CONTINUOUS_TOP_PADDING + titleBlockHeight;

  for (let i = 0; i < input.systemPlans.length; i++) {
    const plan = input.systemPlans[i]!;
    const gapBefore =
      i === 0
        ? 0
        : plan.isExplicitPageBreakBefore
          ? CONTINUOUS_EXPLICIT_PAGE_BREAK_GAP
          : CONTINUOUS_SYSTEM_GAP;
    if (i > 0) {
      y += gapBefore;
    }

    systems.push({
      systemId: plan.systemId,
      systemIndex: plan.systemIndex,
      y,
      height: plan.contentHeight,
      startMeasureIndex: plan.startMeasureIndex,
      endMeasureIndex: plan.endMeasureIndex,
      measureIndices: plan.measureIndices,
      isExplicitPageBreakBoundary: plan.isExplicitPageBreakBefore,
      isFirstSystemInScore: plan.isFirstSystemInScore,
    });

    y += plan.contentHeight;
  }

  const contentHeight =
    systems.length === 0
      ? CONTINUOUS_TOP_PADDING + titleBlockHeight + CONTINUOUS_BOTTOM_PADDING
      : y + CONTINUOUS_BOTTOM_PADDING;

  return {
    width,
    contentHeight,
    topPadding: CONTINUOUS_TOP_PADDING,
    bottomPadding: CONTINUOUS_BOTTOM_PADDING,
    systemGap: CONTINUOUS_SYSTEM_GAP,
    explicitPageBreakGap: CONTINUOUS_EXPLICIT_PAGE_BREAK_GAP,
    geometry,
    systems,
    titleBlockHeight,
  };
}

export function findContinuousSystemForMeasure(
  systems: ContinuousSystemPlacement[],
  measureIndex: number
): ContinuousSystemPlacement | undefined {
  return systems.find(
    (system) =>
      measureIndex >= system.startMeasureIndex &&
      measureIndex <= system.endMeasureIndex
  );
}

export function findClosestSystemAtScrollOffset(
  systems: ContinuousSystemPlacement[],
  scrollTop: number,
  viewportHeight = 400
): ContinuousSystemPlacement | undefined {
  if (systems.length === 0) return undefined;
  const center = scrollTop + viewportHeight * 0.35;
  let best = systems[0]!;
  let bestDist = Math.abs(best.y - center);
  for (const system of systems) {
    const mid = system.y + system.height / 2;
    const dist = Math.abs(mid - center);
    if (dist < bestDist) {
      best = system;
      bestDist = dist;
    }
  }
  return best;
}

export type ScrollAlignment = "start" | "center" | "nearest";

export function getSystemAnchorOffset(
  system: ContinuousSystemPlacement,
  alignment: ScrollAlignment,
  viewportHeight: number
): number {
  if (alignment === "center") {
    return Math.max(0, system.y - Math.max(0, (viewportHeight - system.height) / 2));
  }
  if (alignment === "nearest") {
    return system.y;
  }
  return system.y;
}
