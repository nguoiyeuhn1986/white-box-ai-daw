import type { KeyMode } from "../circleOfFifths/types";

/** Thang dùng cho phân tích số La Mã */
export type RomanScaleMode = "major" | "natural_minor" | "harmonic_minor";

export type TriadQuality = "major" | "minor" | "diminished" | "augmented";

export type HarmonicFunction = "T" | "S" | "D" | "other";

export interface ParsedRoman {
  raw: string;
  degree: number;
  /** Semitone lệch so với bậc thang diatonic (−2…+2) */
  alteration: number;
  quality: TriadQuality;
  extension: string | null;
  case: "upper" | "lower";
}

export interface RomanAnalysis {
  roman: string;
  degree: number;
  alteration: number;
  quality: TriadQuality;
  rootPitchClass: number;
  chordSymbol: string;
  function: HarmonicFunction;
  functionVi: string;
  isDiatonic: boolean;
  labelVi: string;
}

export interface DiatonicRomanEntry {
  degree: number;
  roman: string;
  rootPitchClass: number;
  chordSymbol: string;
  quality: TriadQuality;
  function: HarmonicFunction;
  functionVi: string;
}
