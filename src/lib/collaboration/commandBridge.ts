/**
 * Phase 8.4 / 8.5 — Canonical command-bus bridge.
 *
 * Remote edits are rebased into a normal EditTransaction and executed through
 * the same registry, history, revision, validation, and side-effect pipeline as
 * local edits. This module never mutates score state directly.
 */

import {
  executeEditTransactionWithHistory,
  type CommandBusExecutionResult,
  type CommandBusHistoryState,
  type EditCommandContext,
  type EditCommandRegistry,
  type EditHistoryAdapter,
  type EditSideEffectAdapter,
  type EditSystemMapping,
  type EditTransaction,
} from "@/lib/editing/commandBus";
import { asEditRevision } from "@/lib/editing/commandBus";
import { cloneCanonicalJson } from "./canonicalJson";
import { authorizeCollaborationOperation } from "./permissions";
import type {
  CollaborationDiagnostic,
  CollaborationOperation,
  CollaborationProjectId,
  CollaborationRole,
} from "./types";
import { validateCollaborationOperation } from "./operation";

export function rebaseCollaborationTransaction(
  transaction: EditTransaction,
  currentRevision: number
): EditTransaction {
  const cloned = cloneCanonicalJson(transaction);
  const revision = asEditRevision(currentRevision);
  return {
    ...cloned,
    expectedRevision: revision,
    label: cloned.label
      ? `Collaboration: ${cloned.label}`
      : "Collaboration remote edit",
    commands: cloned.commands.map((command) => ({
      ...command,
      expectedRevision: revision,
    })),
  };
}
export type ApplyCollaborationOperationResult = Readonly<{
  status: "applied" | "noop" | "rejected";
  state: CommandBusHistoryState;
  execution?: CommandBusExecutionResult;
  diagnostics: readonly CollaborationDiagnostic[];
}>;

export function applyCollaborationEditOperation(input: {
  expectedProjectId: CollaborationProjectId;
  operation: CollaborationOperation;
  actorRole: CollaborationRole;
  currentState: Readonly<CommandBusHistoryState>;
  context: Readonly<EditCommandContext>;
  registry: EditCommandRegistry<CommandBusHistoryState>;
  historyAdapter: EditHistoryAdapter;
  sideEffects?: EditSideEffectAdapter;
  systemMapping?: EditSystemMapping;
}): ApplyCollaborationOperationResult {
  const diagnostics = [
    ...validateCollaborationOperation(input.operation),
    ...authorizeCollaborationOperation(input.actorRole, input.operation),
  ];
  if (input.operation.projectId !== input.expectedProjectId) {
    diagnostics.push({
      code: "COLLAB_PROJECT_SCOPE_MISMATCH",
      severity: "error",
      message: "Operation project does not match active project",
      operationId: input.operation.id,
    });
  }
  if (input.operation.kind !== "edit" || !input.operation.transaction) {
    diagnostics.push({
      code: "COLLAB_EDIT_TRANSACTION_MISSING",
      severity: "error",
      message: "Command bridge accepts edit operations only",
      operationId: input.operation.id,
    });
  }
  if (input.operation.baseRevision > Number(input.currentState.editRevision)) {
    diagnostics.push({
      code: "COLLAB_OPERATION_FROM_FUTURE_REVISION",
      severity: "error",
      message: "Operation base revision is ahead of local canonical state",
      operationId: input.operation.id,
    });
  }
  if (diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
    return {
      status: "rejected",
      state: input.currentState as CommandBusHistoryState,
      diagnostics,
    };
  }

  const transaction = rebaseCollaborationTransaction(
    input.operation.transaction!,
    Number(input.currentState.editRevision)
  );
  const context: EditCommandContext = {
    ...input.context,
    currentRevision: input.currentState.editRevision,
  };
  const execution = executeEditTransactionWithHistory({
    currentState: input.currentState,
    transaction,
    context,
    registry: input.registry,
    historyAdapter: input.historyAdapter,
    sideEffects: input.sideEffects,
    systemMapping: input.systemMapping,
  });
  const commandDiagnostics: CollaborationDiagnostic[] =
    execution.diagnostics.map((diagnostic) => ({
      code: `COLLAB_COMMAND_${diagnostic.code}`,
      severity: diagnostic.severity,
      message: diagnostic.message,
      operationId: input.operation.id,
      entityIds: diagnostic.entityIds,
    }));
  return {
    status: execution.status,
    state: execution.state,
    execution,
    diagnostics: [...diagnostics, ...commandDiagnostics],
  };
}
