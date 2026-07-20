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
  /** Static level per notation dynamic mark. Bounded [0, 1]. */
  levels: Readonly<Partial<Record<DynamicKind, NormalizedExpression>>>;
  /** Hard bounds for derived expression (mixer gain remains separate). */
  minExpression: NormalizedExpression;
  maxExpression: NormalizedExpression;
};

export type HairpinEndpointPolicy = {
  missingStartExpression: NormalizedExpression;
  missingEndExpression: NormalizedExpression;
};

export type ArticulationCategory =
  | "normal"
  | "staccato"
  | "staccatissimo"
  | "tenuto"
  | "accent"
  | "marcato"
  | "fermata";

export type ArticulationReleaseBehavior = "normal" | "cut" | "sustain";

export type ArticulationPerformanceParams = {
  category: ArticulationCategory;
  gateRatio: number;
  attackEmphasis: number;
  releaseBehavior: ArticulationReleaseBehavior;
  durationScale: number;
  attackDelayRatio: number;
  sustainHold: number;
  accentGain: number;
  preferredCapability?: string;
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
  arpeggioMaxSpreadMs: number;
  glissandoCurve: "linear" | "exponential";
  glissandoSupported: boolean;
};

export type PlaybackInterpretationProfile = {
  id: PlaybackInterpretationProfileId;
  name: string;
  dynamicCurve: DynamicResponseCurve;
  hairpinEndpointPolicy: HairpinEndpointPolicy;
  articulationMappings: ArticulationInterpretationMap;
  timingPolicy: PlaybackTimingPolicy;
  legatoPolicy: PlaybackLegatoPolicy;
  ornamentPolicy: PlaybackOrnamentPolicy;
};

export type InterpretedTremoloParams = {
  strokes: TremoloStrokes;
  rateHz: number;
  mode: "single" | "between";
  measured: boolean;
};

export type InterpretedArpeggioParams = {
  direction: ArpeggioDirection;
  spreadMs: number;
  /** Playback-only attack offsets relative to chord onset (ms). */
  attackOffsetsMs: readonly number[];
};

export type InterpretedGlissandoParams = {
  kind: GlissandoKind;
  targetPitch: CanonicalPitch;
  curve: "linear" | "exponential";
  transitionIntent: "continuous" | "stepped" | "unsupported";
};

export type InterpretedOttavaParams = {
  kind: OttavaKind;
  /** Semantic marker only — concert pitch is never re-transposed. */
  notationOnly: true;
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
  /** Musical expression (0–1). Separate from mixer/master gain. */
  gateRatio: number;
  attackEmphasis: number;
  releaseBehavior: ArticulationReleaseBehavior;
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
