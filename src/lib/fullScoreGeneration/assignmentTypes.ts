/**
 * Phase 5.3 — Orchestral role → instrument assignment contracts.
 *
 * Pure planning only. No pitch/register finalization, note creation, or mutation.
 */

import type {
  InstrumentFamily,
  InstrumentId,
  StaffId,
  TrackId,
  VoiceId,
} from "@/types/orchestralScore";
import type { InstrumentCapabilities } from "@/lib/orchestralSemantics/types";
import type { AnalysisConfidence, NormalizedGenerationConstraintSet } from "./analysisTypes";
import type { GenerationDiagnostic } from "./diagnostics";
import type {
  GenerationLocalId,
  GenerationSourceReference,
  GenerationTextureProfile,
  OrchestralGenerationRole,
} from "./types";

/** Re-export for assignment module consumers. */
export type { OrchestralGenerationRole };

export type GenerationRationaleCode =
  | "REQUIRED_INSTRUMENT"
  | "STRATEGY_PREFERRED"
  | "ROLE_COMPATIBLE"
  | "CAPABILITY_COMPATIBLE"
  | "FAMILY_BALANCE"
  | "REGISTER_AFFINITY"
  | "DESTINATION_AVAILABLE"
  | "CANONICAL_ORDER"
  | "INSTRUMENT_ID_TIEBREAK"
  | "TEXTURE_LIMIT"
  | "DOUBLING_ALLOWED"
  | "OPTIONAL_COLOR";

export type InstrumentRoleAssignment = {
  id: GenerationLocalId;
  segmentId: GenerationLocalId;
  role: OrchestralGenerationRole;
  sourceRefs: readonly GenerationSourceReference[];
  instrumentId: InstrumentId;
  trackId: TrackId;
  candidateStaffIds: readonly StaffId[];
  candidateVoiceIds: readonly VoiceId[];
  doublingGroupId?: GenerationLocalId;
  confidence: AnalysisConfidence;
  rationale: readonly GenerationRationaleCode[];
};

export type UnassignedRoleDiagnostic = {
  role: OrchestralGenerationRole;
  segmentId: GenerationLocalId;
  required: boolean;
  blocker: string;
  sourceRefs: readonly GenerationSourceReference[];
  diagnosticCode: GenerationDiagnostic["code"];
};

export type InstrumentAssignmentPlan = {
  assignments: readonly InstrumentRoleAssignment[];
  unassignedRoles: readonly UnassignedRoleDiagnostic[];
  diagnostics: readonly GenerationDiagnostic[];
};

export type RoleAssignmentRequest = {
  role: OrchestralGenerationRole;
  segmentId: GenerationLocalId;
  sourceRefs: readonly GenerationSourceReference[];
  /** Mean / representative MIDI of source material for register affinity. */
  sourceRegisterMidi?: number;
  confidence: AnalysisConfidence;
  required: boolean;
};

/**
 * Serializable destination instrument projection (Phase 4 semantics subset).
 * Never matched by display name.
 */
export type DestinationInstrumentProjection = {
  instrumentId: InstrumentId;
  trackId: TrackId;
  registryInstrumentId: string;
  family: InstrumentFamily;
  /** Canonical score order for deterministic tie-break. */
  scoreOrder: number;
  capabilities: InstrumentCapabilities;
  staffIds: readonly StaffId[];
  voiceIds: readonly VoiceId[];
  range?: { lowMidi?: number; highMidi?: number };
  /** Player identity — aliases project instrument when one player = one instrument. */
  playerId: InstrumentId;
  hasActiveInstrumentChange?: boolean;
  percussionMapId?: string;
};

export type SerializableAssignmentPlannerInput = {
  seed: string;
  textureProfile: GenerationTextureProfile;
  constraints: NormalizedGenerationConstraintSet;
  /** Destination instruments in scope (already filtered by destination.instrumentIds). */
  destinations: readonly DestinationInstrumentProjection[];
  roleRequests: readonly RoleAssignmentRequest[];
  /** Optional strategy preference order (InstrumentId strings). */
  preferredInstrumentIds?: readonly InstrumentId[];
  /**
   * Instruments already used by a shared player elsewhere in the plan.
   * Used to detect player conflicts.
   */
  occupiedPlayerIds?: readonly InstrumentId[];
};

export type PlanInstrumentAssignmentsResult =
  | {
      status: "success";
      plan: InstrumentAssignmentPlan;
    }
  | {
      status: "repairRequired";
      plan: InstrumentAssignmentPlan;
    }
  | {
      status: "rejected";
      plan: InstrumentAssignmentPlan;
    };
