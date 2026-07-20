/**
 * Phase 5.7 — Rhythm, articulation, and dynamic projection contracts.
 *
 * Completes the proposed-event / proposed-mark model. Output is non-canonical
 * until Phase 5.8 apply. No score mutation here.
 */

import type {
  InstrumentId,
  MeasureId,
  NoteId,
  StaffId,
  TrackId,
  VoiceId,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import type {
  ArticulationKind,
  DynamicKind,
  HairpinKind,
} from "@/types/expressiveMarks";
import type { GenerationDiagnostic } from "./diagnostics";
import type {
  CanonicalPitch,
  GenerationLocalId,
  GenerationSourceReference,
  OrchestralGenerationRole,
} from "./types";
import type { ProposedSectionDirective } from "./textureTypes";

export type ProposedGeneratedNote = {
  localId: GenerationLocalId;
  sourceRefs: readonly GenerationSourceReference[];
  assignmentId: GenerationLocalId;
  instrumentId: InstrumentId;
  trackId: TrackId;
  staffId: StaffId;
  voiceId: VoiceId;
  measureId: MeasureId;
  position: Rational;
  duration: Rational;
  pitch: CanonicalPitch;
  role: OrchestralGenerationRole;
};

export type MarkProvenance = "preserved" | "adapted" | "newlyProposed";

export type ProposedArticulation = {
  readonly mark: "articulation";
  localId: GenerationLocalId;
  kind: ArticulationKind;
  targetLocalIds: readonly GenerationLocalId[];
  provenance: MarkProvenance;
  sourceMarkId?: string;
  sourceRefs: readonly GenerationSourceReference[];
};

export type ProposedDynamic = {
  readonly mark: "dynamic";
  localId: GenerationLocalId;
  kind: DynamicKind;
  instrumentId: InstrumentId;
  staffId: StaffId;
  measureId: MeasureId;
  position: Rational;
  provenance: MarkProvenance;
  sourceMarkId?: string;
  sourceRefs: readonly GenerationSourceReference[];
};

export type ProposedHairpin = {
  readonly mark: "hairpin";
  localId: GenerationLocalId;
  kind: HairpinKind;
  instrumentId: InstrumentId;
  staffId: StaffId;
  start: GlobalRationalPosition;
  end: GlobalRationalPosition;
  provenance: MarkProvenance;
  sourceMarkId?: string;
  sourceRefs: readonly GenerationSourceReference[];
};

export type ProposedExpressionText = {
  readonly mark: "expressionText";
  localId: GenerationLocalId;
  text: string;
  category: "expression" | "technique";
  instrumentId: InstrumentId;
  staffId: StaffId;
  measureId: MeasureId;
  position: Rational;
  provenance: MarkProvenance;
  sourceMarkId?: string;
  sourceRefs: readonly GenerationSourceReference[];
};

export type ProposedSectionModeSpan = {
  readonly mark: "sectionMode";
  localId: GenerationLocalId;
  mode: ProposedSectionDirective["mode"];
  assignmentId: GenerationLocalId;
  instrumentId: InstrumentId;
  start: GlobalRationalPosition;
  end: GlobalRationalPosition;
  laneIds?: readonly string[];
  provenance: MarkProvenance;
  sourceRefs: readonly GenerationSourceReference[];
};

export type ProposedGeneratedMark =
  | ProposedArticulation
  | ProposedDynamic
  | ProposedHairpin
  | ProposedExpressionText
  | ProposedSectionModeSpan;

export type NotationProjectionPlan = {
  notes: readonly ProposedGeneratedNote[];
  marks: readonly ProposedGeneratedMark[];
  diagnostics: readonly GenerationDiagnostic[];
  seed: string;
};

export type ProjectionSourceNote = {
  noteId: NoteId;
  measureId: MeasureId;
  position: Rational;
  duration: Rational;
  pitch: CanonicalPitch;
  articulations?: readonly ArticulationKind[];
  dynamic?: DynamicKind;
  isMelody?: boolean;
};

export type ProjectionVoiceSeed = {
  assignmentId: GenerationLocalId;
  instrumentId: InstrumentId;
  trackId: TrackId;
  /** Primary (or upper) staff. */
  staffId: StaffId;
  voiceId: VoiceId;
  role: OrchestralGenerationRole;
  pitch: CanonicalPitch;
  soundingMidi: number;
  rangeLowMidi: number;
  rangeHighMidi: number;
  /** Source notes this voice projects (order preserved). */
  sourceNoteIds: readonly NoteId[];
  /** Paired-staff lower staff when present. */
  lowerStaffId?: StaffId;
  supportsPizzicato?: boolean;
};

export type ProjectionSourceDynamic = {
  kind: DynamicKind;
  instrumentId: InstrumentId;
  staffId: StaffId;
  measureId: MeasureId;
  position: Rational;
  sourceMarkId?: string;
  sourceRefs?: readonly GenerationSourceReference[];
};

export type ProjectionSourceHairpin = {
  kind: HairpinKind;
  instrumentId: InstrumentId;
  staffId: StaffId;
  start: GlobalRationalPosition;
  end: GlobalRationalPosition;
  sourceMarkId?: string;
  sourceRefs?: readonly GenerationSourceReference[];
};

export type ProjectionDensityCue = {
  position: GlobalRationalPosition;
  fromDensity: number;
  toDensity: number;
};

export type DestinationInventory = {
  measureIds: readonly MeasureId[];
  /** Whole-note measure durations keyed by MeasureId string. */
  measureDurations: Readonly<Record<string, Rational>>;
  trackIds: readonly TrackId[];
  staffIds: readonly StaffId[];
  voiceIds: readonly VoiceId[];
  /**
   * Occupied destination slots: `${track}|${staff}|${voice}|${measure}|${n}/${d}`.
   */
  occupiedSlots?: readonly string[];
};

export type SerializableNotationProjectionInput = {
  seed: string;
  preserveSourceRhythm: boolean;
  allowRhythmAdaptation: boolean;
  allowArcoPizz: boolean;
  styleProfileId?: string;
  sourceNotes: readonly ProjectionSourceNote[];
  voices: readonly ProjectionVoiceSeed[];
  sourceDynamics?: readonly ProjectionSourceDynamic[];
  sourceHairpins?: readonly ProjectionSourceHairpin[];
  densityCues?: readonly ProjectionDensityCue[];
  sectionDirectives?: readonly ProposedSectionDirective[];
  destination: DestinationInventory;
  measureOrder: readonly MeasureId[];
};

export type PlanNotationProjectionResult =
  | { status: "success"; plan: NotationProjectionPlan }
  | { status: "repairRequired"; plan: NotationProjectionPlan }
  | { status: "rejected"; plan: NotationProjectionPlan };
