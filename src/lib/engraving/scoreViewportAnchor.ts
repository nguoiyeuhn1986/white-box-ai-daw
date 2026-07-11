import type { MeasureId } from "@/types/orchestralScore";
import type { EngravedPagePlan, EngravedSystemPlan } from "@/lib/engraving/engravedSystemPlan";
import {
  findPageIndexForMeasure,
  findSystemPlanForMeasure,
} from "@/lib/engraving/engravedSystemPlan";
import type { ContinuousSystemPlacement } from "@/lib/engraving/continuousViewLayout";
import { findContinuousSystemForMeasure } from "@/lib/engraving/continuousViewLayout";

export type ScoreViewportAnchor = {
  measureId: MeasureId;
  measureIndex: number;
  systemId?: string;
  relativeY: number;
};

export function clampRelativeY(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

export function captureViewportAnchor(input: {
  measureIndex: number;
  measureId: MeasureId;
  systemId?: string;
  relativeY?: number;
}): ScoreViewportAnchor {
  return {
    measureId: input.measureId,
    measureIndex: Math.max(0, Math.floor(input.measureIndex)),
    systemId: input.systemId,
    relativeY: clampRelativeY(input.relativeY ?? 0.2),
  };
}

export function nearestValidMeasureIndex(
  measureIndex: number,
  measureCount: number
): number {
  if (measureCount <= 0) return 0;
  return Math.min(measureCount - 1, Math.max(0, measureIndex));
}

export function resolveAnchorInPageView(input: {
  anchor: ScoreViewportAnchor;
  pages: EngravedPagePlan[];
  measureCount: number;
}): { pageIndex: number; measureIndex: number; system?: EngravedSystemPlan } {
  const measureIndex = nearestValidMeasureIndex(
    input.anchor.measureIndex,
    input.measureCount
  );
  const pageIndex = findPageIndexForMeasure(input.pages, measureIndex);
  const page = input.pages[pageIndex];
  const system =
    page?.systems.find((s) => s.systemId === input.anchor.systemId) ??
    findSystemPlanForMeasure(page?.systems ?? [], measureIndex);
  return { pageIndex, measureIndex, system };
}

export function resolveAnchorInContinuousView(input: {
  anchor: ScoreViewportAnchor;
  systems: ContinuousSystemPlacement[];
  measureCount: number;
}): {
  measureIndex: number;
  system?: ContinuousSystemPlacement;
  scrollTop: number;
} {
  const measureIndex = nearestValidMeasureIndex(
    input.anchor.measureIndex,
    input.measureCount
  );
  const system =
    input.systems.find((s) => s.systemId === input.anchor.systemId) ??
    findContinuousSystemForMeasure(input.systems, measureIndex);
  const scrollTop = system
    ? Math.max(0, system.y - system.height * input.anchor.relativeY)
    : 0;
  return { measureIndex, system, scrollTop };
}

export function measureIdForIndex(
  measures: { id: MeasureId }[],
  measureIndex: number
): MeasureId {
  const safe = nearestValidMeasureIndex(measureIndex, Math.max(1, measures.length));
  return measures[safe]?.id ?? (`measure-${safe}` as MeasureId);
}
