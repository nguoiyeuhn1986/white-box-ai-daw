import { buildTensionCurve } from "@/lib/tensionCurve";
import { velocityToDynamic } from "@/lib/instrumentInspector";
import { getMeasureCount, parseTimeSignature } from "@/lib/notationUtils";
import { parsePitch } from "@/lib/pitchUtils";
import type {
  DynamicCurvePoint,
  InstrumentDensityRow,
  MusicalHeatmapsSnapshot,
  RegisterHeatmapRow,
} from "@/types/musicalHeatmaps";
import type { Note, Tracks } from "@/types/music";

export interface MusicalHeatmapsInput {
  tracks: Tracks;
  measureChords: Record<number, string>;
  timeSignature: string;
  homeKey: string;
}

const TENSION_CHARS = ["▁", "▂", "▃", "▄", "▅", "▆", "▇", "█"] as const;
const MAX_BLOCKS = 8;
const STRIP_WIDTH = 10;

const FAMILY_LABELS: Record<keyof Tracks, string> = {
  strings: "Strings",
  woodwinds: "Woodwinds",
  brass: "Brass",
  percussion: "Percussion",
};

function allPitched(tracks: Tracks): Note[] {
  return [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ].filter((n) => n.velocity > 0);
}

function sampleValues(values: number[], width: number): number[] {
  if (values.length === 0) return Array(width).fill(0);
  if (values.length === 1) return Array(width).fill(values[0]!);

  const out: number[] = [];
  for (let i = 0; i < width; i++) {
    const t = width === 1 ? 0 : i / (width - 1);
    const pos = t * (values.length - 1);
    const lo = Math.floor(pos);
    const hi = Math.min(values.length - 1, lo + 1);
    const frac = pos - lo;
    out.push(values[lo]! * (1 - frac) + values[hi]! * frac);
  }
  return out;
}

export function tensionValueToChar(value: number): string {
  const idx = Math.min(
    TENSION_CHARS.length - 1,
    Math.max(0, Math.floor(value / (100 / TENSION_CHARS.length)))
  );
  return TENSION_CHARS[idx] ?? "▁";
}

export function percentToBlocks(percent: number, max = MAX_BLOCKS): string {
  const filled = Math.round(Math.min(100, Math.max(0, percent)) / (100 / max));
  return "█".repeat(filled);
}

export function buildHarmonicTensionStrip(values: number[]): string {
  const sampled = sampleValues(values, STRIP_WIDTH);
  return sampled.map((v) => tensionValueToChar(v)).join("");
}

function buildInstrumentDensity(tracks: Tracks): InstrumentDensityRow[] {
  const families = Object.keys(tracks) as (keyof Tracks)[];
  const counts = families.map((f) => ({
    family: f,
    count: tracks[f].filter((n) => n.velocity > 0).length,
  }));
  const total = counts.reduce((s, c) => s + c.count, 0) || 1;
  const maxShare = Math.max(...counts.map((c) => c.count / total), 0.01);

  return counts.map(({ family, count }) => {
    const percent = Math.round((count / total) * 100);
    const normalized = (count / total / maxShare) * 100;
    return {
      family,
      label: FAMILY_LABELS[family],
      percent,
      blocks: percentToBlocks(normalized),
    };
  });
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

function buildDynamicCurve(
  tracks: Tracks,
  measureCount: number,
  measureBeats: number
): DynamicCurvePoint[] {
  const pitched = allPitched(tracks);
  if (pitched.length === 0 || measureCount === 0) {
    return [
      { dynamic: "pp", intensity: 0 },
      { dynamic: "mp", intensity: 25 },
      { dynamic: "mf", intensity: 50 },
      { dynamic: "ff", intensity: 75 },
      { dynamic: "pp", intensity: 10 },
    ];
  }

  const segmentCount = Math.min(5, Math.max(3, measureCount));
  const measuresPerSegment = Math.max(1, Math.ceil(measureCount / segmentCount));
  const curve: DynamicCurvePoint[] = [];

  for (let s = 0; s < segmentCount; s++) {
    const startMeasure = s * measuresPerSegment;
    const endMeasure = Math.min(measureCount, startMeasure + measuresPerSegment);
    const segmentNotes: Note[] = [];
    for (let m = startMeasure; m < endMeasure; m++) {
      segmentNotes.push(...notesInMeasure(pitched, m, measureBeats));
    }
    if (segmentNotes.length === 0) {
      curve.push({ dynamic: "mp", intensity: 30 });
      continue;
    }
    const avgVel =
      segmentNotes.reduce((sum, n) => sum + n.velocity, 0) / segmentNotes.length;
    curve.push({
      dynamic: velocityToDynamic(avgVel),
      intensity: Math.round(Math.min(100, (avgVel / 127) * 100)),
    });
  }

  return curve;
}

function buildRegisterHeatmap(tracks: Tracks): RegisterHeatmapRow[] {
  const pitched = allPitched(tracks);
  const bands = { High: 0, Mid: 0, Low: 0 };

  for (const n of pitched) {
    const midi = parsePitch(n.pitch);
    if (midi >= 67) bands.High++;
    else if (midi >= 55) bands.Mid++;
    else bands.Low++;
  }

  const total = pitched.length || 1;
  const rows: RegisterHeatmapRow[] = (["High", "Mid", "Low"] as const).map(
    (band) => {
      const percent = Math.round((bands[band] / total) * 100);
      return {
        band,
        percent,
        blocks: percentToBlocks(percent),
      };
    }
  );

  const maxPercent = Math.max(...rows.map((r) => r.percent), 1);
  return rows.map((row) => ({
    ...row,
    blocks: percentToBlocks((row.percent / maxPercent) * 100),
  }));
}

export function buildMusicalHeatmaps(
  input: MusicalHeatmapsInput
): MusicalHeatmapsSnapshot {
  const pitched = allPitched(input.tracks);
  const { measureBeats } = parseTimeSignature(input.timeSignature);
  const measureCount = Math.max(getMeasureCount(pitched, measureBeats, 4), 4);

  const tension = buildTensionCurve({
    tracks: input.tracks,
    measureChords: input.measureChords,
    timeSignature: input.timeSignature,
    homeKey: input.homeKey,
  });

  const tensionValues = tension.points.map((p) => p.musicalTension);

  return {
    harmonicTensionStrip: buildHarmonicTensionStrip(tensionValues),
    harmonicTensionValues: sampleValues(tensionValues, STRIP_WIDTH),
    instrumentDensity: buildInstrumentDensity(input.tracks),
    dynamicCurve: buildDynamicCurve(
      input.tracks,
      measureCount,
      measureBeats
    ),
    registerHeatmap: buildRegisterHeatmap(input.tracks),
    measureCount,
    hasData: pitched.length > 0,
  };
}
