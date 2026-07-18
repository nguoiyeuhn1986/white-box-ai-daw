export type ScorePosition = {
  measureId: string;
  beat: number;
  tick?: number;
};

export type KeySignatureMode = "major" | "minor" | "modal";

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
