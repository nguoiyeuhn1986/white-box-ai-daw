export type ScorePosition = {
  measureId: string;
  beat: number;
  tick?: number;
};

export type KeySignatureMode = "major" | "minor" | "modal";

/** Analytical church/modal context (distinct from engraved accidental signature). */
export type ChurchModeId =
  | "ionian"
  | "dorian"
  | "phrygian"
  | "lydian"
  | "mixolydian"
  | "aeolian"
  | "locrian";

export type KeySpellingPolicy = "preferSharps" | "preferFlats" | "preserve";

export type TempoBeatUnit =
  | "whole"
  | "half"
  | "quarter"
  | "eighth"
  | "sixteenth";

export type TempoPlacement = "above" | "below" | "system";

export type TempoTransitionKind =
  | "accelerando"
  | "ritardando"
  | "rallentando"
  | "stringendo"
  | "targetBpm";

export type TempoEvent = {
  id: string;
  position: ScorePosition;
  /**
   * Numeric metronome mark. Absent for text-only indications (e.g. Allegro)
   * — never invent a BPM for text-only events.
   */
  bpm?: number;
  text?: string;
  beatUnit?: TempoBeatUnit;
  dotted?: boolean;
  visible?: boolean;
  placement?: TempoPlacement;
};

/**
 * Gradual tempo span metadata (Phase 3I.4).
 * No playback interpolation; no generated intermediate tempo marks.
 */
export type TempoTransitionEvent = {
  id: string;
  start: ScorePosition;
  end: ScorePosition;
  kind: TempoTransitionKind;
  startBpm?: number;
  endBpm?: number;
  text?: string;
  visible?: boolean;
};

export type KeySignatureEvent = {
  id: string;
  position: ScorePosition;
  key: string;
  mode: KeySignatureMode;
  /** Explicit keyless/atonal — never silently represented as C major. */
  keyless?: boolean;
  churchMode?: ChurchModeId;
  spellingPolicy?: KeySpellingPolicy;
  customScaleId?: string;
  fifths?: number;
};

export type TimeSignatureEvent = {
  id: string;
  position: ScorePosition;
  numerator: number;
  denominator: number;
  additiveGrouping?: readonly number[];
  beatGrouping?: readonly number[];
};

export type ClefEvent = {
  id: string;
  position: ScorePosition;
  clef: string;
  /**
   * Staff-local clef timeline (Phase 3I.5).
   * Optional for back-compat; materialize falls back to document default staff.
   */
  staffId?: string;
  instrumentId?: string;
};

export type RehearsalMarkEvent = {
  id: string;
  position: ScorePosition;
  label: string;
};

export type ScoreEventKind =
  | "tempo"
  | "keySignature"
  | "timeSignature"
  | "clef"
  | "rehearsalMark";

export interface ScoreEventsState {
  tempoEvents: TempoEvent[];
  keySignatureEvents: KeySignatureEvent[];
  timeSignatureEvents: TimeSignatureEvent[];
  clefEvents: ClefEvent[];
  rehearsalMarkEvents: RehearsalMarkEvent[];
  /** Phase 3I.4 — optional for back-compat with existing snapshots. */
  tempoTransitionEvents?: TempoTransitionEvent[];
}

export interface EffectiveScoreValues {
  tempo: TempoEvent;
  keySignature: KeySignatureEvent;
  timeSignature: TimeSignatureEvent;
  clef: ClefEvent;
  rehearsalMark: RehearsalMarkEvent | null;
}

export const EMPTY_SCORE_EVENTS: ScoreEventsState = {
  tempoEvents: [],
  keySignatureEvents: [],
  timeSignatureEvents: [],
  clefEvents: [],
  rehearsalMarkEvents: [],
};
