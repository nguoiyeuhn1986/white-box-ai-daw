import { getMeasureCount, parseTimeSignature } from "@/lib/notationUtils";
import type { AiSuggestionApplyKind, AiSuggestionCategory } from "@/types/aiSuggestions";
import type { HarmonicRecommendation } from "@/harmony/harmonicRecommendation/types";
import type { AiSuggestionsInput } from "@/lib/aiSuggestions";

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

export function formatMeasureRange(range: [number, number]): string {
  const [start, end] = range;
  if (start === end) return `m${start + 1}`;
  return `m${start + 1} → m${end + 1}`;
}

export function categoryForKind(kind: AiSuggestionApplyKind): AiSuggestionCategory {
  switch (kind) {
    case "improve_cadence":
    case "strong_cadence":
    case "borrow_iv_chord":
    case "better_modulation":
    case "improve_transition":
      return "harmony";
    case "avoid_excessive_repetition":
      return "counterpoint";
    case "increase_orchestral_contrast":
    case "reduce_brass_density":
    case "improve_brass_balance":
    case "strengthen_climax":
    case "delay_percussion":
    case "delay_climax":
      return "orchestration";
    default:
      return "form";
  }
}

export function categoryForHarmonicRec(
  rec: HarmonicRecommendation
): AiSuggestionCategory {
  if (rec.category === "voice_leading") return "counterpoint";
  if (
    rec.category === "next_chord" ||
    rec.category === "cadence" ||
    rec.category === "modulation" ||
    rec.category === "reharmonization"
  ) {
    return "harmony";
  }
  return "form";
}

function chordMeasures(measureChords: Record<number, string>): number[] {
  return Object.keys(measureChords)
    .map(Number)
    .filter((m) => measureChords[m]?.trim())
    .sort((a, b) => a - b);
}

export function measureRangeForKind(
  kind: AiSuggestionApplyKind,
  input: AiSuggestionsInput,
  harmonicRec?: HarmonicRecommendation
): [number, number] {
  if (harmonicRec?.measure !== undefined) {
    const m = harmonicRec.measure;
    if (harmonicRec.category === "cadence" || /dominant|V/i.test(harmonicRec.roman ?? "")) {
      return [Math.max(0, m - 1), m];
    }
    return [m, m];
  }

  const measures = chordMeasures(input.measureChords);
  const last =
    measures.length > 0
      ? measures[measures.length - 1]!
      : Math.max(
          0,
          getMeasureCount(
            input.tracks.strings.filter((n) => n.velocity > 0),
            parseTimeSignature(input.timeSignature).measureBeats,
            2
          ) - 1
        );

  switch (kind) {
    case "improve_cadence":
    case "strong_cadence":
      return [Math.max(0, last - 1), last];
    case "borrow_iv_chord": {
      const mid = measures[Math.floor(measures.length / 2)] ?? Math.max(0, last - 2);
      return [mid, mid];
    }
    case "improve_transition":
    case "better_modulation": {
      if (measures.length >= 2) {
        const a = measures[measures.length - 2]!;
        const b = measures[measures.length - 1]!;
        return [a, b];
      }
      return [Math.max(0, last - 1), last];
    }
    case "delay_percussion":
    case "delay_climax": {
      const { measureBeats } = parseTimeSignature(input.timeSignature);
      const perc = input.tracks.percussion.filter((n) => n.velocity > 0);
      const beat =
        perc.length > 0 ? Math.min(...perc.map((n) => n.time)) : 0;
      const m = Math.floor(beat / measureBeats);
      return [m, m + 1];
    }
    case "strengthen_climax": {
      const notes = [
        ...input.tracks.strings,
        ...input.tracks.woodwinds,
        ...input.tracks.brass,
      ].filter((n) => n.velocity > 0);
      if (notes.length === 0) return [last, last];
      const start = Math.min(...notes.map((n) => n.time));
      const end = Math.max(...notes.map((n) => n.time + n.duration));
      const threshold = start + (end - start) * 0.75;
      const climaxStart = Math.floor(
        threshold / parseTimeSignature(input.timeSignature).measureBeats
      );
      return [climaxStart, last];
    }
    case "avoid_excessive_repetition":
      return [0, Math.min(3, last)];
    case "increase_orchestral_contrast":
    case "reduce_brass_density":
    case "improve_brass_balance":
      return [0, last];
    default:
      return [Math.max(0, last - 1), last];
  }
}

export function confidenceFromStars(stars: number): number {
  return Math.min(100, Math.max(0, stars * 20));
}

export function buildReasonBullets(
  reason: string,
  expectedImprovement: string,
  harmonicRec?: HarmonicRecommendation,
  kind?: AiSuggestionApplyKind
): string[] {
  const bullets: string[] = [];
  if (harmonicRec?.reasonEn) {
    bullets.push(harmonicRec.reasonEn);
  } else if (reason) {
    bullets.push(reason);
  }
  if (expectedImprovement && expectedImprovement !== reason) {
    bullets.push(expectedImprovement);
  }
  if (harmonicRec?.category === "cadence" || kind === "improve_cadence" || kind === "strong_cadence") {
    bullets.push("Strengthens PAC cadence");
    bullets.push("Improves tonal direction");
    bullets.push("Current phrase lacks dominant preparation");
  } else if (harmonicRec?.category === "next_chord") {
    bullets.push("Prepares dominant before tonic resolution");
    bullets.push("Improves tonal direction");
  }
  return [...new Set(bullets.filter(Boolean))].slice(0, 4);
}

export function buildActionSummary(
  kind: AiSuggestionApplyKind,
  measureRange: [number, number],
  input: AiSuggestionsInput,
  harmonicRec?: HarmonicRecommendation,
  title?: string
): string {
  const rangeLabel = formatMeasureRange(measureRange);
  const key = input.globalSettings.key || "C";
  const tonic = key.replace("m", "");
  const dominant = DOMINANT_BY_TONIC[key] ?? DOMINANT_BY_TONIC[tonic] ?? "G";

  if (harmonicRec) {
    if (harmonicRec.category === "next_chord" && harmonicRec.chord && harmonicRec.roman) {
      const chordLabel =
        harmonicRec.roman.includes("7") || harmonicRec.chord.includes("7")
          ? `${harmonicRec.roman} (${harmonicRec.chord})`
          : `${harmonicRec.roman} or ${harmonicRec.roman}7 (${harmonicRec.chord})`;
      return `${rangeLabel}: Add ${chordLabel} before tonic resolution.`;
    }
    if (harmonicRec.category === "cadence") {
      return `${rangeLabel}: Resolve with ${harmonicRec.roman ?? "V"} → I authentic cadence.`;
    }
    if (harmonicRec.chord) {
      return `${rangeLabel}: ${harmonicRec.titleEn.replace(/^Next:\s*/i, "Apply ")}`;
    }
    return `${rangeLabel}: ${harmonicRec.titleEn}`;
  }

  switch (kind) {
    case "improve_cadence":
    case "strong_cadence":
      return `${rangeLabel}: Add V or V7 (${dominant}) before tonic resolution.`;
    case "borrow_iv_chord":
      return `${rangeLabel}: Insert borrowed iv for chromatic color.`;
    case "improve_transition":
    case "better_modulation":
      return `${rangeLabel}: Insert bridge chord between distant harmonic areas.`;
    case "reduce_brass_density":
    case "improve_brass_balance":
    case "increase_orchestral_contrast":
      return `${rangeLabel}: Rebalance brass vs strings in the mix.`;
    case "strengthen_climax":
      return `${rangeLabel}: Boost dynamics in the closing phrase.`;
    case "delay_percussion":
    case "delay_climax":
      return `${rangeLabel}: Delay percussion entrance by one measure.`;
    case "avoid_excessive_repetition":
      return `${rangeLabel}: Vary repeated motif with transposition.`;
    default:
      return `${rangeLabel}: ${title ?? "Apply suggested improvement"}`;
  }
}

export function cardTitleForSuggestion(
  kind: AiSuggestionApplyKind,
  harmonicRec?: HarmonicRecommendation,
  fallback?: string
): string {
  if (harmonicRec?.category === "next_chord") return "Suggested harmonic action";
  if (harmonicRec?.category === "cadence") return "Suggested cadence fix";
  if (harmonicRec?.category === "modulation") return "Suggested modulation";
  if (harmonicRec?.category === "voice_leading") return "Suggested voice-leading fix";
  if (kind === "improve_cadence" || kind === "strong_cadence") return "Suggested harmonic action";
  if (kind === "borrow_iv_chord") return "Suggested harmonic color";
  if (kind === "avoid_excessive_repetition") return "Suggested counterpoint variation";
  if (
    kind === "reduce_brass_density" ||
    kind === "improve_brass_balance" ||
    kind === "increase_orchestral_contrast"
  ) {
    return "Suggested orchestration balance";
  }
  return fallback ?? "Suggested improvement";
}
