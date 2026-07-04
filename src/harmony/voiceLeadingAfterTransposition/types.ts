import type { HarmonizationResult } from "@/types/music";

export type SatbVoice = "soprano" | "alto" | "tenor" | "bass";

export type VoiceLeadingIssueKind =
  | "parallel_fifth"
  | "parallel_octave"
  | "voice_crossing"
  | "large_leap"
  | "leading_tone_down"
  | "range_violation";

export interface VoiceLeadingIssue {
  kind: VoiceLeadingIssueKind;
  step: number;
  voiceA: SatbVoice;
  voiceB?: SatbVoice;
  messageVi: string;
  severity: "error" | "warning";
}

export interface VoiceLeadingAnalysis {
  issues: VoiceLeadingIssue[];
  /** 0–100 */
  score: number;
  hints: string[];
}

export interface VoiceLeadingInput {
  voices: HarmonizationResult;
  hints?: string[];
}

export interface VoiceLeadingRepairOptions {
  maxPasses?: number;
  respell?: boolean;
}

export interface VoiceLeadingAfterTranspositionResult {
  voices: HarmonizationResult;
  analysis: VoiceLeadingAnalysis;
  repaired: boolean;
  fixesApplied: number;
  hints: string[];
  oldKey: string;
  newKey: string;
}
