/**
 * Phase 5.9 — Pure generation workflow session API.
 *
 * Preview / repair selection never mutate canonical score, Zustand, history,
 * or EditRevision. Only `applyApprovedPlan` may call applyFullScoreGenerationPlan.
 */

import {
  applyFullScoreGenerationPlan,
  type ApplyFullScoreGenerationPlanInput,
} from "./applyFullScoreGenerationPlan";
import type { ApplyableFullScoreGenerationPlan } from "./applyTypes";
import type { GenerationApplyResult } from "./types";
import type { FullScoreGenerationRequest } from "./types";
import type { GenerationSourceAnalysis } from "./analysisTypes";
import type { SerializableGenerationContext } from "./types";
import {
  GENERATION_DIAGNOSTIC_CODES,
  generationDiagnostic,
  sortGenerationDiagnostics,
  type GenerationDiagnostic,
} from "./diagnostics";
import { validateFullScoreGenerationPlan } from "./validateFullScoreGenerationPlan";
import { applyGenerationRepairs } from "./applyGenerationRepairs";
import { buildGenerationPreview } from "./buildGenerationPreview";
import type {
  GenerationPlanVersion,
  GenerationPreview,
  GenerationRepairId,
  GenerationValidationReport,
  GenerationWarningApplyPolicy,
  GenerationWorkflowSession,
  SerializableGenerationDocumentSnapshot,
} from "./workflowTypes";

export type CreateGenerationWorkflowSessionInput = {
  sessionId: string;
  plan: ApplyableFullScoreGenerationPlan;
  documentSnapshot: SerializableGenerationDocumentSnapshot;
  context: SerializableGenerationContext;
  request?: FullScoreGenerationRequest | null;
  analysis?: GenerationSourceAnalysis | null;
  warningPolicy?: GenerationWarningApplyPolicy;
  liveRevision?: number;
  liveFingerprint?: string;
};

function freezeSession(
  session: GenerationWorkflowSession
): GenerationWorkflowSession {
  return Object.freeze({
    ...session,
    selectedRepairIds: Object.freeze([...session.selectedRepairIds]),
    rejectedRepairIds: Object.freeze([...session.rejectedRepairIds]),
    repairs: session.repairs,
  });
}

function runValidation(
  session: Pick<
    GenerationWorkflowSession,
    | "plan"
    | "documentSnapshot"
    | "context"
    | "warningPolicy"
  >,
  request?: FullScoreGenerationRequest | null,
  analysis?: GenerationSourceAnalysis | null
): GenerationValidationReport {
  return validateFullScoreGenerationPlan({
    documentSnapshot: session.documentSnapshot,
    request: request ?? null,
    analysis: analysis ?? null,
    plan: session.plan,
    context: session.context,
    warningPolicy: session.warningPolicy,
  });
}

function withPreview(
  session: GenerationWorkflowSession,
  validation: GenerationValidationReport,
  extraDiagnostics?: readonly GenerationDiagnostic[]
): GenerationWorkflowSession {
  const preview = buildGenerationPreview({
    plan: session.plan,
    validation,
    planVersion: session.version.version,
    stale: session.stale,
    extraDiagnostics,
  });
  return freezeSession({
    ...session,
    validation,
    repairs: validation.repairs,
    preview,
    approved: false,
  });
}

export function createGenerationWorkflowSession(
  input: CreateGenerationWorkflowSessionInput
): GenerationWorkflowSession {
  const version: GenerationPlanVersion = Object.freeze({
    planId: input.plan.planId,
    version: 1,
    appliedRepairIds: Object.freeze([]),
  });
  const base: GenerationWorkflowSession = {
    sessionId: input.sessionId,
    originalPlan: input.plan,
    plan: input.plan,
    version,
    validation: null,
    repairs: Object.freeze([]),
    selectedRepairIds: Object.freeze([]),
    rejectedRepairIds: Object.freeze([]),
    preview: null,
    approved: false,
    stale: false,
    warningPolicy: input.warningPolicy ?? "requireClean",
    liveRevision: input.liveRevision ?? input.context.currentRevision,
    liveFingerprint:
      input.liveFingerprint ?? input.plan.sourceFingerprint,
    documentSnapshot: input.documentSnapshot,
    context: input.context,
  };
  const validation = runValidation(base, input.request, input.analysis);
  return withPreview(base, validation);
}

export function inspectDiagnostics(
  session: GenerationWorkflowSession
): readonly GenerationDiagnostic[] {
  return session.validation?.diagnostics ?? Object.freeze([]);
}

export function selectRepair(
  session: GenerationWorkflowSession,
  repairId: GenerationRepairId
): GenerationWorkflowSession {
  if (session.stale) return session;
  const selected = new Set(session.selectedRepairIds.map(String));
  selected.add(String(repairId));
  const rejected = session.rejectedRepairIds.filter(
    (id) => String(id) !== String(repairId)
  );
  return freezeSession({
    ...session,
    selectedRepairIds: Object.freeze(
      [...selected]
        .sort()
        .map((id) => id as GenerationRepairId)
    ),
    rejectedRepairIds: Object.freeze([...rejected]),
    approved: false,
  });
}

export function rejectRepair(
  session: GenerationWorkflowSession,
  repairId: GenerationRepairId
): GenerationWorkflowSession {
  if (session.stale) return session;
  const rejected = new Set(session.rejectedRepairIds.map(String));
  rejected.add(String(repairId));
  const selected = session.selectedRepairIds.filter(
    (id) => String(id) !== String(repairId)
  );
  return freezeSession({
    ...session,
    selectedRepairIds: Object.freeze([...selected]),
    rejectedRepairIds: Object.freeze(
      [...rejected]
        .sort()
        .map((id) => id as GenerationRepairId)
    ),
    approved: false,
  });
}

/**
 * Apply selected repairs → new plan version + revalidated preview.
 * Does not mutate score / history.
 */
export function regenerateRepairedPlan(
  session: GenerationWorkflowSession,
  options?: {
    request?: FullScoreGenerationRequest | null;
    analysis?: GenerationSourceAnalysis | null;
  }
): GenerationWorkflowSession {
  if (session.stale) return session;
  const applied = applyGenerationRepairs({
    plan: session.plan,
    repairs: session.repairs,
    selectedRepairIds: session.selectedRepairIds,
    version: session.version,
  });
  const next: GenerationWorkflowSession = {
    ...session,
    plan: applied.plan,
    version: applied.version,
    selectedRepairIds: Object.freeze([]),
    approved: false,
  };
  const validation = runValidation(
    next,
    options?.request,
    options?.analysis
  );
  return withPreview(next, validation);
}

/**
 * Approve for apply — does not mutate the score.
 * Only succeeds when applyEnabled and not stale.
 */
export function approvePlan(
  session: GenerationWorkflowSession
): GenerationWorkflowSession {
  if (session.stale || !session.preview?.applyEnabled) {
    const diag = generationDiagnostic(
      GENERATION_DIAGNOSTIC_CODES.GENERATION_PREVIEW_APPLY_DISABLED,
      "fatal",
      session.stale
        ? "Stale preview cannot be approved"
        : "Preview apply is disabled",
      []
    );
    const extra = sortGenerationDiagnostics([
      ...(session.preview?.diagnostics ?? []),
      diag,
    ]);
    const preview: GenerationPreview | null = session.preview
      ? Object.freeze({
          ...session.preview,
          applyEnabled: false,
          diagnostics: extra,
        })
      : null;
    return freezeSession({
      ...session,
      approved: false,
      preview,
    });
  }
  return freezeSession({
    ...session,
    approved: true,
  });
}

/** Clears preview additions; preserves plan for inspection. */
export function cancelPreview(
  session: GenerationWorkflowSession
): GenerationWorkflowSession {
  return freezeSession({
    ...session,
    preview: null,
    approved: false,
    selectedRepairIds: Object.freeze([]),
  });
}

/** Mark workflow stale after a canonical edit (revision/fingerprint change). */
export function markWorkflowStale(
  session: GenerationWorkflowSession,
  live: { revision: number; fingerprint: string }
): GenerationWorkflowSession {
  const staleDiag = generationDiagnostic(
    GENERATION_DIAGNOSTIC_CODES.GENERATION_PREVIEW_STALE,
    "fatal",
    "Canonical score changed; generation preview is stale",
    [String(live.revision), live.fingerprint]
  );
  const preview: GenerationPreview | null = session.preview
    ? Object.freeze({
        ...session.preview,
        status: "stale" as const,
        applyEnabled: false,
        diagnostics: sortGenerationDiagnostics([
          ...session.preview.diagnostics,
          staleDiag,
        ]),
      })
    : null;
  return freezeSession({
    ...session,
    stale: true,
    approved: false,
    liveRevision: live.revision,
    liveFingerprint: live.fingerprint,
    preview,
    // Preserve original + current plan for inspection
    originalPlan: session.originalPlan,
    plan: session.plan,
  });
}

export type ApplyApprovedPlanInput = Omit<
  ApplyFullScoreGenerationPlanInput,
  "plan"
> & {
  /** Test seam — defaults to applyFullScoreGenerationPlan. */
  applyFn?: (
    input: ApplyFullScoreGenerationPlanInput
  ) => GenerationApplyResult;
};

/**
 * ONLY place in Phase 5.9 that dispatches apply. Requires approved &&
 * applyEnabled && !stale. Dispatches exactly one apply when valid.
 */
export function applyApprovedPlan(
  session: GenerationWorkflowSession,
  applyInput: ApplyApprovedPlanInput
): {
  session: GenerationWorkflowSession;
  result: GenerationApplyResult;
} {
  if (!session.approved) {
    return {
      session,
      result: {
        status: "rejected",
        diagnostics: sortGenerationDiagnostics([
          generationDiagnostic(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_WORKFLOW_NOT_APPROVED,
            "fatal",
            "Workflow plan is not approved",
            []
          ),
        ]),
      },
    };
  }
  if (session.stale || !session.preview?.applyEnabled) {
    return {
      session,
      result: {
        status: "rejected",
        diagnostics: sortGenerationDiagnostics([
          generationDiagnostic(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_PREVIEW_APPLY_DISABLED,
            "fatal",
            session.stale
              ? "Stale preview disables apply"
              : "Preview apply is disabled",
            []
          ),
        ]),
      },
    };
  }

  const { applyFn, ...rest } = applyInput;
  const fn = applyFn ?? applyFullScoreGenerationPlan;
  const result = fn({
    ...rest,
    plan: session.plan,
  });
  return { session, result };
}
