import { generateUnifiedAiSuggestions } from "@/lib/unifiedAiSuggestions";
import type { GlobalSettings, Tracks } from "@/types/music";
import type { ValidationIssue } from "@/types/music";

export type ComposeLiveHintTone = "ok" | "warn" | "suggest";

export interface ComposeLiveHint {
  id: string;
  tone: ComposeLiveHintTone;
  message: string;
  actionable: boolean;
}

const DEFAULT_GLOBAL_SETTINGS: GlobalSettings = {
  key: "C",
  tempo: 120,
  density: 80,
  year: 2024,
  style: "symphonic",
};

function normalizeGlobalSettings(
  settings: { key: string; tempo: number }
): GlobalSettings {
  return { ...DEFAULT_GLOBAL_SETTINGS, ...settings };
}

const DOMINANT_BY_TONIC: Record<string, string> = {
  C: "G",
  G: "D",
  D: "A",
  A: "E",
  E: "B",
  B: "F#",
  F: "C",
  Am: "E",
  Dm: "A",
  Gm: "D",
  Cm: "G",
};

export interface ComposeLiveHintsInput {
  tracks: Tracks;
  globalSettings: { key: string; tempo: number };
  measureChords: Record<number, string>;
  timeSignature: string;
  mixerLevels: { strings: number; woodwinds: number; brass: number; percussion: number };
  harmonySystemId?: string;
  validationIssues: ValidationIssue[];
  activeMeasure: number | null;
}

function hasDominantBeforeMeasure(
  measureChords: Record<number, string>,
  key: string,
  cadenceMeasure: number
): boolean {
  const tonic = key.replace("m", "");
  const dominant = DOMINANT_BY_TONIC[key] ?? DOMINANT_BY_TONIC[tonic] ?? "G";
  const prev = measureChords[cadenceMeasure - 1] ?? measureChords[cadenceMeasure - 2];
  if (!prev) return false;
  const upper = prev.toUpperCase();
  return upper.startsWith(dominant.toUpperCase()) || upper.includes("7");
}

export function buildComposeLiveHints(input: ComposeLiveHintsInput): ComposeLiveHint[] {
  const hints: ComposeLiveHint[] = [];
  const noteCount =
    input.tracks.strings.filter((n) => n.velocity > 0).length +
    input.tracks.woodwinds.filter((n) => n.velocity > 0).length;

  if (noteCount > 0 && input.validationIssues.length === 0) {
    hints.push({
      id: "phrase-balanced",
      tone: "ok",
      message: "Phrase cân bằng",
      actionable: false,
    });
  }

  if (input.validationIssues.length > 0) {
    hints.push({
      id: "voice-leading",
      tone: "warn",
      message: "Voice Leading chưa tối ưu",
      actionable: true,
    });
  }

  const cadenceMeasure =
    input.activeMeasure ??
    Math.max(...Object.keys(input.measureChords).map(Number), 0);
  const cadenceChord = input.measureChords[cadenceMeasure];
  const key = input.globalSettings.key || "C";
  const tonic = key.replace("m", "");

  if (
    cadenceChord &&
    cadenceChord.toUpperCase().startsWith(tonic.toUpperCase()) &&
    cadenceMeasure > 0 &&
    !hasDominantBeforeMeasure(input.measureChords, key, cadenceMeasure)
  ) {
    hints.push({
      id: "dominant-prep",
      tone: "warn",
      message: "Thiếu Dominant Preparation",
      actionable: true,
    });
  }

  const dominant = DOMINANT_BY_TONIC[key] ?? "G";
  const prepMeasure = Math.max(0, cadenceMeasure - 1);
  const missingDominantPrep = hints.some((h) => h.id === "dominant-prep");
  if (
    missingDominantPrep &&
    !input.measureChords[prepMeasure]?.toUpperCase().includes("7")
  ) {
    hints.push({
      id: "v7-suggest",
      tone: "suggest",
      message: `Thêm ${dominant}7 ở ô nhịp ${prepMeasure + 1}`,
      actionable: true,
    });
  }

  const suggestions = generateUnifiedAiSuggestions({
    tracks: input.tracks,
    globalSettings: normalizeGlobalSettings(input.globalSettings),
    measureChords: input.measureChords,
    timeSignature: input.timeSignature,
    mixerLevels: input.mixerLevels,
    harmonySystemId: input.harmonySystemId as never,
  });

  const top = suggestions[0];
  if (top && hints.length < 4) {
    hints.push({
      id: `ai-${top.id}`,
      tone: "suggest",
      message: top.actionSummary,
      actionable: true,
    });
  }

  return hints.slice(0, 4);
}

export function dominantPrepMeasure(input: ComposeLiveHintsInput): number {
  const cadenceMeasure =
    input.activeMeasure ??
    Math.max(...Object.keys(input.measureChords).map(Number), 0);
  return Math.max(0, cadenceMeasure - 1);
}

export function dominantChordSymbol(key: string): string {
  const dominant = DOMINANT_BY_TONIC[key] ?? DOMINANT_BY_TONIC[key.replace("m", "")] ?? "G";
  return `${dominant}7`;
}
