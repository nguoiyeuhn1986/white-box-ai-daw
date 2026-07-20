/**
 * Phase 5.5 — Voice-leading and doubling planning contracts.
 *
 * Pure planning only. No texture scheduling, note creation, or score mutation.
 */

import type { InstrumentId, MeasureId, NoteId } from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import type { GenerationDiagnostic } from "./diagnostics";
import type {
  CanonicalPitch,
  GenerationLocalId,
  GenerationSourceReference,
  GenerationTextureProfile,
  OrchestralGenerationRole,
} from "./types";
import type { InstrumentRoleAssignment } from "./assignmentTypes";
import type {
  InstrumentRangeCapabilities,
  PitchRange,
  RegisterPlacementPlan,
} from "./registerTypes";
import type { DestinationInstrumentProjection } from "./assignmentTypes";

export type VoiceLeadingRuleProfile =
  | "classicalConservative"
  | "cinematicBalanced"
  | "openOrchestral";

export type GeneratedChordFunction =
  | "root"
  | "third"
  | "fifth"
  | "seventh"
  | "ninth"
  | "other";

export type GeneratedDoublingType =
  | "unison"
  | "octave"
  | "harmonic"
  | "color"
  | "sectionReinforcement";

export type ProposedVoicePitch = {
  localId: GenerationLocalId;
  assignmentId: GenerationLocalId;
  instrumentId: InstrumentId;
  role: OrchestralGenerationRole;
  pitch: CanonicalPitch;
  soundingMidi: number;
  octaveDisplacement: number;
  chordFunction?: GeneratedChordFunction;
  doublingType?: GeneratedDoublingType;
  sourceRefs: readonly GenerationSourceReference[];
};

export type VoicingSlicePlan = {
  id: string;
  position: GlobalRationalPosition;
  duration: Rational;
  sourceRefs: readonly GenerationSourceReference[];
  voices: readonly ProposedVoicePitch[];
  score: VoicingCandidateScore;
};

export type GeneratedLinePlan = {
  id: string;
  assignmentId: GenerationLocalId;
  instrumentId: InstrumentId;
  role: OrchestralGenerationRole;
  pitches: readonly ProposedVoicePitch[];
  sourceRefs: readonly GenerationSourceReference[];
};

export type VoicingCandidateScore = {
  commonToneRetention: number;
  minimumMotion: number;
  spacingQuality: number;
  crossingPenalty: number;
  doublingSafety: number;
  completeness: number;
  parallelPenalty: number;
  leadingTonePenalty: number;
  total: number;
};

export type VoicingPlan = {
  slices: readonly VoicingSlicePlan[];
  lines: readonly GeneratedLinePlan[];
  diagnostics: readonly GenerationDiagnostic[];
  ruleProfile: VoiceLeadingRuleProfile;
  searchBudget: number;
  candidatesEvaluated: number;
};

export type VoiceLeadingRuleConfig = {
  profile: VoiceLeadingRuleProfile;
  forbidParallelPerfectOctaves: boolean;
  forbidParallelPerfectFifths: boolean;
  forbidLeadingToneDoubling: boolean;
  maxAdjacentSpacingSemitones: number;
  preferOpenSpacing: boolean;
  allowUnisonDoubling: boolean;
  allowOctaveDoubling: boolean;
  allowColorDoubling: boolean;
};

export type VoicingSliceInput = {
  id: string;
  position: GlobalRationalPosition;
  duration: Rational;
  /** Authorized pitch classes for harmonic fill (0–11). */
  pitchClasses: readonly number[];
  /** Optional tonic pitch class for leading-tone detection. */
  tonicPitchClass?: number;
  sourceRefs: readonly GenerationSourceReference[];
  /** Source melody midi when preserveSourceMelody (ordered). */
  melodyMidis?: readonly number[];
  /** Source bass midi when preserveSourceBass. */
  bassMidi?: number;
};

export type VoicingVoiceSeed = {
  assignment: InstrumentRoleAssignment;
  instrument: DestinationInstrumentProjection;
  ranges: InstrumentRangeCapabilities;
  registerPlan?: RegisterPlacementPlan;
  /** Preferred sounding midi from register placement (octave 0 mapping). */
  preferredSoundingMidi: number;
  preferredPitch: CanonicalPitch;
  allowedOctaveDisplacements: readonly number[];
  isMelody: boolean;
  isBass: boolean;
  monophonic: boolean;
  maxSimultaneousNotes: number;
};

export type SerializableVoicingPlannerInput = {
  seed: string;
  ruleProfile: VoiceLeadingRuleProfile;
  textureProfile: GenerationTextureProfile;
  preserveSourceMelody: boolean;
  preserveSourceRhythm: boolean;
  preserveSourcePitchClasses: boolean;
  allowOctaveDisplacement: boolean;
  allowDivisi: boolean;
  maximumSimultaneousParts?: number;
  /** Hard cap on candidate voicings evaluated (deterministic, timeout-independent). */
  maxCandidates: number;
  scoreKey?: string;
  slices: readonly VoicingSliceInput[];
  voices: readonly VoicingVoiceSeed[];
};

export type PlanOrchestralVoicingResult =
  | {
      status: "success";
      plan: VoicingPlan;
    }
  | {
      status: "repairRequired";
      plan: VoicingPlan;
    }
  | {
      status: "rejected";
      plan: VoicingPlan;
    };

export type { PitchRange, NoteId, MeasureId };
