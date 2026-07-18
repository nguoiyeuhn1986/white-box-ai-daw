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

export type TempoEvent = {
  id: string;
  position: ScorePosition;
  bpm: number;
  text?: string;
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
