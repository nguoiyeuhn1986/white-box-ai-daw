import type { NoteId } from "@/types/orchestralScore";
import type {
  GenerationLocalId,
  GenerationPlanId,
  GenerationRequestId,
  GenerationApplyResult,
  GenerationSourceReference,
} from "./types";
import type { NotationProjectionPlan } from "./projectionTypes";

export type GenerationApplyPolicy = "requireEmptyDestination";

/** Narrow optional provenance persisted on applied canonical notes — never full analysis. */
export type AppliedGenerationProvenance = {
  planId: GenerationPlanId;
  requestId: GenerationRequestId;
  sourceFingerprint: string;
  sourceRefs: readonly GenerationSourceReference[];
  generatorVersion: string;
};

/** Stable generator version stamped into AppliedGenerationProvenance. */
export const FULL_SCORE_GENERATION_GENERATOR_VERSION = "5.8.0" as const;

/** Snapshot used to detect source mutation between plan and apply. */
export type GenerationSourceNoteSnapshot = {
  noteId: NoteId;
  /** Deterministic content fingerprint (spelling|measure|pos|dur). */
  contentFingerprint: string;
};

export type ApplyableFullScoreGenerationPlan = {
  planId: GenerationPlanId;
  requestId: GenerationRequestId;
  sourceRevision: number;
  sourceFingerprint: string;
  seed: string;
  /** Must be valid/planned — invalid plans reject apply. */
  status: "planned" | "valid";
  projection: NotationProjectionPlan;
  sourceNoteSnapshots: readonly GenerationSourceNoteSnapshot[];
};

export type ApplyFullScoreGenerationPlanPayloadV1 = {
  plan: ApplyableFullScoreGenerationPlan;
  expectedRevision: number;
  sourceFingerprint: string;
  applyPolicy: GenerationApplyPolicy;
  /**
   * Filled only after successful preflight by the apply runner.
   * Handler must not mint when absent (validate-only / rejected paths).
   */
  canonicalIdMap?: Readonly<Record<string, string>>;
};

export type { GenerationApplyResult, GenerationLocalId };