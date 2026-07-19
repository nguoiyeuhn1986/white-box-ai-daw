export type TrackFamily = "strings" | "woodwinds" | "brass" | "percussion";

export type NotationTool = "pen" | "rest" | "select" | "eraser";
export type NotationDuration = "w" | "h" | "q" | "8" | "16" | "32";
export type NotationAccidental = "#" | "b" | "n" | null;
export type TupletMode = "normal" | "triplet" | "duplet" | "quintuplet";
export type NotationStaffClef = "treble" | "bass" | "alto" | "tenor" | "percussion";

export type WorkflowStep =
  | "INSPIRATION"
  | "MOTIF"
  | "PHRASE"
  | "THEME"
  | "HARMONY"
  | "COUNTERPOINT"
  | "ORCHESTRATION"
  | "MOVEMENT"
  | "SYMPHONY"
  | "EXPORT";

export interface Note {
  id: string;
  pitch: string;
  duration: number;
  velocity: number;
  time: number;
  instrument: string;
  track?: TrackFamily;
  /** Khuông ghi nhạc khi đặt bằng bút viết */
  staffClef?: NotationStaffClef;
  /** Trường độ ghi nhạc (đen, móc, …) */
  writtenDuration?: NotationDuration;
  dotted?: boolean;
  dynamic?: string;
  /** Marcato / accent mark on the note */
  accent?: boolean;
  /**
   * Phase 4.8 — Canonical percussion sound reference.
   * Semantic identity for pitched/unpitched percussion; not a MIDI note number.
   */
  percussionSoundId?: import("@/lib/orchestralSemantics/types").PercussionSoundId;
  /**
   * Phase 4.8 — Optional notehead override for a percussion note.
   * When absent, the map sound display.notehead is used.
   */
  percussionNotehead?: import("@/lib/instrumentTopology/percussionMapTypes").PercussionNoteheadKind;
}

export interface Tracks {
  strings: Note[];
  woodwinds: Note[];
  brass: Note[];
  percussion: Note[];
}

export interface GlobalSettings {
  tempo: number;
  key: string;
  density: number;
  year: number;
  style: string;
}

export interface MixerLevels {
  strings: number;
  woodwinds: number;
  brass: number;
  percussion: number;
}

export interface ValidationIssue {
  noteId: string;
  track: TrackFamily;
  pitch?: string;
  instrument?: string;
  message: string;
  suggestion?: string;
}

export interface ThemeAnalysis {
  suggestedKey: string;
  suggestedTempo: number;
  confidence: number;
}

export interface HarmonizationResult {
  soprano: Note[];
  alto: Note[];
  tenor: Note[];
  bass: Note[];
  chords: string[];
}

export interface PlaybackState {
  isPlaying: boolean;
  currentTime: number;
}

export const LEITMOTIFS = ["Vui", "Kịch tính", "U buồn"] as const;
export const LEITMOTIF_TAGS = LEITMOTIFS;

export const PITCHES = [
  "C3", "C#3", "D3", "D#3", "E3", "F3", "F#3", "G3", "G#3", "A3", "A#3", "B3",
  "C4", "C#4", "D4", "D#4", "E4", "F4", "F#4", "G4", "G#4", "A4", "A#4", "B4",
  "C5", "C#5", "D5", "D#5", "E5", "F5", "F#5", "G5", "G#5", "A5", "A#5", "B5",
  "C6", "C#6", "D6",
];

export const PIANO_ROLL_PITCHES = [
  "C6", "B5", "A5", "G5", "F5", "E5", "D5", "C5",
  "B4", "A4", "G4", "F4", "E4", "D4", "C4",
  "B3", "A3", "G3", "F3", "E3", "D3", "C3", "B2", "C2",
];

export function createNote(
  partial: Omit<Note, "id"> & { id?: string }
): Note {
  return {
    id: partial.id ?? crypto.randomUUID(),
    pitch: partial.pitch,
    duration: partial.duration,
    velocity: partial.velocity,
    time: partial.time,
    instrument: partial.instrument,
    track: partial.track,
    staffClef: partial.staffClef,
    writtenDuration: partial.writtenDuration,
    dotted: partial.dotted,
    dynamic: partial.dynamic,
    accent: partial.accent,
    percussionSoundId: partial.percussionSoundId,
    percussionNotehead: partial.percussionNotehead,
  };
}

export function emptyTracks(): Tracks {
  return {
    strings: [],
    woodwinds: [],
    brass: [],
    percussion: [],
  };
}
