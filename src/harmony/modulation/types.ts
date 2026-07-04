import type { MusicalModel } from "../transposition/types";

/** Kỹ thuật modulation. */
export type ModulationTechnique =
  | "direct"
  | "pivot_chord"
  | "common_tone"
  | "relative"
  | "parallel"
  | "dominant"
  | "subdominant"
  | "sequential";

/** Quan hệ hòa âm giữa hai giá trị nốt. */
export type KeyRelationship =
  | "same"
  | "relative"
  | "parallel"
  | "dominant"
  | "subdominant"
  | "chromatic";

export interface PivotChordCandidate {
  symbol: string;
  romanFrom: string;
  romanTo: string;
  functionFrom: string;
  functionTo: string;
  /** Điểm ưu tiên (cao = pivot tốt hơn) */
  score: number;
  labelVi: string;
}

export interface ModulationStep {
  fromKey: string;
  toKey: string;
  technique: ModulationTechnique;
  distance: number;
  pivotChord?: string;
  labelVi: string;
}

export interface ModulationPlan {
  fromKey: string;
  toKey: string;
  relationship: KeyRelationship;
  recommendedTechnique: ModulationTechnique;
  path: string[];
  steps: ModulationStep[];
  pivotChords: PivotChordCandidate[];
  bestPivot: PivotChordCandidate | null;
  distance: number;
  labelVi: string;
}

export interface ModulationSection {
  startMeasure: number;
  endMeasure: number;
  key: string;
  labelVi: string;
}

export interface ModulationEvent {
  measure: number;
  type: "modulation" | "key_change";
  fromKey: string;
  toKey: string;
  technique: ModulationTechnique;
  pivotChord?: string;
  label: string;
  detail: string;
}

export interface ModulationOptions {
  technique?: ModulationTechnique | "auto";
  pivotMeasure?: number;
  pivotChord?: string;
  preserveMode?: boolean;
  timeSignature?: string;
  measureBeats?: number;
}

export interface ModulationAnalysis {
  measure: number;
  fromKey: string;
  toKey: string;
  chord: string;
  technique: ModulationTechnique;
  pivotChord?: string;
  labelVi: string;
}

export interface ModulationResult {
  model: MusicalModel;
  plan: ModulationPlan;
  sections: ModulationSection[];
  events: ModulationEvent[];
}

export interface PlanModulationOptions {
  preserveMode?: boolean;
}
