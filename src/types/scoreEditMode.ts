export type ScoreEditMode =
  | "select"
  | "noteInput"
  | "insert"
  | "repitch"
  | "chordInput";

export type ScoreVoice = 1 | 2 | 3 | 4;
export type ScoreInputClef = "treble" | "bass" | "alto" | "tenor" | "percussion";

/** Rhythmic insertion caret for Note Input Mode. */
export interface ScoreInputCaret {
  measure: number;
  beatInMeasure: number;
  clef: ScoreInputClef;
  pitch: string;
  voice: ScoreVoice;
  /** Physical Current Part staff identity (Phase 2F.2D). */
  staffId?: import("@/types/orchestralScore").StaffId;
  staffIndex?: number;
  instrumentId?: string;
}

export const SCORE_EDIT_MODE_LABELS: Record<ScoreEditMode, string> = {
  select: "SELECT",
  noteInput: "NOTE INPUT",
  insert: "INSERT",
  repitch: "RE-PITCH",
  chordInput: "CHORD INPUT",
};

export const DEFAULT_INPUT_CARET: ScoreInputCaret = {
  measure: 0,
  beatInMeasure: 0,
  clef: "treble",
  pitch: "B4",
  voice: 1,
};
