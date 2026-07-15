/**
 * Phase 3D.6 — Execute a planned multi-instrument Full Score edit transaction.
 *
 * Headless-safe: does not expand Full Score surface allowlist.
 * Uses Phase 3A transaction + history plumbing unchanged.
 */

import { EMPTY_EDIT_CHANGE_SET } from "@/lib/editing/commandBus/changeSet";
import {
  executeEditTransactionWithHistory,
  type CommandBusExecutionResult,
  type ExecuteEditTransactionWithHistoryInput,
} from "@/lib/editing/commandBus/executeWithHistory";
import { EMPTY_EDIT_INVALIDATION_PLAN } from "@/lib/editing/commandBus/invalidationPlan";
import type { EditCommandDiagnostic } from "@/lib/editing/commandBus/types";
import { deriveFullScoreMultiEditInvalidation } from "./multiEditInvalidation";
import type { FullScoreEditTransactionPlan } from "./multiScopeEditPlan";
import { withMultiEditTransactionRollback } from "./multiScopeEditPlan";

export type ExecuteFullScoreMultiScopeEditInput = Omit<
  ExecuteEditTransactionWithHistoryInput,
  "transaction"
> & {
  plan: FullScoreEditTransactionPlan;
};

export type ExecuteFullScoreMultiScopeEditResult = CommandBusExecutionResult & {
  multiEditDiagnostics: EditCommandDiagnostic[];
  usedConservativeInvalidationFallback: boolean;
};

/**
 * Execute a planner result atomically through Phase 3A history integration.
 * Rejected plans / command failures leave history and revision untouched.
 */
export function executeFullScoreMultiScopeEdit(
  input: ExecuteFullScoreMultiScopeEditInput
): ExecuteFullScoreMultiScopeEditResult {
  const { plan, ...rest } = input;
  const multiEditDiagnostics: EditCommandDiagnostic[] = [...plan.diagnostics];

  if (!plan.transaction || plan.diagnostics.some((d) => d.severity === "error")) {
    return {
      status: "rejected",
      state: rest.currentState,
      transactionResult: {
        status: "rejected",
        state: rest.currentState,
        appliedCommandIds: [],
        changeSet: EMPTY_EDIT_CHANGE_SET,
        diagnostics: multiEditDiagnostics,
        semanticStateChanged: false,
      },
      diagnostics: multiEditDiagnostics,
      historyEntryCreated: false,
      revisionIncremented: false,
      invalidationPlan: EMPTY_EDIT_INVALIDATION_PLAN,
      domainEvents: [],
      multiEditDiagnostics,
      usedConservativeInvalidationFallback: false,
    };
  }

  const result = executeEditTransactionWithHistory({
    ...rest,
    transaction: plan.transaction,
  });

  if (result.status === "rejected") {
    const annotated = withMultiEditTransactionRollback(result.diagnostics);
    return {
      ...result,
      diagnostics: annotated,
      multiEditDiagnostics: annotated,
      usedConservativeInvalidationFallback: false,
    };
  }

  if (result.status === "applied") {
    const invalidation = deriveFullScoreMultiEditInvalidation({
      changeSet: result.transactionResult.changeSet,
      systemMapping: rest.systemMapping,
    });
    return {
      ...result,
      invalidationPlan: invalidation.plan,
      multiEditDiagnostics: [
        ...multiEditDiagnostics,
        ...invalidation.diagnostics,
      ],
      usedConservativeInvalidationFallback:
        invalidation.usedConservativeFallback,
    };
  }

  return {
    ...result,
    multiEditDiagnostics,
    usedConservativeInvalidationFallback: false,
  };
}
