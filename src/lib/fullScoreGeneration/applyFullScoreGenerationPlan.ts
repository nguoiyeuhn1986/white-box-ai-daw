/**
 * Phase 5.8 — Public apply runner for Full Score generation plans.
 *
 * Produces: 1 generation command, 1 EditTransaction, 1 history entry,
 * 1 EditRevision increment, 1 merged ChangeSet, 1 canonical ID map.
 */

import {
  asEditCommandId,
  asEditRevision,
  asEditTransactionId,
  createEditCommandEnvelope,
  createEditTransaction,
  executeEditTransactionWithHistory,
  type CommandBusHistoryState,
  type EditCommandContext,
  type EditHistoryAdapter,
  type EditCommandRegistry,
} from "@/lib/editing/commandBus";
import { asGenerationLocalId } from "./identity";
import type {
  ApplyableFullScoreGenerationPlan,
  GenerationApplyPolicy,
  GenerationApplyResult,
} from "./applyTypes";
import {
  APPLY_FULL_SCORE_GENERATION_PLAN_V1,
  FULL_SCORE_GENERATION_APPLY_COMMAND_VERSION,
} from "./applyFullScoreGenerationPlanCommand";
import {
  GENERATION_DIAGNOSTIC_CODES,
  generationDiagnostic,
  sortGenerationDiagnostics,
} from "./diagnostics";
import { preflightGenerationApply } from "./preflightGenerationApply";
import type { GenerationLocalId } from "./types";

export type ApplyFullScoreGenerationPlanInput = {
  currentState: Readonly<CommandBusHistoryState>;
  plan: ApplyableFullScoreGenerationPlan;
  expectedRevision: number;
  sourceFingerprint: string;
  applyPolicy?: GenerationApplyPolicy;
  context: Readonly<EditCommandContext>;
  registry: EditCommandRegistry<CommandBusHistoryState>;
  historyAdapter: EditHistoryAdapter;
  /** Live source note fingerprints (defaults to plan snapshots). */
  liveSourceNoteFingerprints?: Readonly<Record<string, string>>;
};

/**
 * Apply one validated generation plan atomically through the command bus.
 */
export function applyFullScoreGenerationPlan(
  input: ApplyFullScoreGenerationPlanInput
): GenerationApplyResult {
  const applyPolicy = input.applyPolicy ?? "requireEmptyDestination";
  const payload = {
    plan: input.plan,
    expectedRevision: input.expectedRevision,
    sourceFingerprint: input.sourceFingerprint,
    applyPolicy,
  };

  const liveFingerprints =
    input.liveSourceNoteFingerprints ??
    Object.fromEntries(
      input.plan.sourceNoteSnapshots.map((s) => [
        String(s.noteId),
        s.contentFingerprint,
      ])
    );

  const preflight = preflightGenerationApply(payload, {
    currentRevision: Number(input.context.currentRevision),
    liveSourceFingerprint: input.sourceFingerprint,
    liveSourceNoteFingerprints: liveFingerprints,
    state: input.currentState,
    editContext: input.context,
  });

  if (!preflight.ok) {
    return {
      status: "rejected",
      diagnostics: preflight.diagnostics,
    };
  }

  const command = createEditCommandEnvelope({
    id: asEditCommandId(
      `apply-gen-${String(input.context.idFactory.nextCommandId())}`
    ),
    type: APPLY_FULL_SCORE_GENERATION_PLAN_V1,
    version: FULL_SCORE_GENERATION_APPLY_COMMAND_VERSION,
    source: "system",
    expectedRevision: asEditRevision(input.expectedRevision),
    payload,
  });

  const transaction = createEditTransaction({
    id: asEditTransactionId(
      `tx-gen-${String(input.context.idFactory.nextTransactionId())}`
    ),
    expectedRevision: asEditRevision(input.expectedRevision),
    label: "APPLY_FULL_SCORE_GENERATION_PLAN_V1",
    commands: [command],
  });

  const result = executeEditTransactionWithHistory({
    currentState: input.currentState,
    transaction,
    context: {
      ...input.context,
      currentRevision: asEditRevision(input.expectedRevision),
    },
    registry: input.registry,
    historyAdapter: input.historyAdapter,
  });

  if (result.status !== "applied") {
    const diagnostics = sortGenerationDiagnostics(
      result.diagnostics.map((d) => {
        if (d.code === "EDIT_REVISION_CONFLICT") {
          return generationDiagnostic(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_APPLY_REVISION_CONFLICT,
            "error",
            d.message ?? d.code,
            d.entityIds ?? []
          );
        }
        const known = (
          GENERATION_DIAGNOSTIC_CODES as Record<string, string>
        )[d.code];
        return generationDiagnostic(
          (known ??
            GENERATION_DIAGNOSTIC_CODES.GENERATION_APPLY_COMMAND_REJECTED) as (typeof GENERATION_DIAGNOSTIC_CODES)[keyof typeof GENERATION_DIAGNOSTIC_CODES],
          d.severity === "warning" ? "warning" : "error",
          d.message ?? d.code,
          d.entityIds ?? []
        );
      })
    );
    return { status: "rejected", diagnostics };
  }

  const mapDiag = result.transactionResult.diagnostics.find(
    (d) => d.code === "GENERATION_APPLY_CANONICAL_ID_MAP"
  );
  let canonicalIdMap: Record<GenerationLocalId, string> = {} as Record<
    GenerationLocalId,
    string
  >;
  if (mapDiag?.message) {
    try {
      const parsed = JSON.parse(mapDiag.message) as Record<string, string>;
      for (const [k, v] of Object.entries(parsed)) {
        canonicalIdMap[asGenerationLocalId(k)] = v;
      }
    } catch {
      canonicalIdMap = {} as Record<GenerationLocalId, string>;
    }
  }

  return {
    status: "applied",
    planId: input.plan.planId,
    canonicalIdMap: Object.freeze(canonicalIdMap),
    changeSet: result.transactionResult.changeSet,
    revision: Number(result.state.editRevision),
    historyEntryCreated: true,
    revisionIncremented: true,
    state: result.state,
  };
}
