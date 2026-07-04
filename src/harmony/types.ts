import type { Note } from "@/types/music";

/** Registered harmony system identifiers (Open/Closed — extend via factory registration). */
export type HarmonySystemId =
  | "classical_common_practice"
  | "functional"
  | "modal"
  | "jazz"
  | "asian_japanese"
  | "asian_chinese"
  | "asian_vietnamese"
  | "asian_indian"
  | "asian_arabic"
  | "asian_persian";

export interface HarmonyContext {
  key: string;
  melody?: Note[];
  /** Optional mode name for modal system (e.g. "dorian"). */
  mode?: string;
}

export interface ScaleResult {
  pitchClasses: number[];
  label: string;
  /** Root pitch class 0–11 */
  tonic: number;
}

export interface ChordDefinition {
  symbol: string;
  roman: string;
  pitchClasses: number[];
  root: number;
}

export interface CadenceResult {
  type:
    | "authentic"
    | "plagal"
    | "deceptive"
    | "half"
    | "modal"
    | "jazz_turnaround"
    | "asian";
  label: string;
  degrees: string[];
  chords: string[];
}

export interface ProgressionResult {
  chords: string[];
  romans: string[];
  /** Measure-aligned when melody length is known */
  length: number;
}

export interface HarmonyAnalysisResult {
  systemId: HarmonySystemId;
  key: string;
  detectedChords: string[];
  cadence?: CadenceResult;
  progressionQuality: number;
  voiceLeadingHints: string[];
  /** 0–100 */
  score: number;
  details: Record<string, string | number | boolean>;
}

export interface HarmonizeOptions {
  systemId?: HarmonySystemId;
}
