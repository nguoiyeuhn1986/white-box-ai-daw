/**
 * Phase 3A.3 — Atomic editing transactions.
 *
 * Multiple commands apply together or leave state unchanged.
 * Does not increment repository revision (prepared for Phase 3A.4).
 * Does not integrate history or React UI.
 */

import {
  EMPTY_EDIT_CHANGE_SET,
  mergeEditChangeSets,
} from "./changeSet";
import { EDIT_COMMAND_DIAGNOSTIC_CODES } from "./diagnostics";
import { dispatchEditCommand } from "./dispatch";
import type { EditCommandId, EditRevision, EditTransactionId } from "./ids";
import type { EditCommandRegistry } from "./registry";
import type {
  EditChangeSet,
  EditCommandContext,
  EditCommandDiagnostic,
  EditCommandEnvelope,
} from "./types";

export type EditTransaction = {
  id: EditTransactionId;
  commands: EditCommandEnvelope<string, unknown>[];
  expectedRevision?: EditRevision;
  label?: string;
};

export type EditTransactionResult<TState> = {
  status: "applied" | "noop" | "rejected";
  state: TState;
  appliedCommandIds: EditCommandId[];
  changeSet: EditChangeSet;
  diagnostics: EditCommandDiagnostic[];
  /**
   * True when the transaction applied semantic state changes.
   * Phase 3A.4 should increment revision exactly once when this is true.
   * Never incremented in this segment.
   */
  semanticStateChanged: boolean;
};

export type DispatchEditTransactionInput<TState> = {
  state: Readonly<TState>;
  transaction: Readonly<EditTransaction>;
  context: Readonly<EditCommandContext>;
  registry: EditCommandRegistry<TState>;
};

export type CreateEditTransactionInput = {
  id: EditTransactionId;
  commands: EditCommandEnvelope<string, unknown>[];
  expectedRevision?: EditRevision;
  label?: string;
};

/** Sync re-entrancy guard — nested transactions are unsupported in 3A.3. */
let activeTransactionDepth = 0;

function snapshotJson(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return "[unserializable]";
  }
}

function rejectedTransaction<TState>(
  state: TState,
  diagnostics: readonly EditCommandDiagnostic[]
): EditTransactionResult<TState> {
  return {
    status: "rejected",
    state,
    appliedCommandIds: [],
    changeSet: EMPTY_EDIT_CHANGE_SET,
    diagnostics: [...diagnostics],
    semanticStateChanged: false,
  };
}

function validateTransactionShape(
  transaction: Readonly<EditTransaction>
): EditCommandDiagnostic[] {
  const diagnostics: EditCommandDiagnostic[] = [];
  const txCommandId = transaction.id as unknown as EditCommandId;

  if (!Array.isArray(transaction.commands) || transaction.commands.length === 0) {
    diagnostics.push({
      code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_TRANSACTION_EMPTY,
      severity: "error",
      commandId: txCommandId,
      message: "Transaction must contain at least one command",
      entityIds: [String(transaction.id)],
    });
    return diagnostics;
  }

  const seen = new Set<string>();
  for (const command of transaction.commands) {
    const id = typeof command?.id === "string" ? command.id : "";
    if (!id) {
      diagnostics.push({
        code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_TRANSACTION_DUPLICATE_COMMAND_ID,
        severity: "error",
        commandId: txCommandId,
        message: "Every command in a transaction must have a non-empty id",
        entityIds: [String(transaction.id)],
      });
      continue;
    }
    if (seen.has(id)) {
      diagnostics.push({
        code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_TRANSACTION_DUPLICATE_COMMAND_ID,
        severity: "error",
        commandId: command.id,
        message: `Duplicate command id in transaction: ${id}`,
        entityIds: [String(transaction.id), id],
      });
    }
    seen.add(id);
  }

  return diagnostics;
}

export function createEditTransaction(
  input: CreateEditTransactionInput
): EditTransaction {
  const transaction: EditTransaction = {
    id: input.id,
    commands: [...input.commands],
  };
  if (input.expectedRevision !== undefined) {
    transaction.expectedRevision = input.expectedRevision;
  }
  if (input.label !== undefined) {
    transaction.label = input.label;
  }
  return transaction;
}

export function dispatchEditTransaction<TState>(
  input: DispatchEditTransactionInput<TState>
): EditTransactionResult<TState> {
  const { state, transaction, context, registry } = input;
  const txCommandId = transaction.id as unknown as EditCommandId;
  const transactionBefore = snapshotJson(transaction);

  if (activeTransactionDepth > 0) {
    return rejectedTransaction(state as TState, [
      {
        code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_TRANSACTION_NESTED_UNSUPPORTED,
        severity: "error",
        commandId: txCommandId,
        message: "Nested edit transactions are not supported",
        entityIds: [String(transaction.id)],
      },
    ]);
  }

  const shapeDiagnostics = validateTransactionShape(transaction);
  if (shapeDiagnostics.length > 0) {
    return rejectedTransaction(state as TState, shapeDiagnostics);
  }

  activeTransactionDepth += 1;
  try {
    let currentState: TState = state as TState;
    const appliedCommandIds: EditCommandId[] = [];
    const changeSets: EditChangeSet[] = [];
    const diagnostics: EditCommandDiagnostic[] = [];
    let sawApplied = false;

    for (const command of transaction.commands) {
      const result = dispatchEditCommand({
        state: currentState,
        command,
        context,
        registry,
      });
      diagnostics.push(...result.diagnostics);

      if (result.status === "rejected") {
        return rejectedTransaction(state as TState, [
          {
            code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_TRANSACTION_REJECTED,
            severity: "error",
            commandId: command.id,
            message: `Transaction rejected by command ${command.id}`,
            entityIds: [String(transaction.id), command.id],
          },
          ...diagnostics,
        ]);
      }

      if (result.status === "applied") {
        sawApplied = true;
        appliedCommandIds.push(command.id);
        changeSets.push(result.changeSet);
        currentState = result.state;
      }
      // noop: keep currentState, do not push to appliedCommandIds
    }

    if (snapshotJson(transaction) !== transactionBefore) {
      return rejectedTransaction(state as TState, [
        {
          code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_RESULT_INVALID,
          severity: "error",
          commandId: txCommandId,
          message: "Transaction object was mutated during dispatch",
          entityIds: [String(transaction.id)],
        },
      ]);
    }

    if (!sawApplied) {
      return {
        status: "noop",
        state: state as TState,
        appliedCommandIds: [],
        changeSet: EMPTY_EDIT_CHANGE_SET,
        diagnostics,
        semanticStateChanged: false,
      };
    }

    return {
      status: "applied",
      state: currentState,
      appliedCommandIds: [...appliedCommandIds],
      changeSet: mergeEditChangeSets(...changeSets),
      diagnostics,
      semanticStateChanged: true,
    };
  } finally {
    activeTransactionDepth -= 1;
  }
}

/** Test helper: reports whether a transaction dispatch is currently active. */
export function getEditTransactionDepthForTests(): number {
  return activeTransactionDepth;
}
