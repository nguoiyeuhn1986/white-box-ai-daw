const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

const ENHARMONIC: Record<string, string> = {
  Db: "C#",
  Eb: "D#",
  Gb: "F#",
  Ab: "G#",
  Bb: "A#",
};

export function pitchToMidi(pitch: string): number {
  return parsePitch(pitch);
}

export function beatsToSeconds(beats: number, tempo: number): number {
  return (beats * 60) / tempo;
}

export function parsePitch(pitch: string): number {
  const normalized = pitch.replace("b", (m, i) =>
    i > 0 ? ENHARMONIC[pitch.slice(0, 2)]?.slice(1) ?? m : m
  );
  const match = pitch.match(/^([A-G])(#|b)?(\d+)$/);
  if (!match) return 60;

  let name = match[1] + (match[2] ?? "");
  if (name.endsWith("b")) {
    name = ENHARMONIC[name.slice(0, 2)] ?? name;
  }

  const octave = Number(match[3]);
  const index = NOTE_NAMES.indexOf(name);
  if (index < 0) return 60;
  return (octave + 1) * 12 + index;
}

export function midiToPitch(midi: number): string {
  const octave = Math.floor(midi / 12) - 1;
  const name = NOTE_NAMES[((midi % 12) + 12) % 12];
  return `${name}${octave}`;
}

export function pitchToYIndex(pitch: string, pitches: string[]): number {
  const index = pitches.indexOf(pitch);
  return index >= 0 ? index : Math.floor(pitches.length / 2);
}

const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.52, 3.53, 2.87, 5.19];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

export function detectKey(notes: { pitch: string }[]): string {
  if (notes.length === 0) return "C";

  const histogram = new Array(12).fill(0);
  for (const note of notes) {
    histogram[parsePitch(note.pitch) % 12] += 1;
  }

  let bestKey = "C";
  let bestScore = -Infinity;

  for (let tonic = 0; tonic < 12; tonic++) {
    let majorScore = 0;
    let minorScore = 0;
    for (let i = 0; i < 12; i++) {
      majorScore += histogram[(tonic + i) % 12] * MAJOR_PROFILE[i];
      minorScore += histogram[(tonic + i) % 12] * MINOR_PROFILE[i];
    }
    if (majorScore > bestScore) {
      bestScore = majorScore;
      bestKey = NOTE_NAMES[tonic];
    }
    if (minorScore > bestScore) {
      bestScore = minorScore;
      bestKey = `${NOTE_NAMES[tonic]}m`;
    }
  }

  return bestKey;
}

const CIRCLE_OF_FIFTHS_MAJOR = ["C", "G", "D", "A", "E", "B", "F#", "Db", "Ab", "Eb", "Bb", "F"];

export function modulateToMinor(notes: { pitch: string; duration: number; velocity: number; time: number; instrument: string; id?: string }[], fromKey: string): typeof notes {
  const root = fromKey.replace("m", "");
  const rootIndex = NOTE_NAMES.indexOf(root);
  if (rootIndex < 0) return notes;

  const minorThird = (rootIndex + 3) % 12;
  const minorKey = `${NOTE_NAMES[minorThird]}m`;

  return notes.map((note) => {
    const midi = parsePitch(note.pitch);
    const degree = ((midi % 12) - rootIndex + 12) % 12;
    const minorDegrees = [0, 2, 3, 5, 7, 8, 10];
    const nearest = minorDegrees.reduce((prev, curr) =>
      Math.abs(curr - degree) < Math.abs(prev - degree) ? curr : prev
    );
    const newMidi = midi - degree + nearest;
    return {
      ...note,
      id: note.id ?? crypto.randomUUID(),
      pitch: midiToPitch(newMidi),
      instrument: `${note.instrument} (${minorKey})`,
    };
  });
}

export function modulatePitchToMinor(pitch: string, fromKey: string): string {
  const result = modulateToMinor(
    [{ pitch, duration: 1, velocity: 80, time: 0, instrument: "violin" }],
    fromKey
  );
  return result[0]?.pitch ?? pitch;
}

export function getScaleNotes(key: string): number[] {
  const isMinor = key.endsWith("m");
  const root = parsePitch(`${key.replace("m", "")}4`) % 12;
  const intervals = isMinor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
  return intervals.map((i) => (root + i) % 12);
}

export function transposePitch(pitch: string, semitones: number): string {
  return midiToPitch(parsePitch(pitch) + semitones);
}

export { NOTE_NAMES, CIRCLE_OF_FIFTHS_MAJOR };
