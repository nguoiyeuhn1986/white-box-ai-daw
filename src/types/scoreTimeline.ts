import type { MeasureId } from "@/types/orchestralScore";

export type MeasureDefinition = {
  id: MeasureId;
  order: number;
  implicit: boolean;
  systemBreakBefore?: boolean;
  pageBreakBefore?: boolean;
  legacyOrder?: number;
};

export type ScoreTimeline = {
  measures: MeasureDefinition[];
};
