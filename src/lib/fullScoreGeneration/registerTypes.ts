/**
 * Phase 5.4 — Register, range, and playability planning contracts.
 *
 * Pure planning only. No voice-leading, note creation, or score mutation.
 * Canonical pitches remain concert/sounding; written is derived.
 */

import type {
  InstrumentId,
  NoteId,
  StaffId,
  VoiceId,
  Transposition,
} from "@/types/orchestralScore";
import type { GenerationDiagnostic } from "./diagnostics";
import type {
  CanonicalPitch,
  GenerationLocalId,
  GenerationRegisterPolicy,
  GenerationSourceReference,
} from "./types";
import type { InstrumentRoleAssignment } from "./assignmentTypes";
import type { DestinationInstrumentProjection } from "./assignmentTypes";

export type PitchRange = {
  lowMidi: number;
  highMidi: number;
};

export type ProposedPitchMapping = {
  sourceNoteId: NoteId;
  /** Unchanged source concert pitch. */
  sourcePitch: CanonicalPitch;
  sourceMidi: number;
  /** Proposed sounding (concert) pitch — may include explicit octave displacement. */
  soundingPitch: CanonicalPitch;
  soundingMidi: number;
  /** Derived written pitch via Phase 4 transposition. */
  writtenPitch: CanonicalPitch;
  writtenMidi: number;
  octaveDisplacement: number;
};

export type PlayabilityBlocker = {
  code: GenerationDiagnostic["code"];
  message: string;
  entityIds: readonly string[];
};

export type RegisterCandidateScore = {
  preferredRangeFit: number;
  contourPreservation: number;
  octaveDisplacementPenalty: number;
  registerAffinity: number;
  voiceSeparation: number;
  roleAffinity: number;
  collisionAvoidance: number;
  total: number;
};

export type RegisterCandidate = {
  id: GenerationLocalId;
  pitchMapping: readonly ProposedPitchMapping[];
  score: RegisterCandidateScore;
  playable: boolean;
  blockers: readonly PlayabilityBlocker[];
  candidateStaffId?: StaffId;
  candidateVoiceId?: VoiceId;
  rationale: readonly string[];
};

export type RegisterRepairProposal = {
  kind: "octaveDisplacement";
  octaveDisplacement: number;
  message: string;
  entityIds: readonly string[];
};

export type RegisterPlacementPlan = {
  assignmentId: GenerationLocalId;
  instrumentId: InstrumentId;
  sourceRefs: readonly GenerationSourceReference[];
  soundingRange: PitchRange;
  writtenRange: PitchRange;
  preferredRegister: PitchRange;
  octaveDisplacement: number;
  candidatePlacements: readonly RegisterCandidate[];
  selectedCandidateId?: GenerationLocalId;
  repairs: readonly RegisterRepairProposal[];
  diagnostics: readonly GenerationDiagnostic[];
};

export type InstrumentRangeCapabilities = {
  absoluteRange: PitchRange;
  preferredRange: PitchRange;
  extendedRange: PitchRange;
  transposition: Transposition;
  /** Undefined = unknown → treat as monophonic unless keyboard/harp/piano. */
  maxSimultaneousNotes?: number;
  supportsDoubleStops?: boolean;
  maxMelodicLeapSemitones?: number;
  maxChordSpanSemitones?: number;
  /** Minimum recovery/breath interval in whole-note Rational numerator/denominator. */
  minRecoveryWholeNotes?: { numerator: number; denominator: number };
};

export type RegisterSourceNote = {
  noteId: NoteId;
  pitch: CanonicalPitch;
  spelling: string;
  registerMidi: number;
};

export type OccupiedRegisterSlot = {
  instrumentId: InstrumentId;
  soundingMidi: number;
};

export type SerializableRegisterPlannerInput = {
  seed: string;
  registerPolicy: GenerationRegisterPolicy;
  preserveSourcePitchClasses: boolean;
  preserveSourceMelody: boolean;
  allowOctaveDisplacement: boolean;
  /**
   * Melodic = sequential line (polyphony not applied across the set).
   * Chordal = simultaneous sounding (polyphony / span apply).
   */
  realization?: "melodic" | "chordal";
  assignment: InstrumentRoleAssignment;
  instrument: DestinationInstrumentProjection;
  ranges: InstrumentRangeCapabilities;
  sourceNotes: readonly RegisterSourceNote[];
  occupiedRegisters?: readonly OccupiedRegisterSlot[];
  /** Required when unpitched/pitched percussion placement is attempted. */
  percussionSoundId?: string;
};

export type PlanRegisterPlacementResult =
  | {
      status: "success";
      plan: RegisterPlacementPlan;
    }
  | {
      status: "repairRequired";
      plan: RegisterPlacementPlan;
    }
  | {
      status: "rejected";
      plan: RegisterPlacementPlan;
    };
