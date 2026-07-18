import type {
  ClefType,
  InstrumentId,
  ScoreEventId,
  StaffId,
} from "@/types/orchestralScore";
import type { ScorePosition } from "@/types/scorePosition";

export type TempoPayload = {
  /** Absent for text-only indications — do not invent a numeric tempo. */
  bpm?: number;
  text?: string;
  beatUnit?: import("@/types/scoreEvents").TempoBeatUnit;
  dotted?: boolean;
  visible?: boolean;
  placement?: import("@/types/scoreEvents").TempoPlacement;
};

export type TempoTransitionPayload = {
  kind: import("@/types/scoreEvents").TempoTransitionKind;
  endMeasureId: import("@/types/orchestralScore").MeasureId;
  endOffset: import("@/types/scorePosition").Rational;
  startBpm?: number;
  endBpm?: number;
  text?: string;
  visible?: boolean;
};
export type ChurchModeId =
  | "ionian"
  | "dorian"
  | "phrygian"
  | "lydian"
  | "mixolydian"
  | "aeolian"
  | "locrian";
export type KeySpellingPolicy = "preferSharps" | "preferFlats" | "preserve";
/**
 * Concert key signature + optional analytical tonality fields.
 * Keyless/atonal is explicit (`keyless: true`) — never stored as C major.
 */
export type KeySignaturePayload = {
  key: string;
  fifths: number;
  mode: "major" | "minor" | "modal";
  keyless?: boolean;
  churchMode?: ChurchModeId;
  spellingPolicy?: KeySpellingPolicy;
  customScaleId?: string;
};
export type TimeSignaturePayload = {
  numerator: number;
  denominator: number;
  additiveGrouping?: readonly number[];
  beatGrouping?: readonly number[];
};
export type ClefPayload = { clef: ClefType };
export type RehearsalMarkPayload = {
  label: string;
  labelPolicy?: import("@/types/scoreEvents").RehearsalLabelPolicy;
  enclosure?: import("@/types/scoreEvents").MarkEnclosure;
  placement?: import("@/types/scoreEvents").RehearsalPlacement;
};
export type NavigationMarkPayload = {
  kind: import("@/types/scoreEvents").NavigationMarkKind;
  label?: string;
  targetEventId?: ScoreEventId;
  allowUnresolvedTarget?: boolean;
};
export type ScoreAnnotationPayload = {
  text: string;
  category: import("@/types/scoreEvents").ScoreAnnotationCategory;
  placement?: import("@/types/scoreEvents").ScoreAnnotationPlacement;
  styleToken?: import("@/types/scoreEvents").ScoreAnnotationStyleToken;
  enclosure?: import("@/types/scoreEvents").MarkEnclosure;
  visibility?: import("@/types/scoreEvents").ScoreAnnotationVisibility;
};
export type StaffMeterContextPayload = {
  displayedMeter: import("@/types/scoreEvents").MeterDefinition;
  beatGrouping?: readonly number[];
  durationCompatibility: import("@/types/scoreEvents").StaffMeterDurationCompatibility;
};

type ScoreEventBase = {
  id: ScoreEventId;
  position: ScorePosition;
  createdAt: string;
  updatedAt: string;
};

export type TempoScoreEvent = ScoreEventBase & {
  type: "tempo";
  scope: "global" | "system";
  payload: TempoPayload;
};

/**
 * Gradual tempo transition span. `position` is the start anchor;
 * end lives in payload. One canonical ID across systems.
 */
export type TempoTransitionScoreEvent = ScoreEventBase & {
  type: "tempoTransition";
  scope: "global" | "system";
  payload: TempoTransitionPayload;
};

/**
 * Concert-key signature + mode. Tonality context is represented here —
 * there is no separate TonalityContextEvent.
 */
export type KeySignatureScoreEvent = ScoreEventBase & {
  type: "keySignature";
  scope: "global" | "system";
  payload: KeySignaturePayload;
};

export type TimeSignatureScoreEvent = ScoreEventBase & {
  type: "timeSignature";
  scope: "global" | "system";
  payload: TimeSignaturePayload;
};

export type ClefScoreEvent = ScoreEventBase & {
  type: "clef";
  scope: "staff";
  staffId: StaffId;
  payload: ClefPayload;
};

export type RehearsalMarkScoreEvent = ScoreEventBase & {
  type: "rehearsalMark";
  scope: "global" | "system";
  payload: RehearsalMarkPayload;
};

export type NavigationMarkScoreEvent = ScoreEventBase & {
  type: "navigationMark";
  scope: "global" | "system";
  payload: NavigationMarkPayload;
};

export type ScoreAnnotationScoreEvent = ScoreEventBase & {
  type: "scoreAnnotation";
  scope: "global" | "system" | "instrument" | "staff";
  instrumentId?: InstrumentId;
  staffId?: StaffId;
  payload: ScoreAnnotationPayload;
};

/**
 * Constrained staff-local meter context for polymeter display.
 * Does not replace the global time-signature timeline or measure duration.
 */
export type StaffMeterContextScoreEvent = ScoreEventBase & {
  type: "staffMeterContext";
  scope: "staff";
  instrumentId: InstrumentId;
  staffId: StaffId;
  payload: StaffMeterContextPayload;
};

export type ScoreEvent =
  | TempoScoreEvent
  | TempoTransitionScoreEvent
  | KeySignatureScoreEvent
  | TimeSignatureScoreEvent
  | ClefScoreEvent
  | RehearsalMarkScoreEvent
  | NavigationMarkScoreEvent
  | ScoreAnnotationScoreEvent
  | StaffMeterContextScoreEvent;

export type ValidationResult =
  | { valid: true }
  | { valid: false; errors: string[] };

export function validateScoreEvent(event: ScoreEvent): ValidationResult {
  const errors: string[] = [];
  if (event.type === "clef" || event.type === "staffMeterContext") {
    const kind = event.type;
    if (!event.staffId) {
      errors.push(`${kind} events require staffId`);
    }
    if (event.type === "staffMeterContext" && !event.instrumentId) {
      errors.push("staffMeterContext events require instrumentId");
    }
  } else if (
    event.type === "tempo" ||
    event.type === "tempoTransition" ||
    event.type === "keySignature" ||
    event.type === "timeSignature" ||
    event.type === "rehearsalMark" ||
    event.type === "navigationMark"
  ) {
    if (event.scope !== "global" && event.scope !== "system") {
      errors.push(`${event.type} events must be global or system scoped`);
    }
  } else if (event.type === "scoreAnnotation") {
    if (event.scope === "staff" && !event.staffId) {
      errors.push("staff-scoped scoreAnnotation requires staffId");
    }
    if (event.scope === "instrument" && !event.instrumentId) {
      errors.push("instrument-scoped scoreAnnotation requires instrumentId");
    }
  }
  return errors.length === 0 ? { valid: true } : { valid: false, errors };
}
