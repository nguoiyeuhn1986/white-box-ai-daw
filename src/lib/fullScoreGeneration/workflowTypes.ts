/**
 * Phase 5.9 — Validation, explicit repair, and preview workflow contracts.
 *
 * Session/workflow state only — never score history / EditRevision.
 * Plan-local IDs only; canonical NoteIds are never minted here.
 */

import type {
  InstrumentId,
  MeasureId,
  StaffId,
  TrackId,
  VoiceId,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import type { ApplyableFullScoreGenerationPlan } from "./applyTypes";
import type {
  GenerationDiagnostic,
  GenerationDiagnosticCode,
} from "./diagnostics";
import type {
  CanonicalPitch,
  GenerationLocalId,
  GenerationPlanId,
  OrchestralGenerationRole,
  ProposedGenerationMark,
  SerializableGenerationContext,
} from "./types";

export type GenerationRepairId = string & {
  readonly __brand: "GenerationRepairId";
};

export function asGenerationRepairId(id: string): GenerationRepairId {
  return id as GenerationRepairId;
}

type RepairCommon = {
  id: GenerationRepairId;
  affectedLocalIds: readonly GenerationLocalId[];
  rationale: string;
  diagnosticsResolved: readonly GenerationDiagnosticCode[];
  diagnosticsIntroduced: readonly GenerationDiagnosticCode[];
  /** Explicit user approval is always required for Phase 5.9 repairs. */
  requiresUserApproval: true;
};

export type RegisterShiftRepair = RepairCommon & {
  kind: "RegisterShiftRepair";
  before: {
    pitches: Readonly<Record<string, CanonicalPitch>>;
  };
  after: {
    /** ±1 octave toward mid-range for affected localIds. */
    octaveDelta: number;
  };
};

export type OctaveDisplacementRepair = RepairCommon & {
  kind: "OctaveDisplacementRepair";
  before: {
    pitches: Readonly<Record<string, CanonicalPitch>>;
  };
  after: {
    /** localId → target concert octave. */
    targetOctaves: Readonly<Record<string, number>>;
  };
};

export type RemoveOptionalDoublingRepair = RepairCommon & {
  kind: "RemoveOptionalDoublingRepair";
  before: {
    localIds: readonly GenerationLocalId[];
  };
  after: {
    removeLocalIds: readonly GenerationLocalId[];
  };
};

export type ReassignInstrumentRepair = RepairCommon & {
  kind: "ReassignInstrumentRepair";
  before: {
    assignments: Readonly<
      Record<
        string,
        {
          instrumentId: InstrumentId;
          trackId: TrackId;
          staffId: StaffId;
          voiceId: VoiceId;
        }
      >
    >;
  };
  after: {
    assignments: Readonly<
      Record<
        string,
        {
          instrumentId: InstrumentId;
          trackId: TrackId;
          staffId: StaffId;
          voiceId: VoiceId;
        }
      >
    >;
  };
};

export type ReduceDensityRepair = RepairCommon & {
  kind: "ReduceDensityRepair";
  before: {
    localIds: readonly GenerationLocalId[];
  };
  after: {
    removeLocalIds: readonly GenerationLocalId[];
  };
};

export type RevoiceChordRepair = RepairCommon & {
  kind: "RevoiceChordRepair";
  before: {
    pitches: Readonly<Record<string, CanonicalPitch>>;
  };
  after: {
    pitches: Readonly<Record<string, CanonicalPitch>>;
  };
};

export type ShortenUnsupportedSpanRepair = RepairCommon & {
  kind: "ShortenUnsupportedSpanRepair";
  before: {
    durations: Readonly<Record<string, Rational>>;
  };
  after: {
    durations: Readonly<Record<string, Rational>>;
  };
};

export type RemoveUnsupportedOptionalMarkRepair = RepairCommon & {
  kind: "RemoveUnsupportedOptionalMarkRepair";
  before: {
    markLocalIds: readonly GenerationLocalId[];
  };
  after: {
    removeMarkLocalIds: readonly GenerationLocalId[];
  };
};

/**
 * Explicit repair proposals. Never propose source deletion or destination
 * overwrite — those yield fatal diagnostics instead.
 */
export type GenerationRepairProposal =
  | RegisterShiftRepair
  | OctaveDisplacementRepair
  | RemoveOptionalDoublingRepair
  | ReassignInstrumentRepair
  | ReduceDensityRepair
  | RevoiceChordRepair
  | ShortenUnsupportedSpanRepair
  | RemoveUnsupportedOptionalMarkRepair;

export type GenerationPlanVersion = {
  planId: GenerationPlanId;
  version: number;
  parentVersion?: number;
  appliedRepairIds: readonly GenerationRepairId[];
};

/** Plan-local preview addition — no canonical NoteId, DOM, SVG, or xy. */
export type GenerationPreviewAddition = {
  localId: GenerationLocalId;
  instrumentId: InstrumentId;
  staffId: StaffId;
  measureId: MeasureId;
  position: Rational;
  duration: Rational;
  pitch: CanonicalPitch;
  role: OrchestralGenerationRole;
  mark?: ProposedGenerationMark;
};

export type GenerationPreview = {
  planId: GenerationPlanId;
  planVersion: number;
  sourceRevision: number;
  status: "valid" | "repairRequired" | "stale";
  additions: readonly GenerationPreviewAddition[];
  affectedMeasures: readonly MeasureId[];
  affectedInstruments: readonly InstrumentId[];
  diagnostics: readonly GenerationDiagnostic[];
  applyEnabled: boolean;
};

export type GenerationWarningApplyPolicy =
  | "allowWarnings"
  | "requireClean";

/**
 * Serializable document slice for validation — not a live store document.
 */
export type SerializableGenerationDocumentSnapshot = {
  instruments: readonly {
    id: string;
    templateKey?: string;
    legacyTrackId?: string;
  }[];
  staves: readonly { id: string; instrumentId: string }[];
  measures: readonly { id: string; order: number }[];
  occupiedSlots?: SerializableGenerationContext["occupiedSlots"];
  currentRevision: number;
  voiceIds?: readonly string[];
  trackIds?: readonly string[];
};

export type GenerationValidationReport = {
  status: "valid" | "repairRequired" | "rejected";
  /** Same reference / frozen — never mutated by validation. */
  plan: ApplyableFullScoreGenerationPlan;
  diagnostics: readonly GenerationDiagnostic[];
  repairs: readonly GenerationRepairProposal[];
  /**
   * False if any fatal/error, any repairRequired, or warnings under
   * `requireClean` warning policy.
   */
  applyEnabled: boolean;
};

/**
 * Session/workflow state only — not musical history / EditRevision.
 */
export type GenerationWorkflowSession = {
  sessionId: string;
  /** Original plan preserved for inspection (including when stale). */
  originalPlan: ApplyableFullScoreGenerationPlan;
  plan: ApplyableFullScoreGenerationPlan;
  version: GenerationPlanVersion;
  validation: GenerationValidationReport | null;
  repairs: readonly GenerationRepairProposal[];
  selectedRepairIds: readonly GenerationRepairId[];
  rejectedRepairIds: readonly GenerationRepairId[];
  preview: GenerationPreview | null;
  approved: boolean;
  stale: boolean;
  warningPolicy: GenerationWarningApplyPolicy;
  liveRevision: number;
  liveFingerprint: string;
  documentSnapshot: SerializableGenerationDocumentSnapshot;
  context: SerializableGenerationContext;
};
