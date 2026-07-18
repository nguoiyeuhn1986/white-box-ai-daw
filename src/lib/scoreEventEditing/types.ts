/**
 * Phase 3I.1 — Canonical score-event command-model types.
 *
 * Contracts and pure helpers only. No mutation handlers. No React UI.
 * Canonical owner remains OrchestralScoreDocument.scoreEvents — no parallel timeline.
 */

import type {
  InstrumentId,
  MeasureId,
  ScoreEventId,
  StaffId,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import type {
  ClefScoreEvent,
  KeySignatureScoreEvent,
  NavigationMarkScoreEvent,
  RehearsalMarkScoreEvent,
  ScoreAnnotationScoreEvent,
  ScoreEvent,
  StaffMeterContextScoreEvent,
  TempoScoreEvent,
  TempoTransitionScoreEvent,
  TimeSignatureScoreEvent,
} from "@/types/scoreEventsScoped";

/** Explicit event scope — never inferred from display text. */
export type ScoreEventScope =
  | { type: "global" }
  | { type: "instrument"; instrumentId: InstrumentId }
  | { type: "staff"; instrumentId: InstrumentId; staffId: StaffId };

/**
 * Shared temporal envelope for planning / resolution.
 * Maps onto ScoreEvent.position ({ measureId, offset }) in persistence.
 */
export type CanonicalScoreEventBase = {
  id: ScoreEventId;
  measureId: MeasureId;
  position: Rational;
};

/**
 * Global musical-context events.
 * Tonality is carried by KeySignatureScoreEvent (key + mode) — no TonalityContextEvent.
 * Gradual tempo spans use TempoTransitionScoreEvent (one ID across systems).
 */
export type CanonicalGlobalScoreEvent =
  | TempoScoreEvent
  | TempoTransitionScoreEvent
  | KeySignatureScoreEvent
  | TimeSignatureScoreEvent
  | RehearsalMarkScoreEvent
  | NavigationMarkScoreEvent
  | ScoreAnnotationScoreEvent;

export type CanonicalStaffContextEvent =
  | ClefScoreEvent
  | StaffMeterContextScoreEvent
  | ScoreAnnotationScoreEvent;

export type CanonicalScoreEvent = ScoreEvent;

export type ScoreEventFamily =
  | "tempo"
  | "tempoTransition"
  | "keySignature"
  | "timeSignature"
  | "clef"
  | "rehearsalMark"
  | "navigationMark"
  | "scoreAnnotation"
  | "staffMeterContext"
  | "barNumberPolicy";

export type ScoreEventChangeSet = {
  createdEventIds: readonly ScoreEventId[];
  updatedEventIds: readonly ScoreEventId[];
  removedEventIds: readonly ScoreEventId[];
  affectedMeasureIds: readonly MeasureId[];
  affectedInstrumentIds: readonly InstrumentId[];
  affectedStaffIds: readonly StaffId[];
  eventFamiliesChanged: readonly ScoreEventFamily[];
  effectiveContextChanged: boolean;
  measureDurationContextChanged: boolean;
  systemStartSignatureChanged: boolean;
  spacingLayoutContextChanged: boolean;
  navigationMetadataChanged: boolean;
};

/** Document-level bar-number policy (not a timeline event). */
export type BarNumberPolicy = {
  startNumber: number;
  /** When true, implicit/pickup measures are omitted from the visible sequence. */
  skipImplicitMeasures: boolean;
  /** Optional absolute overrides keyed by MeasureId string. */
  measureOverrides?: Readonly<Record<string, number>>;
};

export type ScoreEventCommandScope = {
  measureIds?: readonly MeasureId[];
  instrumentIds?: readonly InstrumentId[];
  staffIds?: readonly StaffId[];
  eventIds?: readonly ScoreEventId[];
};

export type EffectiveMeter = {
  numerator: number;
  denominator: number;
  eventId: ScoreEventId | null;
};

export type EffectiveKey = {
  key: string;
  fifths: number;
  mode: "major" | "minor" | "modal";
  eventId: ScoreEventId | null;
};

/** Tonality context derived from key-signature events (no separate event type). */
export type EffectiveTonality = EffectiveKey;

export type EffectiveTempo = {
  /** Numeric BPM from the last mark that carries one — never invented from text-only. */
  bpm: number | null;
  text?: string;
  eventId: ScoreEventId | null;
  beatUnit?: import("@/types/scoreEvents").TempoBeatUnit;
  dotted?: boolean;
};

export type EffectiveClef = {
  clef: string;
  eventId: ScoreEventId | null;
  staffId: StaffId | null;
};

export type ActiveInstrumentContext = {
  instrumentId: InstrumentId;
  registryInstrumentId: string;
  source: "primary" | "change";
  changeEventId?: string;
};
