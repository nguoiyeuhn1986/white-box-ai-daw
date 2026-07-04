import type { HarmonySystemId } from "@/harmony/types";
import type { KeyRelationship } from "@/harmony/modulation/types";
import type { HarmonicRecommendationSnapshot } from "@/harmony/harmonicRecommendation/types";
import type { HarmonicTensionAnalysis } from "@/harmony/harmonicTension/types";
export type VoiceLeadingStatus = "good" | "fair" | "poor" | "unknown";

export type HarmonySuggestionAction =
  | "secondary_dominant"
  | "modal_interchange"
  | "borrow_iv"
  | "delay_cadence";

export interface H10HarmonySystemOption {
  id: HarmonySystemId;
  label: string;
}

export interface CircleOfFifthsSlot {
  circleIndex: number;
  majorKey: string;
  minorKey: string;
  isActive: boolean;
  isSuggested: boolean;
}

export interface SuggestedModulation {
  key: string;
  labelEn: string;
  relationship: KeyRelationship;
}

export interface HarmonySuggestion {
  label: string;
  action: HarmonySuggestionAction;
  detail: string;
}

export interface HarmonyTimelineFrameworkSnapshot {
  keyLabel: string;
  key: string;
  modeLabel: string;
  harmonySystemId: HarmonySystemId;
  harmonySystemLabel: string;
  alternativeSystems: H10HarmonySystemOption[];
  timelineRomans: string[];
  timelineDisplay: string;
  chordTimelineDisplay: string;
  cadenceLabel: string;
  currentModulation: string;
  suggestedModulations: SuggestedModulation[];
  circleSlots: CircleOfFifthsSlot[];
  romanNumeralsDisplay: string;
  nextSuggestionChips: string[];
  voiceLeadingStatus: VoiceLeadingStatus;
  voiceLeadingScore: number | null;
  voiceLeadingLabel: string;
  suggestions: HarmonySuggestion[];
  tension: HarmonicTensionAnalysis;
  copilot: HarmonicRecommendationSnapshot;
}
