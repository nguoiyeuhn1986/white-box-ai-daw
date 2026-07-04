import type { Note, Tracks, TrackFamily } from "@/types/music";
import { pitchToMidi } from "./pitchUtils";

export interface ClickCoords {
  x: number;
  y: number;
  cellWidth: number;
  cellHeight: number;
  pitches: string[];
  snapBeats: number;
}

export function parseInput(
  coords: ClickCoords,
  track: TrackFamily = "strings"
): Note {
  const col = Math.floor(coords.x / coords.cellWidth);
  const row = Math.floor(coords.y / coords.cellHeight);
  const pitch = coords.pitches[Math.min(row, coords.pitches.length - 1)] ?? "C4";
  const time = col * coords.snapBeats;

  return {
    id: crypto.randomUUID(),
    pitch,
    duration: coords.snapBeats,
    velocity: 80,
    time,
    instrument: defaultInstrument(track),
    track,
  };
}

function defaultInstrument(track: TrackFamily): string {
  const map: Record<TrackFamily, string> = {
    strings: "Violin",
    woodwinds: "Flute",
    brass: "Trumpet",
    percussion: "Timpani",
  };
  return map[track];
}

export function analyzeTheme(notes: Note[]): { key: string; tempo: number } {
  if (notes.length === 0) return { key: "C", tempo: 120 };

  const pitchClasses = notes.map((n) => pitchToMidi(n.pitch) % 12);
  const histogram = new Array(12).fill(0);
  pitchClasses.forEach((pc) => histogram[pc]++);

  const majorProfile = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
  let bestKey = 0;
  let bestScore = -Infinity;

  for (let k = 0; k < 12; k++) {
    let score = 0;
    for (let i = 0; i < 12; i++) {
      score += histogram[i] * majorProfile[(i - k + 12) % 12];
    }
    if (score > bestScore) {
      bestScore = score;
      bestKey = k;
    }
  }

  const keys = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const intervals = notes
    .slice(1)
    .map((n, i) => n.time - notes[i].time)
    .filter((d) => d > 0);
  const avgInterval =
    intervals.length > 0
      ? intervals.reduce((a, b) => a + b, 0) / intervals.length
      : 0.5;
  const tempo = avgInterval > 0 ? Math.round(60 / (avgInterval * 2)) : 120;

  return { key: keys[bestKey], tempo: Math.min(200, Math.max(60, tempo)) };
}

const CHORD_TONES: Record<number, number[]> = {
  0: [0, 4, 7],
  2: [2, 5, 9],
  4: [4, 7, 11],
  5: [5, 9, 0],
  7: [7, 11, 2],
  9: [9, 0, 4],
};

export function generateHarmonization(melody: Note[], key: string): Note[] {
  if (melody.length === 0) return [];

  const rootMidi = pitchToMidi(`${key}4`);
  const harmony: Note[] = [];

  melody.forEach((note, i) => {
    const degree = (pitchToMidi(note.pitch) - rootMidi + 120) % 12;
    const chordRoot = [0, 2, 4, 5, 7, 9][i % 6];
    const tones = CHORD_TONES[chordRoot] ?? [0, 4, 7];

    tones.slice(1).forEach((interval, vi) => {
      const voice = vi === 0 ? "Viola" : "Cello";
      const pitchMidi = rootMidi + interval + (note.time > 4 ? 12 : 0);
      const pitches = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
      const pitch = `${pitches[pitchMidi % 12]}${Math.floor(pitchMidi / 12) - 1}`;

      harmony.push({
        id: crypto.randomUUID(),
        pitch,
        duration: note.duration,
        velocity: 60 + vi * 5,
        time: note.time,
        instrument: voice,
        track: "strings",
      });
    });
    void degree;
  });

  return harmony;
}

export interface OrchestrateParams {
  theme: Note[];
  harmony: Note[];
  density: number;
  style: string;
}

export async function orchestrate(params: OrchestrateParams): Promise<Tracks> {
  const { theme, harmony, density, style } = params;

  const payload = {
    prompt: style,
    density,
    theme: theme.map(({ pitch, duration, velocity, time }) => ({
      pitch,
      duration,
      velocity,
      time,
    })),
    harmony: harmony.map(({ pitch, duration, velocity, time }) => ({
      pitch,
      duration,
      velocity,
      time,
    })),
  };

  const response = await fetch("/api/mock-llm", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    return localOrchestrate(params);
  }

  const data = (await response.json()) as Tracks;
  return data;
}

function localOrchestrate({ theme, harmony, density, style }: OrchestrateParams): Tracks {
  const tracks: Tracks = {
    strings: [],
    woodwinds: [],
    brass: [],
    percussion: [],
  };

  const allMelody = [...theme, ...harmony];
  const useFull = density > 80;
  const useMinimal = density < 30;

  allMelody.forEach((note, i) => {
    if (useMinimal) {
      tracks.strings.push({ ...note, id: crypto.randomUUID(), instrument: "Piano", track: "strings" });
      return;
    }

    if (i % 4 === 0 || useFull) {
      tracks.strings.push({ ...note, id: crypto.randomUUID(), instrument: i % 2 === 0 ? "Violin" : "Cello", track: "strings" });
    }
    if (i % 3 === 0 && density > 40) {
      tracks.woodwinds.push({
        ...note,
        id: crypto.randomUUID(),
        pitch: transposeUp(note.pitch, 12),
        instrument: "Flute",
        track: "woodwinds",
        velocity: note.velocity - 10,
      });
    }
    if (i % 5 === 0 && density > 50) {
      tracks.brass.push({
        ...note,
        id: crypto.randomUUID(),
        pitch: transposeUp(note.pitch, -12),
        instrument: "Horn",
        track: "brass",
        velocity: note.velocity + 5,
      });
    }
    if (i % 2 === 0 && density > 60) {
      tracks.percussion.push({
        ...note,
        id: crypto.randomUUID(),
        pitch: "C3",
        instrument: "Timpani",
        track: "percussion",
        duration: 0.25,
        velocity: 90,
      });
    }
  });

  void style;
  return tracks;
}

function transposeUp(pitch: string, semitones: number): string {
  const NOTE_ORDER = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const match = pitch.match(/^([A-G]#?)(\d)$/);
  if (!match) return pitch;
  const [, note, octaveStr] = match;
  const midi = (parseInt(octaveStr, 10) + 1) * 12 + NOTE_ORDER.indexOf(note) + semitones;
  const newOctave = Math.floor(midi / 12) - 1;
  return `${NOTE_ORDER[midi % 12]}${newOctave}`;
}
