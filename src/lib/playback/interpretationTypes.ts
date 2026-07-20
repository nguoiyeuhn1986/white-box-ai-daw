/**
 * Phase 6.3 — Provider-neutral notation-to-performance interpretation types.
 *
 * Semantic interpretation only — no VST keys, plugin params, samples, or devices.
 */

import type { MeasureId, NoteId } from "@/types/orchestralScore";
import type { ArticulationKind, DynamicKind } from "@/types/expressiveMarks";
import type { ExpressiveMarkState } from "@/types/expressiveMarks";
import type {
  ArpeggioDirection,
  GlissandoKind,
  OttavaKind,
  PedalKind,
  PerformanceMarkState,
  TremoloStrokes,
} from "@/types/performanceMarks";
import type { TieRelationState } from "@/types/notationTie";
import type { SlurRelationState } from "@/types/notationSlur";
import type { TupletGroupState } from "@/types/notationTuplet";
import type { DivisiStructure, SectionPlayingMode } from "@/lib/instrumentTopology/divisiTypes";
import type { TimelineDurationTopology } from "@/lib/structuralEditing/timelineTypes";
import type { Rational } from "@/types/scorePosition";
import type { CanonicalPitch } from "@/lib/fullScoreGeneration/types";
import type { PlaybackDiagnostic } from "./diagnostics";
import type { RationalScoreOffset, PlaybackProjection } from "./types";
import type {
  PlaybackInterpretationId,
  PlaybackInterpretationProfileId,
} from "./interpretationIdentity";
import type { PlaybackEventId, PlaybackProjectionId } from "./identity";

/** Normalized loudness / expression target in [0, 1]. */
export type NormalizedExpression = number;

export type DynamicResponseCurveKind = "linear" | "logarithmic";

export type DynamicResponseCurve = {
  kind: DynamicResponseCurveKind;
  /** Static level per notation dynamic mark. */
  levels: Readonly<Partial<Record<DynamicKind, NormalizedExpression>>>;
};

export type ArticulationPerformanceParams = {
  durationScale: number;
  attackDelayRatio: number;
  sustainHold: number;
  accentGain: number;
};

export type ArticulationInterpretationMap = Readonly<
  Partial<Record<ArticulationKind, ArticulationPerformanceParams>>
>;

export type PlaybackTimingPolicy = {
  staccatoDurationRatio: number;
  staccatissimoDurationRatio: number;
  fermataHoldRatio: number;
  /** When true, tuplet members keep strict proportional spacing. */
  tupletStrict: boolean;
};

export type PlaybackLegatoPolicy = {
  /** Tied notes sustain without re-attack. */
  tieSustain: boolean;
  /** Semantic overlap ratio for slurred legato (0–0.5 of note duration). */
  slurOverlapRatio: number;
  /** Slurs may imply portamento when glissando absent. */
  slurPortamento: boolean;
};

export type PlaybackOrnamentPolicy = {
  tremoloRateHz: number;
  arpeggioSpreadMs: number;
  glissandoCurve: "linear" | "exponential";
};

export type PlaybackInterpretationProfile = {
  id: PlaybackInterpretationProfileId;
  name: string;
  dynamicCurve: DynamicResponseCurve;
  articulationMappings: ArticulationInterpretationMap;
  timingPolicy: PlaybackTimingPolicy;
  legatoPolicy: PlaybackLegatoPolicy;
  ornamentPolicy: PlaybackOrnamentPolicy;
};

export type InterpretedTremoloParams = {
  strokes: TremoloStrokes;
  rateHz: number;
};

export type InterpretedArpeggioParams = {
  direction: ArpeggioDirection;
  spreadMs: number;
};

export type InterpretedGlissandoParams = {
  kind: GlissandoKind;
  targetPitch: CanonicalPitch;
  curve: "linear" | "exponential";
};

export type InterpretedOttavaParams = {
  kind: OttavaKind;
  /** Semitone shift applied to sounding pitch (+12, -12, +24, -24). */
  semitoneShift: number;
};

export type InterpretedPedalParams = {
  kind: PedalKind;
  engaged: boolean;
};

export type InterpretedTupletParams = {
  tupletId: string;
  actualNotes: number;
  normalNotes: number;
};

export type InterpretedNoteParameters = {
  eventId: PlaybackEventId;
  sourceNoteId: NoteId;
  instrumentId: string;
  startOffset: RationalScoreOffset;
  performedDuration: Rational;
  soundingPitch: CanonicalPitch;
  expression: NormalizedExpression;
  velocity: number;
  attackDelayRatio: number;
  releaseTrimRatio: number;
  tiedFromPrevious: boolean;
  tiedToNext: boolean;
  legatoFromPrevious: boolean;
  legatoToNext: boolean;
  articulations: readonly ArticulationKind[];
  techniqueTags: readonly string[];
  expressionTextTags: readonly string[];
  sectionMode?: SectionPlayingMode;
  pedal?: InterpretedPedalParams;
  ottava?: InterpretedOttavaParams;
  tremolo?: InterpretedTremoloParams;
  arpeggio?: InterpretedArpeggioParams;
  glissando?: InterpretedGlissandoParams;
  tuplet?: InterpretedTupletParams;
};

export type PlaybackInterpretation = {
  id: PlaybackInterpretationId;
  projectionId: PlaybackProjectionId;
  profileId: PlaybackInterpretationProfileId;
  sourceFingerprint: string;
  events: readonly InterpretedNoteParameters[];
  diagnostics: readonly PlaybackDiagnostic[];
};

export type PlaybackInterpretationInput = {
  projection: PlaybackProjection;
  profile: PlaybackInterpretationProfile;
  topology: TimelineDurationTopology;
  measureOrder: readonly MeasureId[];
  expressiveMarks?: ExpressiveMarkState;
  performanceMarks?: PerformanceMarkState;
  tieState?: TieRelationState;
  slurState?: SlurRelationState;
  tupletState?: TupletGroupState;
  divisiStructures?: readonly DivisiStructure[];
};
