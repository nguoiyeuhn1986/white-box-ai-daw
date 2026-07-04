import type { ChordDisplayMode } from "@/lib/chordTimelineDisplay";

export type HarmonyDisplayMode = ChordDisplayMode;

export const HARMONY_DISPLAY_MODES: HarmonyDisplayMode[] = [
  "roman",
  "functional",
  "jazz",
];

export const HARMONY_DISPLAY_MODE_LABELS: Record<HarmonyDisplayMode, string> = {
  roman: "Roman Numerals",
  functional: "Functional",
  jazz: "Jazz Symbols",
};

export interface HarmonyTimelineMeasureCell {
  measure: number;
  chord: string;
  roman: string;
  functional: string;
  jazz: string;
  secondaryDominant: string | null;
  modalMixture: string | null;
  borrowed: string | null;
  modulation: string | null;
  cadence: string | null;
  tension: number;
  voiceLeadingScore: number;
  parallelMotion: string | null;
  warnings: string[];
}

export interface HarmonyTimelineModel {
  homeKey: string;
  measureCount: number;
  cells: HarmonyTimelineMeasureCell[];
  globalVoiceLeadingScore: number | null;
  globalVoiceLeadingLabel: string;
  modulationSummary: string;
  suggestionTags: string[];
}
