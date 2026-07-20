/**
 * Phase 5.6 — Texture, density, and section orchestration planning contracts.
 *
 * Pure planning only. No articulation/dynamics projection, note creation, or
 * score mutation. Canonical section directives are created only during apply.
 */

import type { InstrumentId, MeasureId } from "@/types/orchestralScore";
import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import type { GenerationDiagnostic } from "./diagnostics";
import type {
  GenerationLocalId,
  GenerationSourceReference,
  GenerationTextureProfile,
  OrchestralGenerationRole,
} from "./types";
import type { InstrumentRoleAssignment } from "./assignmentTypes";
import type { DestinationInstrumentProjection } from "./assignmentTypes";
import type { SourceTextureAnalysis } from "./analysisTypes";

export type OrchestrationTextureType =
  | "monody"
  | "melodyAccompaniment"
  | "homophonic"
  | "polyphonic"
  | "ostinato"
  | "sustained"
  | "antiphonal"
  | "tutti";

/** Preferred independent-line share per family (0–1). Sum may be ≤ 1. */
export type FamilyBalanceTarget = {
  woodwinds: number;
  brass: number;
  percussion: number;
  keyboards: number;
  harp: number;
  strings: number;
  choir: number;
};

export type TextureBoundaryKind =
  | "phrase"
  | "rest"
  | "meterChange"
  | "tempoChange"
  | "harmonicRhythm"
  | "densityChange"
  | "userRange";

export type TextureBoundaryHint = {
  position: GlobalRationalPosition;
  kind: TextureBoundaryKind;
  sourceRefs?: readonly GenerationSourceReference[];
};

export type TextureTransitionKind =
  | "immediate"
  | "gradual"
  | "antiphonalExchange"
  | "tuttiArrival"
  | "release"
  | "reinforcement";

export type TextureTransitionPlan = {
  id: GenerationLocalId;
  fromBlockId: GenerationLocalId;
  toBlockId: GenerationLocalId;
  kind: TextureTransitionKind;
  enteringAssignmentIds: readonly GenerationLocalId[];
  releasingAssignmentIds: readonly GenerationLocalId[];
  sourceRefs: readonly GenerationSourceReference[];
};

/** Proposed Phase 4 section semantics — not applied to the score here. */
export type ProposedSectionDirective = {
  id: GenerationLocalId;
  mode: "divisi" | "a2" | "solo" | "tutti" | "unison";
  assignmentId: GenerationLocalId;
  instrumentId: InstrumentId;
  start: GlobalRationalPosition;
  end: GlobalRationalPosition;
  /** Explicit lanes only — never inferred pitch redistribution. */
  laneIds?: readonly string[];
  sourceRefs: readonly GenerationSourceReference[];
};

export type OrchestrationTextureBlock = {
  id: GenerationLocalId;
  start: GlobalRationalPosition;
  end: GlobalRationalPosition;
  textureType: OrchestrationTextureType;
  activeAssignments: readonly GenerationLocalId[];
  densityTarget: number;
  familyBalance: FamilyBalanceTarget;
  sourceRefs: readonly GenerationSourceReference[];
};

export type OrchestrationTexturePlan = {
  blocks: readonly OrchestrationTextureBlock[];
  transitions: readonly TextureTransitionPlan[];
  proposedSectionDirectives: readonly ProposedSectionDirective[];
  diagnostics: readonly GenerationDiagnostic[];
  textureProfile: GenerationTextureProfile;
};

export type TextureAssignmentSeed = {
  assignment: InstrumentRoleAssignment;
  instrument: DestinationInstrumentProjection;
  /** Required roles (melody/bass) must remain active when present. */
  required: boolean;
  role: OrchestralGenerationRole;
};

export type SerializableTexturePlannerInput = {
  seed: string;
  textureProfile: GenerationTextureProfile;
  allowDivisi: boolean;
  maximumSimultaneousParts?: number;
  /** Max assignment enter+leave per adjacent-block transition. */
  maxInstrumentChurnPerTransition?: number;
  rangeStart: GlobalRationalPosition;
  rangeEnd: GlobalRationalPosition;
  /** Deterministic measure order for Rational timeline comparisons. */
  measureOrder: readonly MeasureId[];
  boundaries: readonly TextureBoundaryHint[];
  assignments: readonly TextureAssignmentSeed[];
  sourceTextureKind?: SourceTextureAnalysis["kind"];
  /** Source independent-line peak (not raw note count). */
  sourcePeakLines?: number;
  /**
   * Optional per-block density overrides (after boundary merge).
   * Length may be shorter than block count; remainder uses profile default.
   */
  densityRamp?: readonly number[];
  /** Prefer alternating woodwind/string antiphonal blocks when true. */
  preferAntiphonal?: boolean;
  /** Registry explicitly supports choir family. */
  choirSupported?: boolean;
  /** Emit proposed section directives when policy allows. */
  proposeSectionDirectives?: boolean;
  /** Prefer brass enter on tutti / reinforcement blocks. */
  preferBrassReinforcement?: boolean;
  /** Prefer percussion only as punctuation (sparse blocks). */
  preferPercussionPunctuation?: boolean;
};

export type PlanOrchestrationTextureResult =
  | {
      status: "success";
      plan: OrchestrationTexturePlan;
    }
  | {
      status: "repairRequired";
      plan: OrchestrationTexturePlan;
    }
  | {
      status: "rejected";
      plan: OrchestrationTexturePlan;
    };
