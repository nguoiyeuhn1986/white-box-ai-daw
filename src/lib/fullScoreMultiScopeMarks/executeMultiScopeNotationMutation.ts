/**
 * Phase 3G.8 — Execute a planned multi-scope mark transaction atomically.
 */

import { EMPTY_EDIT_CHANGE_SET } from "@/lib/editing/commandBus/changeSet";
import {
  executeEditTransactionWithHistory,
  type CommandBusExecutionResult,
  type ExecuteEditTransactionWithHistoryInput,
} from "@/lib/editing/commandBus/executeWithHistory";
import { EMPTY_EDIT_INVALIDATION_PLAN } from "@/lib/editing/commandBus/invalidationPlan";
import type { EditCommandDiagnostic } from "@/lib/editing/commandBus/types";
import { deriveFullScoreMultiEditInvalidation } from "@/lib/fullScoreEditing/multiEditInvalidation";
import {
  withMultiScopeMarkTransactionRollback,
} from "./diagnostics";
import type { MultiScopeNotationPlanResult } from "./types";

export type ExecuteMultiScopeNotationMutationInput = Omit<
  ExecuteEditTransactionWithHistoryInput,
  "transaction"
> & {
  plan: MultiScopeNotationPlanResult;
};

export type ExecuteMultiScopeNotationMutationResult = CommandBusExecutionResult & {
  multiScopeDiagnostics: EditCommandDiagnostic[];
  rejectedGroupKey?: string;
  usedConservativeInvalidationFallback: boolean;
};

/**
 * Execute a planner result atomically through Phase 3A history integration.
 * Rejected plans / command failures leave history and revision untouched.
 */
export function executeMultiScopeNotationMutation(
  input: ExecuteMultiScopeNotationMutationInput
): ExecuteMultiScopeNotationMutationResult {
  const { plan, ...rest } = input;
  const multiScopeDiagnostics: EditCommandDiagnostic[] = [...plan.diagnostics];

  if (!plan.transaction || plan.diagnostics.some((d) => d.severity === "error")) {
    return {
      status: "rejected",
      state: rest.currentState,
      transactionResult: {
        status: "rejected",
        state: rest.currentState,
        appliedCommandIds: [],
        changeSet: EMPTY_EDIT_CHANGE_SET,
        diagnostics: multiScopeDiagnostics,
        semanticStateChanged: false,
      },
      diagnostics: multiScopeDiagnostics,
      historyEntryCreated: false,
      revisionIncremented: false,
      invalidationPlan: EMPTY_EDIT_INVALIDATION_PLAN,
      domainEvents: [],
      multiScopeDiagnostics,
      rejectedGroupKey: plan.rejectedGroupKey,
      usedConservativeInvalidationFallback: false,
    };
  }

  const result = executeEditTransactionWithHistory({
    ...rest,
    transaction: plan.transaction,
  });

  if (result.status === "rejected") {
    const annotated = withMultiScopeMarkTransactionRollback(result.diagnostics);
    return {
      ...result,
      diagnostics: annotated,
      multiScopeDiagnostics: annotated,
      rejectedGroupKey: plan.rejectedGroupKey,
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
      multiScopeDiagnostics: [
        ...multiScopeDiagnostics,
        ...invalidation.diagnostics,
      ],
      usedConservativeInvalidationFallback:
        invalidation.usedConservativeFallback,
    };
  }

  return {
    ...result,
    multiScopeDiagnostics,
    usedConservativeInvalidationFallback: false,
  };
}
