import { HarmonicTensionEngine, RomanNumeralEngine } from "@/harmony";
import { buildHarmonicTimeline } from "@/lib/harmonicTimeline";
import { getMeasureCount, parseTimeSignature } from "@/lib/notationUtils";
import type {
  TensionCurveAnalysis,
  TensionCurvePoint,
  TensionMarkerKind,
} from "@/types/tensionCurve";
import type { Note, Tracks } from "@/types/music";

export interface BuildTensionCurveInput {
  tracks: Tracks;
  measureChords: Record<number, string>;
  timeSignature: string;
  homeKey: string;
}

function allPitched(tracks: Tracks): Note[] {
  return [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ].filter((n) => n.velocity > 0);
}

function notesInMeasure(
  notes: Note[],
  measure: number,
  measureBeats: number
): Note[] {
  const start = measure * measureBeats;
  const end = start + measureBeats;
  return notes.filter((n) => n.time >= start && n.time < end);
}

function melodicTensionForMeasure(notes: Note[]): number {
  if (notes.length === 0) return 12;
  const avgVel =
    notes.reduce((s, n) => s + n.velocity, 0) / notes.length;
  const density = Math.min(100, notes.length * 22);
  return Math.round(Math.min(100, avgVel * 0.55 + density * 0.35));
}

/** Điền hợp âm cho mọi ô — carry-forward hoặc tonic mặc định. */
export function fillMeasureChords(
  measureCount: number,
  measureChords: Record<number, string>,
  defaultTonic = "C"
): Record<number, string> {
  const filled: Record<number, string> = {};
  let last = measureChords[0]?.trim() || defaultTonic;

  for (let m = 0; m < measureCount; m++) {
    const chord = measureChords[m]?.trim();
    if (chord) {
      last = chord;
      filled[m] = chord;
    } else {
      filled[m] = last;
    }
  }

  return filled;
}

function assignMarkers(points: TensionCurvePoint[]): void {
  const tensions = points.map((p) => p.musicalTension);
  const n = points.length;
  if (n === 0) return;

  let peakIdx = 0;
  for (let i = 1; i < n; i++) {
    if (tensions[i]! > tensions[peakIdx]!) peakIdx = i;
  }

  for (let i = 0; i < n; i++) {
    const p = points[i]!;
    const markers: TensionMarkerKind[] = [];

    if (p.cadenceStrength >= 72) {
      markers.push("cadence");
    }

    const isLocalPeak =
      p.musicalTension >= 58 &&
      p.musicalTension >= (tensions[i - 1] ?? 0) &&
      p.musicalTension >= (tensions[i + 1] ?? 0);

    if (isLocalPeak || i === peakIdx) {
      if (p.musicalTension >= 55) markers.push("climax");
    }

    const rising =
      i > 0 &&
      p.musicalTension > tensions[i - 1]! + 4 &&
      (tensions[i + 1] ?? p.musicalTension) >= p.musicalTension - 2;
    const beforePeak = i < peakIdx && peakIdx - i <= 3;
    if (rising || (beforePeak && p.musicalTension < tensions[peakIdx]!)) {
      markers.push("build_up");
    }

    if (
      i > 0 &&
      p.musicalTension < tensions[i - 1]! - 6 &&
      (p.release >= 45 || tensions[i - 1]! >= 55)
    ) {
      markers.push("release");
    }

    p.markers = [...new Set(markers)];
  }
}

function detectWeakSections(
  points: TensionCurvePoint[],
  peakIdx: number
): number[] {
  const weak: number[] = [];
  const n = points.length;

  for (let i = 0; i < n; i++) {
    const p = points[i]!;
    const t = p.musicalTension;
    const prev = points[i - 1]?.musicalTension ?? t;
    const next = points[i + 1]?.musicalTension ?? t;

    const inBuildZone = i >= Math.floor(n * 0.35) && i <= peakIdx;
    const flat = Math.abs(t - prev) < 5 && Math.abs(t - next) < 5;
    const tooLowForZone = inBuildZone && t < 38 && !p.markers.includes("release");
    const noHarmonyData = !measureHasOwnChord(p);
    const anticlimax = i === peakIdx && t < 50;

    if (tooLowForZone || (flat && inBuildZone) || anticlimax) {
      weak.push(p.measure);
    } else if (noHarmonyData && t < 30) {
      weak.push(p.measure);
    }
  }

  return [...new Set(weak)];
}

function measureHasOwnChord(p: TensionCurvePoint): boolean {
  return p.chord !== null;
}

/** Phân tích căng thẳng từng ô nhịp + markers + vùng yếu. */
export function buildTensionCurve(
  input: BuildTensionCurveInput
): TensionCurveAnalysis {
  const timeline = buildHarmonicTimeline(input);
  const { measureBeats } = parseTimeSignature(input.timeSignature);
  const pitched = allPitched(input.tracks);
  const measureCount = timeline.measureCount;
  const key = timeline.homeKey;

  const defaultTonic = key.replace("m", "") || "C";
  const filled = fillMeasureChords(
    measureCount,
    input.measureChords,
    defaultTonic
  );

  const harmonic = new HarmonicTensionEngine().analyze({
    key,
    measureChords: filled,
  });

  const harmonicByMeasure = new Map(
    harmonic.points.map((p) => [p.measure, p])
  );

  const points: TensionCurvePoint[] = [];

  for (let measure = 0; measure < measureCount; measure++) {
    const hp = harmonicByMeasure.get(measure);
    const melodic = melodicTensionForMeasure(
      notesInMeasure(pitched, measure, measureBeats)
    );
    const harmonicT = hp?.harmonicTension ?? 20;
    const musicalTension = Math.round(
      Math.min(100, harmonicT * 0.72 + melodic * 0.28)
    );

    points.push({
      measure,
      musicalTension,
      harmonicTension: harmonicT,
      melodicTension: melodic,
      tonalGravity: hp?.tonalGravity ?? 50,
      release: hp?.release ?? 0,
      cadenceStrength: hp?.cadenceStrength ?? 0,
      markers: [],
      isWeak: false,
      chord: input.measureChords[measure]?.trim() ?? null,
      roman: hp?.roman ?? null,
    });
  }

  assignMarkers(points);

  const peakMeasure =
    points.length > 0
      ? points.reduce((best, p) =>
          p.musicalTension > best.musicalTension ? p : best
        ).measure
      : null;
  const peakTension =
    peakMeasure !== null
      ? (points.find((p) => p.measure === peakMeasure)?.musicalTension ?? 0)
      : 0;
  const peakIdx = points.findIndex((p) => p.measure === peakMeasure);

  const weakMeasures = detectWeakSections(points, peakIdx >= 0 ? peakIdx : 0);
  for (const p of points) {
    p.isWeak = weakMeasures.includes(p.measure);
  }

  return {
    key,
    measureCount,
    points,
    peakMeasure,
    peakTension,
    weakMeasures,
    labelEn: `Peak m${(peakMeasure ?? 0) + 1} · ${weakMeasures.length} weak section(s)`,
    labelVi: `Đỉnh ô ${(peakMeasure ?? 0) + 1} · ${weakMeasures.length} vùng yếu`,
  };
}

const NEXT_ROMAN: Record<string, string[]> = {
  I: ["IV", "V", "ii"],
  IV: ["V", "I", "ii"],
  V: ["I", "vi", "IV"],
  ii: ["V", "V7", "I"],
  vi: ["IV", "ii", "V"],
  iii: ["vi", "IV"],
};

function romanCore(roman: string): string {
  return roman.replace(/(maj7|m7|dim7|°7|7).*$/i, "").trim();
}

/** Tái tạo hòa âm cho các ô yếu trên curve. */
export function regenerateWeakTensionChords(
  input: BuildTensionCurveInput,
  onlyMeasures?: number[]
): Record<number, string> {
  const curve = buildTensionCurve(input);
  const key = curve.key;
  const rn = new RomanNumeralEngine();
  const tension = new HarmonicTensionEngine();
  const out = { ...input.measureChords };

  const targets =
    onlyMeasures && onlyMeasures.length > 0
      ? onlyMeasures.filter((m) => curve.weakMeasures.includes(m))
      : curve.weakMeasures;

  if (targets.length === 0) return out;

  const climaxMeasure =
    curve.peakMeasure ?? curve.weakMeasures[curve.weakMeasures.length - 1]!;

  for (const measure of targets) {
    const nearClimax = Math.abs(measure - climaxMeasure) <= 1;
    if (nearClimax) {
      const boosted = tension.suggestClimaxChords(
        fillMeasureChords(curve.measureCount, out, key.replace("m", "")),
        key,
        climaxMeasure
      );
      Object.assign(out, boosted);
      continue;
    }

    const prevChord =
      out[measure - 1]?.trim() ??
      fillMeasureChords(curve.measureCount, out)[measure - 1] ??
      rn.chordSymbol("I", key);
    const prevRoman = romanCore(
      rn.analyzeChordSymbol(prevChord, key).roman
    );
    const options = NEXT_ROMAN[prevRoman] ?? NEXT_ROMAN.I ?? ["V"];
    const pick =
      measure > climaxMeasure ? "I" : measure > climaxMeasure - 2 ? "V" : options[0]!;
    out[measure] = rn.chordSymbol(pick, key);
  }

  return out;
}
