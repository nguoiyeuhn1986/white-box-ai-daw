import type { HarmonySystemId } from "../types";
import type { KeyRelationship } from "../modulation/types";
import type { Note, Tracks } from "@/types/music";

export type HarmonicRecommendationCategory =
  | "next_chord"
  | "cadence"
  | "modulation"
  | "reharmonization"
  | "voice_leading";

export type HarmonicRecommendationAction =
  | "set_chord"
  | "set_progression_tail"
  | "modulate"
  | "insert_chord"
  | "info_only";

export interface HarmonicRecommendationPatch {
  action: HarmonicRecommendationAction;
  measureChords?: Record<number, string>;
  modulateToKey?: string;
}

export interface HarmonicRecommendation {
  id: string;
  category: HarmonicRecommendationCategory;
  titleEn: string;
  titleVi: string;
  chord?: string;
  roman?: string;
  targetKey?: string;
  measure?: number;
  /** Ưu tiên 0–100 */
  priority: number;
  reasonEn: string;
  reasonVi: string;
  patch?: HarmonicRecommendationPatch;
}

export interface HarmonicRecommendationSnapshot {
  key: string;
  activeMeasure: number | null;
  nextMeasure: number;
  recommendations: HarmonicRecommendation[];
  byCategory: Record<HarmonicRecommendationCategory, HarmonicRecommendation[]>;
  summaryEn: string;
  summaryVi: string;
}

export interface HarmonicRecommendationInput {
  key: string;
  harmonySystemId?: HarmonySystemId;
  measureChords: Record<number, string>;
  tracks: Tracks;
  activeMeasure?: number | null;
}
