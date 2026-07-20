/**
 * Phase 5.1 — Canonical Full Score generation request / plan / result contracts.
 *
 * Provider-independent and serializable. Plans are non-canonical and immutable.
 * Only the command/transaction layer may mutate the score (apply is typed only).
 * No analysis, note generation, UI, network, or second score document.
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
import type { EditChangeSet } from "@/lib/editing/commandBus";
import type { GenerationDiagnostic } from "./diagnostics";

export type GenerationRequestId = string & {
  readonly __brand: "GenerationRequestId";
};
export type GenerationPlanId = string & {
  readonly __brand: "GenerationPlanId";
};
export type GenerationLocalId = string & {
  readonly __brand: "GenerationLocalId";
};
export type GenerationAnalysisId = string & {
  readonly __brand: "GenerationAnalysisId";
};

/** Concert-domain pitch — written pitch is never stored in generation plans. */
export type CanonicalPitch = {
  domain: "concert";
  step: "C" | "D" | "E" | "F" | "G" | "A" | "B";
  octave: number;
  /** Chromatic alteration from natural (−2…+2). */
  alter: number;
};

/**
 * Planning / proposed-event roles (Phase 5.3).
 * Source analysis may map onto multiple of these; the planner records the chosen role.
 */
export type OrchestralGenerationRole =
  | "primaryMelody"
  | "secondaryMelody"
  | "countermelody"
  | "bass"
  | "harmonicSupport"
  | "sustainedPad"
  | "rhythmicAccompaniment"
  | "ostinato"
  | "punctuation"
  | "percussionPulse"
  | "colorDoubling";

export type GenerationSourceScope =
  | {
      type: "selectedNotes";
      noteIds: readonly NoteId[];
    }
  | {
      type: "measureRange";
      startMeasureId: MeasureId;
      endMeasureId: MeasureId;
      instrumentIds?: readonly InstrumentId[];
    }
  | {
      type: "trackRange";
      trackIds: readonly TrackId[];
      start: GlobalRationalPosition;
      end: GlobalRationalPosition;
    };

export type GenerationDestinationScope = {
  instrumentIds: readonly InstrumentId[];
  start: GlobalRationalPosition;
  end: GlobalRationalPosition;
  /** Phase 5.1 — non-destructive only. */
  existingContentPolicy: "requireEmpty";
};

export type GenerationObjective =
  | "orchestratePianoReduction"
  | "expandExistingTexture"
  | "createSectionAccompaniment"
  | "redistributeExistingMaterial"
  | "completeOrchestralVoicing";

export type GenerationTextureProfile =
  | "transparent"
  | "chamber"
  | "balanced"
  | "symphonic"
  | "tutti";

export type GenerationStrategy = {
  /** Style profile reference only — no style engine in 5.1. */
  styleProfileId?: string;
  textureProfile: GenerationTextureProfile;
  determinism: "strict";
};

export type GenerationRegisterPolicy =
  | "conservative"
  | "idiomatic"
  | "extended";

export type GenerationConstraintSet = {
  allowedInstrumentIds: readonly InstrumentId[];
  forbiddenInstrumentIds?: readonly InstrumentId[];
  requiredInstrumentIds?: readonly InstrumentId[];
  maximumSimultaneousParts?: number;
  preserveSourceRhythm: boolean;
  preserveSourcePitchClasses: boolean;
  preserveSourceMelody: boolean;
  allowOctaveDisplacement: boolean;
  allowDivisi: boolean;
  allowInstrumentChanges: boolean;
  allowUnpitchedPercussion: boolean;
  registerPolicy: GenerationRegisterPolicy;
  playabilityPolicy: "strict";
};

export type GenerationOptions = {
  /** When true, planning may emit repair proposals instead of hard reject. */
  allowRepairProposals: boolean;
  /** Preview-only — never mutates. */
  previewOnly: boolean;
};

export type FullScoreGenerationRequest = {
  id: GenerationRequestId;
  documentId: string;
  expectedRevision: number;
  source: GenerationSourceScope;
  destination: GenerationDestinationScope;
  objective: GenerationObjective;
  constraints: GenerationConstraintSet;
  strategy: GenerationStrategy;
  seed: string;
  options: GenerationOptions;
};

export type GenerationSourceReference = {
  noteId?: NoteId;
  measureId?: MeasureId;
  instrumentId?: InstrumentId;
  trackId?: TrackId;
};

export type ProposedGenerationDestination = {
  instrumentId: InstrumentId;
  trackId: TrackId;
  staffId: StaffId;
  voiceId: VoiceId;
  measureId: MeasureId;
  position: Rational;
};

/**
 * Plan-local proposed note. `localId` is NEVER a canonical NoteId.
 */
export type ProposedGenerationEvent = {
  localId: GenerationLocalId;
  sourceRefs: readonly GenerationSourceReference[];
  destination: ProposedGenerationDestination;
  pitch: CanonicalPitch;
  duration: Rational;
  role: OrchestralGenerationRole;
};

export type ProposedGenerationMark = {
  localId: GenerationLocalId;
  kind: string;
  targetLocalIds: readonly GenerationLocalId[];
  payload: Readonly<Record<string, string | number | boolean>>;
};

export type GenerationPlanSegment = {
  id: string;
  label: string;
  start: GlobalRationalPosition;
  end: GlobalRationalPosition;
  instrumentIds: readonly InstrumentId[];
};

export type GenerationTraceEntry = {
  code: string;
  message: string;
  entityIds: readonly string[];
};

export type FullScoreGenerationPlan = {
  id: GenerationPlanId;
  requestId: GenerationRequestId;
  sourceRevision: number;
  sourceFingerprint: string;
  seed: string;
  analysisRef?: GenerationAnalysisId;
  segments: readonly GenerationPlanSegment[];
  proposedEvents: readonly ProposedGenerationEvent[];
  proposedMarks: readonly ProposedGenerationMark[];
  trace: readonly GenerationTraceEntry[];
  diagnostics: readonly GenerationDiagnostic[];
  status: "planned" | "invalid" | "repairRequired";
};

/** Phase 5.9 rich repair union — re-exported from workflowTypes. */
export type { GenerationRepairProposal } from "./workflowTypes";
import type { GenerationRepairProposal as GenerationRepairProposalImport } from "./workflowTypes";

export type GenerationPlanningResult =
  | {
      status: "success";
      plan: FullScoreGenerationPlan;
    }
  | {
      status: "rejected";
      diagnostics: readonly GenerationDiagnostic[];
    };

export type GenerationValidationResult =
  | {
      status: "valid";
      plan: FullScoreGenerationPlan;
    }
  | {
      status: "repairRequired";
      plan: FullScoreGenerationPlan;
      repairs: readonly GenerationRepairProposalImport[];
    }
  | {
      status: "rejected";
      diagnostics: readonly GenerationDiagnostic[];
    };

/**
 * Apply result — Phase 5.8 implements apply via APPLY_FULL_SCORE_GENERATION_PLAN_V1.
 * Canonical IDs are minted exclusively by EditingIdFactory at apply time.
 */
export type GenerationApplyResult =
  | {
      status: "applied";
      planId: GenerationPlanId;
      canonicalIdMap: Readonly<Record<GenerationLocalId, string>>;
      changeSet: EditChangeSet;
      revision: number;
      historyEntryCreated: true;
      revisionIncremented: true;
      /** Post-apply command-bus state (for callers / undo tests). */
      state: import("@/lib/editing/commandBus").CommandBusHistoryState;
    }
  | {
      status: "rejected";
      diagnostics: readonly GenerationDiagnostic[];
    };

/**
 * Minimal serializable validation context.
 * Never includes Zustand store, DOM, VexFlow, or full mutable documents.
 */
export type SerializableGenerationContext = {
  documentId: string;
  currentRevision: number;
  noteIds: readonly NoteId[];
  instrumentIds: readonly InstrumentId[];
  measureIds: readonly MeasureId[];
  trackIds: readonly TrackId[];
  /**
   * Occupied musical slots used for requireEmpty destination checks.
   * Position is Rational offset within the measure.
   */
  occupiedSlots: readonly {
    instrumentId: InstrumentId;
    measureId: MeasureId;
    position: Rational;
  }[];
};

/**
 * Untrusted provider proposal — must be normalized and validated before use.
 * Must not embed tracks, documents, or canonical note arrays.
 */
export type GenerationProviderProposal = {
  seed: string;
  segments?: readonly GenerationPlanSegment[];
  proposedEvents: readonly ProposedGenerationEvent[];
  proposedMarks?: readonly ProposedGenerationMark[];
  trace?: readonly GenerationTraceEntry[];
};

export type NormalizeRequestResult = {
  ok: boolean;
  request: FullScoreGenerationRequest | null;
  diagnostics: readonly GenerationDiagnostic[];
};

export type ValidateRequestResult = {
  ok: boolean;
  diagnostics: readonly GenerationDiagnostic[];
};

export type NormalizeConstraintsResult = {
  ok: boolean;
  constraints: GenerationConstraintSet | null;
  diagnostics: readonly GenerationDiagnostic[];
};

export type NormalizePlanResult = {
  ok: boolean;
  plan: FullScoreGenerationPlan | null;
  diagnostics: readonly GenerationDiagnostic[];
};

export type ValidatePlanResult = {
  ok: boolean;
  diagnostics: readonly GenerationDiagnostic[];
};
