import { RomanNumeralEngine } from "@/harmony";
import { detectCadenceLabel } from "@/lib/harmonyTimelineFramework";

export type ChordDisplayMode = "roman" | "functional" | "jazz";

const rn = new RomanNumeralEngine();

export function formatChordSubLabel(
  chord: string,
  homeKey: string,
  mode: ChordDisplayMode
): string {
  if (!chord) return "—";
  try {
    const analysis = rn.analyzeChordSymbol(chord, homeKey);
    if (mode === "roman") return analysis.roman || "—";
    if (mode === "functional") return formatFunctionCode(analysis.function);
    return chord;
  } catch {
    return mode === "jazz" ? chord : "—";
  }
}

export function formatFunctionCode(
  fn: "T" | "S" | "D" | "other"
): string {
  switch (fn) {
    case "T":
      return "T";
    case "S":
      return "PD";
    case "D":
      return "D";
    default:
      return "—";
  }
}

export function abbreviateCadenceLabel(label: string): string | null {
  switch (label) {
    case "PAC":
      return "PAC";
    case "Deceptive":
      return "DC";
    case "Half":
      return "HC";
    case "Plagal":
      return "PLC";
    default:
      return null;
  }
}

export function detectMeasureCadence(
  measure: number,
  prevChord: string | null,
  currChord: string | null,
  homeKey: string
): string | null {
  if (!prevChord || !currChord) return null;
  try {
    const prevRoman = rn.analyzeChordSymbol(prevChord, homeKey).roman;
    const currRoman = rn.analyzeChordSymbol(currChord, homeKey).roman;
    const label = detectCadenceLabel([prevRoman, currRoman]);
    return abbreviateCadenceLabel(label);
  } catch {
    return null;
  }
}

export interface ChordTimelineCardMeta {
  measure: number;
  measureLabel: string;
  chord: string;
  subLabel: string;
  functionCode: string;
  cadence: string | null;
  tooltip: string;
}

export function buildChordTimelineCardMeta(
  measure: number,
  chord: string,
  prevChord: string | null,
  homeKey: string,
  mode: ChordDisplayMode
): ChordTimelineCardMeta {
  const measureLabel = `m${measure + 1}`;
  let functionCode = "—";
  let roman = "—";

  if (chord) {
    try {
      const analysis = rn.analyzeChordSymbol(chord, homeKey);
      roman = analysis.roman || "—";
      functionCode = formatFunctionCode(analysis.function);
    } catch {
      /* ignore */
    }
  }

  const subLabel = formatChordSubLabel(chord, homeKey, mode);
  const cadence = detectMeasureCadence(measure, prevChord, chord, homeKey);

  const tooltipParts = [
    `${measureLabel}${chord ? ` · ${chord}` : ""}`,
    roman !== "—" ? `Roman: ${roman}` : null,
    functionCode !== "—" ? `Function: ${functionCode}` : null,
    cadence ? `Cadence: ${cadence}` : null,
  ].filter(Boolean);

  return {
    measure,
    measureLabel,
    chord,
    subLabel,
    functionCode,
    cadence,
    tooltip: tooltipParts.join(" · "),
  };
}

export const CHORD_DISPLAY_MODE_LABELS: Record<ChordDisplayMode, string> = {
  roman: "Roman Numerals",
  functional: "Functional Harmony",
  jazz: "Jazz Symbols",
};
