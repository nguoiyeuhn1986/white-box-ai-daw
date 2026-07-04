import { getMeasureCount, parseTimeSignature } from "@/lib/notationUtils";
import { NOTE_NAMES } from "@/lib/pitchUtils";
import type { Note, Tracks } from "@/types/music";
import type {
  HarmonicTimelineAnalysis,
  HarmonicTimelineCell,
  HarmonicTimelineEvent,
} from "@/types/harmonicTimeline";

const DOMINANT_BY_TONIC: Record<string, string> = {
  C: "G",
  G: "D",
  D: "A",
  A: "E",
  E: "B",
  B: "F#",
  F: "C",
  Bb: "F",
  Eb: "Bb",
  Ab: "Eb",
  Am: "E",
  Em: "B",
  Bm: "F#",
  Dm: "A",
  Gm: "D",
  Cm: "G",
};

const DIATONIC_MAJOR: Record<string, string[]> = {
  C: ["C", "Dm", "Em", "F", "G", "Am", "Bdim"],
  G: ["G", "Am", "Bm", "C", "D", "Em", "F#dim"],
  D: ["D", "Em", "F#m", "G", "A", "Bm", "C#dim"],
  A: ["A", "Bm", "C#m", "D", "E", "F#m", "G#dim"],
  E: ["E", "F#m", "G#m", "A", "B", "C#m", "D#dim"],
  F: ["F", "Gm", "Am", "Bb", "C", "Dm", "Edim"],
  Bb: ["Bb", "Cm", "Dm", "Eb", "F", "Gm", "Adim"],
};

function allPitched(tracks: Tracks): Note[] {
  return [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ].filter((n) => n.velocity > 0);
}

function chordRoot(chord: string): string {
  const match = chord.trim().match(/^([A-G](?:#|b)?)/);
  return match ? match[1] : chord.trim();
}

function isMinorChord(chord: string): boolean {
  const c = chord.trim();
  return /m(?!aj)/i.test(c) && !/^maj/i.test(c);
}

function normalizeChord(chord: string): string {
  return chord.trim().replace(/\s+/g, "");
}

function impliedKeyFromChord(chord: string): string {
  const root = chordRoot(chord);
  return isMinorChord(chord) ? `${root}m` : root;
}

function isDiatonic(chord: string, key: string): boolean {
  const majorTonic = key.replace("m", "");
  const pool =
    DIATONIC_MAJOR[majorTonic] ??
    DIATONIC_MAJOR.C.map((c) => transposeChordSymbol(c, majorTonic));
  const normalized = normalizeChord(chord).toUpperCase();
  return pool.some(
    (d) => normalizeChord(d).toUpperCase() === normalized.toUpperCase()
  );
}

function transposeChordSymbol(symbol: string, targetTonic: string): string {
  const from = NOTE_NAMES.indexOf("C");
  const to = NOTE_NAMES.indexOf(targetTonic.replace("m", ""));
  if (from < 0 || to < 0) return symbol;
  const shift = (to - from + 12) % 12;
  const root = chordRoot(symbol);
  const rootIdx = NOTE_NAMES.indexOf(root);
  if (rootIdx < 0) return symbol;
  const newRoot = NOTE_NAMES[(rootIdx + shift) % 12];
  const suffix = symbol.slice(root.length);
  return `${newRoot}${suffix}`;
}

function detectCadence(
  prev: string,
  curr: string,
  key: string
): HarmonicTimelineEvent | null {
  const tonic = key.replace("m", "");
  const isMinor = key.endsWith("m");
  const dominant = DOMINANT_BY_TONIC[key] ?? DOMINANT_BY_TONIC[tonic] ?? "G";
  const subdominant = isMinor ? "Fm" : "F";

  if (
    chordRoot(prev) === dominant &&
    chordRoot(curr) === tonic &&
    !isMinorChord(curr)
  ) {
    return {
      measure: 0,
      type: "cadence",
      label: "Cadence xác lập",
      detail: `${prev} → ${curr} (V → I)`,
    };
  }
  if (
    chordRoot(prev) === subdominant.replace("m", "") &&
    chordRoot(curr) === tonic
  ) {
    return {
      measure: 0,
      type: "cadence",
      label: "Cadence plagal",
      detail: `${prev} → ${curr} (IV → I)`,
    };
  }
  if (curr.includes("7") && !prev.includes("7")) {
    return {
      measure: 0,
      type: "cadence",
      label: "Cadence hủy",
      detail: `${prev} → ${curr}`,
    };
  }
  return null;
}

export interface BuildHarmonicTimelineInput {
  tracks: Tracks;
  measureChords: Record<number, string>;
  timeSignature: string;
  homeKey: string;
}

export function buildHarmonicTimeline(
  input: BuildHarmonicTimelineInput
): HarmonicTimelineAnalysis {
  const { measureBeats } = parseTimeSignature(input.timeSignature);
  const pitched = allPitched(input.tracks);
  const fromNotes = getMeasureCount(pitched, measureBeats, 4);
  const chordMeasures = Object.keys(input.measureChords).map(Number);
  const fromChords = chordMeasures.length > 0 ? Math.max(...chordMeasures) + 1 : 0;
  const measureCount = Math.max(fromNotes, fromChords, 4);

  const cells: HarmonicTimelineCell[] = [];
  const events: HarmonicTimelineEvent[] = [];
  let runningKey = input.homeKey.replace("m", "").length
    ? input.homeKey
    : "C";

  const sortedMeasures = Array.from({ length: measureCount }, (_, i) => i);

  for (const measure of sortedMeasures) {
    const chord = input.measureChords[measure]?.trim();
    if (!chord) continue;

    const impliedKey = impliedKeyFromChord(chord);
    cells.push({ measure, chord, impliedKey });

    if (measure > 0) {
      const prevChord = input.measureChords[measure - 1]?.trim();
      if (prevChord) {
        const cadence = detectCadence(prevChord, chord, runningKey);
        if (cadence) {
          events.push({ ...cadence, measure });
        }
      }
    }

    if (!isDiatonic(chord, runningKey)) {
      const prevImplied =
        cells.length > 1 ? cells[cells.length - 2].impliedKey : runningKey;
      if (impliedKey !== prevImplied && impliedKey !== runningKey) {
        events.push({
          measure,
          type: "modulation",
          label: "Điều chuyển giá trị nốt",
          detail: `${runningKey} → ${impliedKey} tại ${chord}`,
        });
        runningKey = impliedKey;
      }
    }

    if (impliedKey !== input.homeKey && measure === 0) {
      events.push({
        measure,
        type: "key_change",
        label: "Đổi giá trị nốt",
        detail: `Giá trị gốc ${input.homeKey}, bắt đầu bằng ${impliedKey}`,
      });
    } else if (
      cells.length >= 2 &&
      impliedKey !== cells[cells.length - 2].impliedKey &&
      impliedKey !== runningKey
    ) {
      events.push({
        measure,
        type: "key_change",
        label: "Đổi giá trị nốt",
        detail: `${cells[cells.length - 2].impliedKey} → ${impliedKey}`,
      });
      runningKey = impliedKey;
    }
  }

  return {
    cells,
    events,
    homeKey: input.homeKey,
    measureCount,
  };
}

export function chordAtMeasure(
  analysis: HarmonicTimelineAnalysis,
  measure: number
): string | null {
  return analysis.cells.find((c) => c.measure === measure)?.chord ?? null;
}

export function eventsAtMeasure(
  analysis: HarmonicTimelineAnalysis,
  measure: number
): HarmonicTimelineEvent[] {
  return analysis.events.filter((e) => e.measure === measure);
}
