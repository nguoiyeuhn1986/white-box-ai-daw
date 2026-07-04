export type HarmonicEventType = "cadence" | "modulation" | "key_change";

export interface HarmonicTimelineCell {
  measure: number;
  chord: string;
  impliedKey: string;
}

export interface HarmonicTimelineEvent {
  measure: number;
  type: HarmonicEventType;
  label: string;
  detail: string;
}

export interface HarmonicTimelineAnalysis {
  cells: HarmonicTimelineCell[];
  events: HarmonicTimelineEvent[];
  homeKey: string;
  measureCount: number;
}
