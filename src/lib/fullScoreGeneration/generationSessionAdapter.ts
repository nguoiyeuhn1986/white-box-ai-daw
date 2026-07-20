/**
 * Phase 5.10 — Ephemeral in-memory generation workflow session holder.
 *
 * Module-level only — NOT Zustand score store. Planning / validation / repair /
 * preview never call useMusicStore.setState or pushHistory.
 */

import type { GenerationApplyResult } from "./types";
import type { GenerationRepairId } from "./workflowTypes";
import type { GenerationWorkflowSession } from "./workflowTypes";
import {
  applyApprovedPlan,
  approvePlan,
  cancelPreview,
  createGenerationWorkflowSession,
  inspectDiagnostics,
  markWorkflowStale,
  regenerateRepairedPlan,
  rejectRepair,
  selectRepair,
  type ApplyApprovedPlanInput,
  type CreateGenerationWorkflowSessionInput,
} from "./generationWorkflow";

let activeSession: GenerationWorkflowSession | null = null;
/** Test seam — counts musical history mutations initiated by this adapter. */
let historyPushCount = 0;

export function resetGenerationSessionForTests(): void {
  activeSession = null;
  historyPushCount = 0;
}

export function getGenerationHistoryPushCountForTests(): number {
  return historyPushCount;
}

export function getActiveGenerationSession(): GenerationWorkflowSession | null {
  return activeSession;
}

export function startGenerationWorkflowSession(
  input: CreateGenerationWorkflowSessionInput
): GenerationWorkflowSession {
  // Session create is ephemeral — never pushes musical history.
  activeSession = createGenerationWorkflowSession(input);
  return activeSession;
}

export function inspectActiveGenerationDiagnostics() {
  if (!activeSession) return Object.freeze([]);
  return inspectDiagnostics(activeSession);
}

export function selectActiveGenerationRepair(
  repairId: GenerationRepairId
): GenerationWorkflowSession | null {
  if (!activeSession) return null;
  activeSession = selectRepair(activeSession, repairId);
  return activeSession;
}

export function rejectActiveGenerationRepair(
  repairId: GenerationRepairId
): GenerationWorkflowSession | null {
  if (!activeSession) return null;
  activeSession = rejectRepair(activeSession, repairId);
  return activeSession;
}

export function regenerateActiveRepairedPlan(
  options?: Parameters<typeof regenerateRepairedPlan>[1]
): GenerationWorkflowSession | null {
  if (!activeSession) return null;
  activeSession = regenerateRepairedPlan(activeSession, options);
  return activeSession;
}

export function approveActiveGenerationPlan(): GenerationWorkflowSession | null {
  if (!activeSession) return null;
  activeSession = approvePlan(activeSession);
  return activeSession;
}

export function cancelActiveGenerationPreview(): GenerationWorkflowSession | null {
  if (!activeSession) return null;
  activeSession = cancelPreview(activeSession);
  return activeSession;
}

export function markActiveGenerationWorkflowStale(live: {
  revision: number;
  fingerprint: string;
}): GenerationWorkflowSession | null {
  if (!activeSession) return null;
  activeSession = markWorkflowStale(activeSession, live);
  return activeSession;
}

/**
 * Dispatches apply through the workflow. History/revision are owned by the
 * apply path (command bus) — this adapter does not call pushHistory itself.
 */
export function applyActiveApprovedPlan(
  applyInput: ApplyApprovedPlanInput
): {
  session: GenerationWorkflowSession | null;
  result: GenerationApplyResult;
} {
  if (!activeSession) {
    return {
      session: null,
      result: {
        status: "rejected",
        diagnostics: Object.freeze([]),
      },
    };
  }
  const out = applyApprovedPlan(activeSession, applyInput);
  activeSession = out.session;
  if (out.result.status === "applied") {
    // Apply path owns the single history entry; adapter only tracks for tests.
    historyPushCount += 1;
  }
  return out;
}
