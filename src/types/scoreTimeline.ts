import type { MeasureId } from "@/types/orchestralScore";

export type MeasureDefinition = {
  id: MeasureId;
  order: number;
  implicit: boolean;
  systemBreakBefore?: boolean;
  pageBreakBefore?: boolean;
  legacyOrder?: number;
  /**
   * Effective meter for this measure (synced from score events).
   * Optional for backward-compatible documents; engraving prefers this when set.
   */
  timeSignature?: { numerator: number; denominator: number };
};

export type ScoreTimeline = {
  measures: MeasureDefinition[];
};
