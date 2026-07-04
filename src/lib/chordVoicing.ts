import { midiToPitch } from "@/lib/pitchUtils";

const ROOT_PC: Record<string, number> = {
  C: 0,
  "C#": 1,
  Db: 1,
  D: 2,
  "D#": 3,
  Eb: 3,
  E: 4,
  F: 5,
  "F#": 6,
  Gb: 6,
  G: 7,
  "G#": 8,
  Ab: 8,
  A: 9,
  "A#": 10,
  Bb: 10,
  B: 11,
};

export type ChordQuality = "major" | "minor" | "diminished" | "augmented";

export interface ParsedChord {
  rootPc: number;
  rootName: string;
  quality: ChordQuality;
  symbol: string;
}

const QUALITY_INTERVALS: Record<ChordQuality, number[]> = {
  major: [0, 4, 7],
  minor: [0, 3, 7],
  diminished: [0, 3, 6],
  augmented: [0, 4, 8],
};

/** Parse ký hiệu hợp âm: C, F, G, Am, Dm, Bb, F#m, … */
export function parseChordSymbol(symbol: string): ParsedChord | null {
  const raw = symbol.trim();
  if (!raw) return null;

  const match = raw.match(/^([A-G](?:#|b)?)(.*)$/i);
  if (!match) return null;

  const rootToken = match[1];
  const rootName =
    rootToken.charAt(0).toUpperCase() +
    (rootToken.length > 1 ? rootToken.slice(1).replace("B", "b") : "");
  const rootPc = ROOT_PC[rootName] ?? ROOT_PC[rootToken.toUpperCase()];
  if (rootPc === undefined) return null;

  const suffix = (match[2] ?? "").trim().toLowerCase();
  let quality: ChordQuality = "major";

  if (suffix.includes("dim") || suffix === "°") {
    quality = "diminished";
  } else if (suffix.includes("aug") || suffix === "+") {
    quality = "augmented";
  } else if (
    suffix === "m" ||
    suffix.startsWith("min") ||
    (suffix.startsWith("m") && !suffix.startsWith("maj"))
  ) {
    quality = "minor";
  }

  return { rootPc, rootName, quality, symbol: raw };
}

/** Trả về các nốt hợp âm (vd. C → C4, E4, G4) để vẽ trên khuông Sol */
export function chordSymbolToPitches(symbol: string, octave = 4): string[] {
  const parsed = parseChordSymbol(symbol);
  if (!parsed) return [];

  const intervals = QUALITY_INTERVALS[parsed.quality];
  const rootMidi = parsed.rootPc + octave * 12;

  const midis = intervals.map((interval) => {
    let midi = rootMidi + interval;
    while (midi < 48) midi += 12;
    while (midi > 79) midi -= 12;
    return midi;
  });

  return midis.map((midi) => midiToPitch(midi));
}

export function resolveMeasureChord(
  measure: number,
  measureChords: Record<number, string>,
  derived: string
): string {
  const stored = measureChords[measure]?.trim();
  if (stored) return stored;
  if (derived.trim()) return derived.trim();
  return "C";
}
