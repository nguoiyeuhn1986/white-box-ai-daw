import type { HarmonicRecommendation } from "@/harmony/harmonicRecommendation/types";

export type AiSuggestionCategory =
  | "harmony"
  | "counterpoint"
  | "orchestration"
  | "form";

export const AI_SUGGESTION_CATEGORY_LABELS: Record<AiSuggestionCategory, string> = {
  harmony: "Harmony",
  counterpoint: "Counterpoint",
  orchestration: "Orchestration",
  form: "Form",
};

export type AiSuggestionKind =
  | "strong_cadence"
  | "better_modulation"
  | "improve_brass_balance"
  | "delay_climax"
  | "borrow_iv_chord"
  | "improve_cadence"
  | "increase_orchestral_contrast"
  | "reduce_brass_density"
  | "strengthen_climax"
  | "delay_percussion"
  | "improve_transition"
  | "avoid_excessive_repetition";

export type AiSuggestionApplyKind = Extract<
  AiSuggestionKind,
  | "strong_cadence"
  | "better_modulation"
  | "improve_brass_balance"
  | "delay_climax"
  | "borrow_iv_chord"
  | "improve_cadence"
  | "increase_orchestral_contrast"
  | "reduce_brass_density"
  | "strengthen_climax"
  | "delay_percussion"
  | "improve_transition"
  | "avoid_excessive_repetition"
>;

export interface AiSuggestionBeforeAfter {
  /** Human-readable "before" state, e.g. chord row or mixer summary */
  before: string;
  /** Human-readable "after" state */
  after: string;
  /** What dimension changed — chords, mixer, orchestration, … */
  label: string;
}

export interface AiSuggestion {
  id: string;
  kind: AiSuggestionApplyKind;
  category: AiSuggestionCategory;
  title: string;
  /** e.g. m7 → m8: Add V or V7 before tonic resolution */
  actionSummary: string;
  /** Inclusive measure indices (0-based) */
  measureRange: [number, number];
  /** 0–100 confidence score */
  confidence: number;
  stars: number;
  preview: string;
  explain: string;
  reason: string;
  /** Structured reason bullets for card display */
  reasonBullets: string[];
  expectedImprovement: string;
  harmonicRec?: HarmonicRecommendation;
  /** Inline before/after preview so users see exactly what Apply changes */
  beforeAfter?: AiSuggestionBeforeAfter;
}

export interface AiSuggestionCompareSnapshot {
  title: string;
  preview: string;
  explain: string;
  chordsBefore: Record<number, string>;
  chordsAfter: Record<number, string>;
  noteCountsBefore: Record<string, number>;
  noteCountsAfter: Record<string, number>;
  mixerBefore: Record<string, number>;
  mixerAfter: Record<string, number>;
}
