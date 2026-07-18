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

export type MarkEnclosure = "none" | "box" | "circle";

export type RehearsalLabelPolicy = "explicit" | "alphabetic" | "numeric";

export type RehearsalPlacement = "above" | "system";

export type RehearsalMarkEvent = {
  id: string;
  position: ScorePosition;
  /**
   * Explicit text, or last derived display cache for automatic policies.
   * Display for alphabetic/numeric is always re-derived from sequence order.
   */
  label: string;
  labelPolicy?: RehearsalLabelPolicy;
  enclosure?: MarkEnclosure;
  placement?: RehearsalPlacement;
};

/**
 * Conductor navigation metadata (Phase 3I.6).
 * No playback jump graph; no repeat expansion.
 */
export type NavigationMarkKind =
  | "segno"
  | "coda"
  | "toCoda"
  | "fine"
  | "daCapo"
  | "dalSegno"
  | "daCapoAlFine"
  | "dalSegnoAlFine"
  | "daCapoAlCoda"
  | "dalSegnoAlCoda"
  | "repeatText"
  | "customNavigationText";

export type NavigationMarkEvent = {
  id: string;
  position: ScorePosition;
  kind: NavigationMarkKind;
  label?: string;
  /** Destination navigation event ID when the kind requires a target. */
  targetEventId?: string;
  /** When true, missing target is allowed and remains explicitly unresolved. */
  allowUnresolvedTarget?: boolean;
};

/** Document-level bar-number display policy (not a per-measure event). */
export type BarNumberPolicy = {
  mode: "none" | "everySystem" | "everyNMeasures" | "selectedMeasures";
  interval?: number;
  selectedMeasureIds?: readonly string[];
  startNumber: number;
  pickupNumbering: "zero" | "one" | "exclude";
  enclosure: MarkEnclosure;
};

export type ScoreAnnotationCategory =
  | "systemText"
  | "conductorInstruction"
  | "sectionHeading"
  | "instrumentInstruction"
  | "staffInstruction"
  | "boxedText"
  | "editorialText"
  | "footnoteReference"
  | "customScoreText";

export type ScoreAnnotationStyleToken =
  | "default"
  | "italic"
  | "roman"
  | "bold"
  | "smallCaps";

export type ScoreAnnotationPlacement =
  | "above"
  | "below"
  | "system"
  | "left"
  | "pageMargin";

export type ScoreAnnotationVisibility =
  | "always"
  | "fullScoreOnly"
  | "partsOnly"
  | "hidden";

/**
 * Score/system/instrument/staff annotation (Phase 3I.7).
 * Distinct from Phase 3G expression/technique text.
 * Plain Unicode only — no HTML, no pixel layout coordinates.
 */
export type ScoreAnnotationEvent = {
  id: string;
  position: ScorePosition;
  text: string;
  category: ScoreAnnotationCategory;
  scopeType: "global" | "instrument" | "staff";
  instrumentId?: string;
  staffId?: string;
  placement?: ScoreAnnotationPlacement;
  styleToken?: ScoreAnnotationStyleToken;
  enclosure?: MarkEnclosure;
  visibility?: ScoreAnnotationVisibility;
};

/** Canonical meter definition (global or displayed staff overlay). */
export type MeterDefinition = {
  numerator: number;
  denominator: number;
  additiveGrouping?: readonly number[];
  beatGrouping?: readonly number[];
};

export type StaffMeterDurationCompatibility =
  | "mustEqualGlobalMeasure"
  | "displayGroupingOnly";

/**
 * Constrained staff-local meter context (Phase 3I.8).
 * Same canonical MeasureId / global Rational timeline — never an independent grid.
 */
export type StaffMeterContextEvent = {
  id: string;
  position: ScorePosition;
  instrumentId: string;
  staffId: string;
  displayedMeter: MeterDefinition;
  beatGrouping?: readonly number[];
  durationCompatibility: StaffMeterDurationCompatibility;
};

export type ScoreEventKind =
  | "tempo"
  | "keySignature"
  | "timeSignature"
  | "clef"
  | "rehearsalMark"
  | "navigationMark"
  | "scoreAnnotation"
  | "staffMeterContext";

export interface ScoreEventsState {
  tempoEvents: TempoEvent[];
  keySignatureEvents: KeySignatureEvent[];
  timeSignatureEvents: TimeSignatureEvent[];
  clefEvents: ClefEvent[];
  rehearsalMarkEvents: RehearsalMarkEvent[];
  /** Phase 3I.4 — optional for back-compat with existing snapshots. */
  tempoTransitionEvents?: TempoTransitionEvent[];
  /** Phase 3I.6 — optional for back-compat. */
  navigationMarkEvents?: NavigationMarkEvent[];
  /** Phase 3I.7 — optional for back-compat. */
  annotationEvents?: ScoreAnnotationEvent[];
  /** Phase 3I.8 — optional for back-compat. */
  staffMeterContextEvents?: StaffMeterContextEvent[];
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
