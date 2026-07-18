/**
 * Phase 3I.1 — Versioned score-event command contracts (payloads only).
 *
 * Handlers for meter/key/tempo land in later 3I segments.
 * Tonality commands operate on key-signature semantics (no TonalityContextEvent).
 */

import type {
  ClefType,
  InstrumentId,
  MeasureId,
  ScoreEventId,
  StaffId,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import type {
  KeySignatureMode,
  TempoBeatUnit,
  TempoPlacement,
  TempoTransitionKind,
} from "@/types/scoreEvents";
import type { BarNumberPolicy, ScoreEventScope } from "./types";

export const SCORE_EVENT_COMMAND_VERSION = 1 as const;

export const SET_TIME_SIGNATURE_V1 = "SET_TIME_SIGNATURE_V1" as const;
export const REMOVE_TIME_SIGNATURE_V1 = "REMOVE_TIME_SIGNATURE_V1" as const;
export const SET_KEY_SIGNATURE_V1 = "SET_KEY_SIGNATURE_V1" as const;
export const REMOVE_KEY_SIGNATURE_V1 = "REMOVE_KEY_SIGNATURE_V1" as const;
export const SET_TONALITY_CONTEXT_V1 = "SET_TONALITY_CONTEXT_V1" as const;
export const REMOVE_TONALITY_CONTEXT_V1 = "REMOVE_TONALITY_CONTEXT_V1" as const;
export const SET_TEMPO_MARK_V1 = "SET_TEMPO_MARK_V1" as const;
export const UPDATE_TEMPO_MARK_V1 = "UPDATE_TEMPO_MARK_V1" as const;
export const REMOVE_TEMPO_MARK_V1 = "REMOVE_TEMPO_MARK_V1" as const;
export const CREATE_TEMPO_TRANSITION_V1 = "CREATE_TEMPO_TRANSITION_V1" as const;
export const UPDATE_TEMPO_TRANSITION_V1 = "UPDATE_TEMPO_TRANSITION_V1" as const;
export const REMOVE_TEMPO_TRANSITION_V1 = "REMOVE_TEMPO_TRANSITION_V1" as const;
export const ADD_CLEF_CHANGE_V1 = "ADD_CLEF_CHANGE_V1" as const;
export const UPDATE_CLEF_CHANGE_V1 = "UPDATE_CLEF_CHANGE_V1" as const;
export const REMOVE_CLEF_CHANGE_V1 = "REMOVE_CLEF_CHANGE_V1" as const;
export const ADD_REHEARSAL_MARK_V1 = "ADD_REHEARSAL_MARK_V1" as const;
export const UPDATE_REHEARSAL_MARK_V1 = "UPDATE_REHEARSAL_MARK_V1" as const;
export const REMOVE_REHEARSAL_MARK_V1 = "REMOVE_REHEARSAL_MARK_V1" as const;
export const ADD_NAVIGATION_MARK_V1 = "ADD_NAVIGATION_MARK_V1" as const;
export const UPDATE_NAVIGATION_MARK_V1 = "UPDATE_NAVIGATION_MARK_V1" as const;
export const REMOVE_NAVIGATION_MARK_V1 = "REMOVE_NAVIGATION_MARK_V1" as const;
export const SET_BAR_NUMBER_POLICY_V1 = "SET_BAR_NUMBER_POLICY_V1" as const;
export const ADD_SCORE_ANNOTATION_V1 = "ADD_SCORE_ANNOTATION_V1" as const;
export const UPDATE_SCORE_ANNOTATION_V1 = "UPDATE_SCORE_ANNOTATION_V1" as const;
export const REMOVE_SCORE_ANNOTATION_V1 = "REMOVE_SCORE_ANNOTATION_V1" as const;
export const SET_STAFF_METER_CONTEXTS_V1 = "SET_STAFF_METER_CONTEXTS_V1" as const;
export const REMOVE_STAFF_METER_CONTEXT_V1 =
  "REMOVE_STAFF_METER_CONTEXT_V1" as const;

export const SCORE_EVENT_COMMAND_TYPES = Object.freeze([
  SET_TIME_SIGNATURE_V1,
  REMOVE_TIME_SIGNATURE_V1,
  SET_KEY_SIGNATURE_V1,
  REMOVE_KEY_SIGNATURE_V1,
  SET_TONALITY_CONTEXT_V1,
  REMOVE_TONALITY_CONTEXT_V1,
  SET_TEMPO_MARK_V1,
  UPDATE_TEMPO_MARK_V1,
  REMOVE_TEMPO_MARK_V1,
  CREATE_TEMPO_TRANSITION_V1,
  UPDATE_TEMPO_TRANSITION_V1,
  REMOVE_TEMPO_TRANSITION_V1,
  ADD_CLEF_CHANGE_V1,
  UPDATE_CLEF_CHANGE_V1,
  REMOVE_CLEF_CHANGE_V1,
  ADD_REHEARSAL_MARK_V1,
  UPDATE_REHEARSAL_MARK_V1,
  REMOVE_REHEARSAL_MARK_V1,
  ADD_NAVIGATION_MARK_V1,
  UPDATE_NAVIGATION_MARK_V1,
  REMOVE_NAVIGATION_MARK_V1,
  SET_BAR_NUMBER_POLICY_V1,
  ADD_SCORE_ANNOTATION_V1,
  UPDATE_SCORE_ANNOTATION_V1,
  REMOVE_SCORE_ANNOTATION_V1,
  SET_STAFF_METER_CONTEXTS_V1,
  REMOVE_STAFF_METER_CONTEXT_V1,
] as const);

export type ScoreEventCommandType =
  (typeof SCORE_EVENT_COMMAND_TYPES)[number];

export type ScoreEventAnchorPayload = {
  measureId: MeasureId;
  position: Rational;
};

/**
 * Canonical meter payload for SET_TIME_SIGNATURE_V1 (Phase 3I.2).
 * Additive parts (e.g. 3+2/8) are validated to sum to numerator.
 */
export type TimeSignatureMeterPayloadV1 = {
  numerator: number;
  denominator: number;
  /** Additive grouping parts in beat units of the denominator (e.g. [3, 2] for 3+2/8). */
  additiveGrouping?: readonly number[];
  /** Optional beat-grouping hint for beaming/conductorial display. */
  beatGrouping?: readonly number[];
};

export type TimeSignatureContentPolicy =
  | "requireFit"
  | "reflowWithinExistingMeasures";

export type TimeSignatureFollowingContextPolicy =
  | "untilNextEvent"
  | "singleMeasureOverride";

export type SetTimeSignaturePayloadV1 = ScoreEventAnchorPayload & {
  meter: TimeSignatureMeterPayloadV1;
  contentPolicy: TimeSignatureContentPolicy;
  followingContextPolicy: TimeSignatureFollowingContextPolicy;
  /** Defaults to global. */
  scope?: ScoreEventScope;
  /** When set, updates an existing event in place (same canonical ID). */
  eventId?: ScoreEventId;
};

export type RemoveTimeSignaturePayloadV1 = {
  eventId: ScoreEventId;
};

export type SetKeySignaturePayloadV1 = ScoreEventAnchorPayload & {
  key: string;
  mode: KeySignatureMode;
  fifths?: number;
  /** Explicit keyless/atonal engraved state. */
  keyless?: boolean;
  spellingPolicy?: import("@/types/scoreEvents").KeySpellingPolicy;
  /**
   * When "reject", refuse if another key event already occupies the anchor.
   * Default "update" updates the existing event in place.
   */
  duplicateAnchorPolicy?: "update" | "reject";
  scope?: ScoreEventScope;
  eventId?: ScoreEventId;
};

export type RemoveKeySignaturePayloadV1 = {
  eventId: ScoreEventId;
};

/**
 * Analytical tonality context on the canonical key timeline
 * (no separate TonalityContextEvent).
 */
export type SetTonalityContextPayloadV1 = ScoreEventAnchorPayload & {
  key: string;
  mode: KeySignatureMode;
  fifths?: number;
  keyless?: boolean;
  churchMode?: import("@/types/scoreEvents").ChurchModeId;
  spellingPolicy?: import("@/types/scoreEvents").KeySpellingPolicy;
  customScaleId?: string | null;
  duplicateAnchorPolicy?: "update" | "reject";
  scope?: ScoreEventScope;
  eventId?: ScoreEventId;
};

export type RemoveTonalityContextPayloadV1 = {
  eventId: ScoreEventId;
};

export type SetTempoMarkPayloadV1 = ScoreEventAnchorPayload & {
  /** Omit for text-only indications — never invent a numeric tempo. */
  bpm?: number;
  text?: string;
  beatUnit?: TempoBeatUnit;
  dotted?: boolean;
  visible?: boolean;
  placement?: TempoPlacement;
  /**
   * When "reject", refuse if another tempo mark already occupies the anchor.
   * Default "update" updates the existing event in place.
   */
  duplicateAnchorPolicy?: "update" | "reject";
  scope?: ScoreEventScope;
  eventId?: ScoreEventId;
};

export type UpdateTempoMarkPayloadV1 = {
  eventId: ScoreEventId;
  measureId?: MeasureId;
  position?: Rational;
  bpm?: number | null;
  text?: string | null;
  beatUnit?: TempoBeatUnit | null;
  dotted?: boolean | null;
  visible?: boolean | null;
  placement?: TempoPlacement | null;
};

export type RemoveTempoMarkPayloadV1 = {
  eventId: ScoreEventId;
};

export type CreateTempoTransitionPayloadV1 = ScoreEventAnchorPayload & {
  kind: TempoTransitionKind;
  end: ScoreEventAnchorPayload;
  startBpm?: number;
  endBpm?: number;
  text?: string;
  visible?: boolean;
  scope?: ScoreEventScope;
};

export type UpdateTempoTransitionPayloadV1 = {
  eventId: ScoreEventId;
  kind?: TempoTransitionKind;
  start?: ScoreEventAnchorPayload;
  end?: ScoreEventAnchorPayload;
  startBpm?: number | null;
  endBpm?: number | null;
  text?: string | null;
  visible?: boolean | null;
};

export type RemoveTempoTransitionPayloadV1 = {
  eventId: ScoreEventId;
};

export type AddClefChangePayloadV1 = ScoreEventAnchorPayload & {
  instrumentId: InstrumentId;
  staffId: StaffId;
  clef: ClefType;
};

export type UpdateClefChangePayloadV1 = {
  eventId: ScoreEventId;
  measureId?: MeasureId;
  position?: Rational;
  clef?: ClefType;
};

export type RemoveClefChangePayloadV1 = {
  eventId: ScoreEventId;
};

export type AddRehearsalMarkPayloadV1 = ScoreEventAnchorPayload & {
  labelPolicy: import("@/types/scoreEvents").RehearsalLabelPolicy;
  /** Required when labelPolicy is "explicit". */
  text?: string;
  enclosure?: import("@/types/scoreEvents").MarkEnclosure;
  placement?: import("@/types/scoreEvents").RehearsalPlacement;
  /**
   * When "reject", refuse if another rehearsal mark already occupies the anchor.
   * Default "update" updates the existing event in place.
   */
  duplicateAnchorPolicy?: "update" | "reject";
  scope?: ScoreEventScope;
};

export type UpdateRehearsalMarkPayloadV1 = {
  eventId: ScoreEventId;
  measureId?: MeasureId;
  position?: Rational;
  labelPolicy?: import("@/types/scoreEvents").RehearsalLabelPolicy;
  text?: string | null;
  enclosure?: import("@/types/scoreEvents").MarkEnclosure | null;
  placement?: import("@/types/scoreEvents").RehearsalPlacement | null;
};

export type RemoveRehearsalMarkPayloadV1 = {
  eventId: ScoreEventId;
};

export type NavigationMarkKind = import("@/types/scoreEvents").NavigationMarkKind;

export type AddNavigationMarkPayloadV1 = ScoreEventAnchorPayload & {
  kind: NavigationMarkKind;
  label?: string;
  targetEventId?: ScoreEventId;
  /**
   * Default "requireResolved" when the kind needs a destination.
   * "allowUnresolved" keeps the mark with an explicitly unresolved target.
   */
  targetResolutionPolicy?: "requireResolved" | "allowUnresolved";
  scope?: ScoreEventScope;
};

export type UpdateNavigationMarkPayloadV1 = {
  eventId: ScoreEventId;
  measureId?: MeasureId;
  position?: Rational;
  kind?: NavigationMarkKind;
  label?: string | null;
  targetEventId?: ScoreEventId | null;
  targetResolutionPolicy?: "requireResolved" | "allowUnresolved";
};

export type RemoveNavigationMarkPayloadV1 = {
  eventId: ScoreEventId;
};

export type SetBarNumberPolicyPayloadV1 = {
  policy: BarNumberPolicy;
};

export type AddScoreAnnotationPayloadV1 = ScoreEventAnchorPayload & {
  text: string;
  category: import("@/types/scoreEvents").ScoreAnnotationCategory;
  scope: ScoreEventScope;
  placement?: import("@/types/scoreEvents").ScoreAnnotationPlacement;
  styleToken?: import("@/types/scoreEvents").ScoreAnnotationStyleToken;
  enclosure?: import("@/types/scoreEvents").MarkEnclosure;
  visibility?: import("@/types/scoreEvents").ScoreAnnotationVisibility;
};

export type UpdateScoreAnnotationPayloadV1 = {
  eventId: ScoreEventId;
  measureId?: MeasureId;
  position?: Rational;
  text?: string;
  category?: import("@/types/scoreEvents").ScoreAnnotationCategory;
  scope?: ScoreEventScope;
  placement?: import("@/types/scoreEvents").ScoreAnnotationPlacement | null;
  styleToken?: import("@/types/scoreEvents").ScoreAnnotationStyleToken | null;
  enclosure?: import("@/types/scoreEvents").MarkEnclosure | null;
  visibility?: import("@/types/scoreEvents").ScoreAnnotationVisibility | null;
};

export type RemoveScoreAnnotationPayloadV1 = {
  eventId: ScoreEventId;
};

export type SetStaffMeterContextEntryV1 = ScoreEventAnchorPayload & {
  instrumentId: InstrumentId;
  staffId: StaffId;
  displayedMeter: import("@/types/scoreEvents").MeterDefinition;
  beatGrouping?: readonly number[];
  durationCompatibility?: import("@/types/scoreEvents").StaffMeterDurationCompatibility;
  /** Always rejected when true — Phase 3I constrained polymeter only. */
  requestIndependentMeasureGrid?: boolean;
  /** Always rejected when non-empty. */
  staffLocalMeasureIds?: readonly MeasureId[];
};

export type SetStaffMeterContextsPayloadV1 = {
  /** All-or-nothing batch; one invalid entry rejects the whole command. */
  entries: readonly SetStaffMeterContextEntryV1[];
};

export type RemoveStaffMeterContextPayloadV1 = {
  eventId: ScoreEventId;
};

export type ScoreEventCommandPayloadV1 =
  | SetTimeSignaturePayloadV1
  | RemoveTimeSignaturePayloadV1
  | SetKeySignaturePayloadV1
  | RemoveKeySignaturePayloadV1
  | SetTonalityContextPayloadV1
  | RemoveTonalityContextPayloadV1
  | SetTempoMarkPayloadV1
  | UpdateTempoMarkPayloadV1
  | RemoveTempoMarkPayloadV1
  | CreateTempoTransitionPayloadV1
  | UpdateTempoTransitionPayloadV1
  | RemoveTempoTransitionPayloadV1
  | AddClefChangePayloadV1
  | UpdateClefChangePayloadV1
  | RemoveClefChangePayloadV1
  | AddRehearsalMarkPayloadV1
  | UpdateRehearsalMarkPayloadV1
  | RemoveRehearsalMarkPayloadV1
  | AddNavigationMarkPayloadV1
  | UpdateNavigationMarkPayloadV1
  | RemoveNavigationMarkPayloadV1
  | SetBarNumberPolicyPayloadV1
  | AddScoreAnnotationPayloadV1
  | UpdateScoreAnnotationPayloadV1
  | RemoveScoreAnnotationPayloadV1
  | SetStaffMeterContextsPayloadV1
  | RemoveStaffMeterContextPayloadV1;

/** Serializable command envelope shape (contracts only). */
export type ScoreEventCommandContractV1<
  TType extends ScoreEventCommandType = ScoreEventCommandType,
  TPayload extends ScoreEventCommandPayloadV1 = ScoreEventCommandPayloadV1,
> = {
  type: TType;
  version: typeof SCORE_EVENT_COMMAND_VERSION;
  payload: TPayload;
};
