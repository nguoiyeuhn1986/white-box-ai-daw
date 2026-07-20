/**
 * Phase 5.10 — Compact Full Score generation UI action catalog.
 *
 * Session/workflow actions (plan, validate, repair, preview) are NOT musical
 * mutation allowlist entries. Only `applyApproved` maps to
 * `APPLY_FULL_SCORE_GENERATION_PLAN_V1`.
 */

export type GenerationUiActionId =
  | "generateProposal"
  | "inspectDiagnostics"
  | "acceptRepair"
  | "rejectRepair"
  | "regenerateRepaired"
  | "approvePlan"
  | "cancelPreview"
  | "applyApproved";

export type GenerationUiCommandDescriptor = {
  id: GenerationUiActionId;
  label: string;
  /**
   * Musical mutation command type, or null / SESSION_* for workflow ops.
   * SESSION_* strings are intentionally NOT in FULL_SCORE_SURFACE_MUTATION_ALLOWLIST.
   */
  commandType: string | null;
};

/**
 * Planning / validation / repair / preview are session operations — they must
 * never appear in the Full Score musical mutation allowlist.
 */
export function listFullScoreGenerationUiCommands(): readonly GenerationUiCommandDescriptor[] {
  return Object.freeze([
    {
      id: "generateProposal",
      label: "Generate proposal",
      commandType: "SESSION_GENERATION_GENERATE_PROPOSAL",
    },
    {
      id: "inspectDiagnostics",
      label: "Inspect diagnostics",
      commandType: "SESSION_GENERATION_INSPECT_DIAGNOSTICS",
    },
    {
      id: "acceptRepair",
      label: "Accept repair",
      commandType: "SESSION_GENERATION_ACCEPT_REPAIR",
    },
    {
      id: "rejectRepair",
      label: "Reject repair",
      commandType: "SESSION_GENERATION_REJECT_REPAIR",
    },
    {
      id: "regenerateRepaired",
      label: "Regenerate repaired plan",
      commandType: "SESSION_GENERATION_REGENERATE_REPAIRED",
    },
    {
      id: "approvePlan",
      label: "Approve plan",
      commandType: "SESSION_GENERATION_APPROVE_PLAN",
    },
    {
      id: "cancelPreview",
      label: "Cancel preview",
      commandType: "SESSION_GENERATION_CANCEL_PREVIEW",
    },
    {
      id: "applyApproved",
      label: "Apply approved plan",
      commandType: "APPLY_FULL_SCORE_GENERATION_PLAN_V1",
    },
  ]);
}
