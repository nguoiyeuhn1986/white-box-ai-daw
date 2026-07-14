/**
 * Phase 3A.4 — Execute edit transactions with history + revision integration.
 *
 * Pure dispatch runs first. Store/history mutation only after success.
 * One applied transaction → one revision increment → one history entry.
 */

import { EMPTY_EDIT_CHANGE_SET } from "./changeSet";
import {
  createAppliedEditTransactionRecord,
  type AppliedEditTransactionRecord,
} from "./appliedRecord";
import { asEditCommandId, type EditRevision } from "./ids";
import type { EditHistoryAdapter } from "./historyAdapter";
import { EDIT_HISTORY_DIAGNOSTIC_CODES } from "./historyDiagnostics";
import {
  nextEditRevision,
  type CommandBusHistoryState,
} from "./historyState";
import type { EditCommandRegistry } from "./registry";
import {
  dispatchEditTransaction,
  type EditTransaction,
  type EditTransactionResult,
} from "./transaction";
import type {
  EditCommandContext,
  EditCommandDiagnostic,
  EditCommandSource,
} from "./types";

export type CommandBusExecutionResult = {
  status: "applied" | "noop" | "rejected";
  state: CommandBusHistoryState;
  transactionResult: EditTransactionResult<CommandBusHistoryState>;
  diagnostics: EditCommandDiagnostic[];
  /** Present only when an applied transaction was committed to history. */
  appliedRecord?: AppliedEditTransactionRecord;
  historyEntryCreated: boolean;
  revisionIncremented: boolean;
};

export type ExecuteEditTransactionWithHistoryInput = {
  currentState: Readonly<CommandBusHistoryState>;
  transaction: Readonly<EditTransaction>;
  context: Readonly<EditCommandContext>;
  registry: EditCommandRegistry<CommandBusHistoryState>;
  historyAdapter: EditHistoryAdapter;
};

function revisionConflictDiagnostic(
  expected: EditRevision,
  actual: EditRevision,
  commandId: string
): EditCommandDiagnostic {
  return {
    code: EDIT_HISTORY_DIAGNOSTIC_CODES.EDIT_REVISION_CONFLICT,
    severity: "error",
    commandId: asEditCommandId(commandId),
    message: `expectedRevision ${String(expected)} does not match current revision ${String(actual)}`,
    entityIds: [String(expected), String(actual)],
  };
}

function collectRevisionConflicts(
  transaction: Readonly<EditTransaction>,
  currentRevision: EditRevision
): EditCommandDiagnostic[] {
  const diagnostics: EditCommandDiagnostic[] = [];

  if (
    transaction.expectedRevision !== undefined &&
    transaction.expectedRevision !== currentRevision
  ) {
    diagnostics.push(
      revisionConflictDiagnostic(
        transaction.expectedRevision,
        currentRevision,
        String(transaction.id)
      )
    );
  }

  for (const command of transaction.commands) {
    if (
      command.expectedRevision !== undefined &&
      command.expectedRevision !== currentRevision
    ) {
      diagnostics.push(
        revisionConflictDiagnostic(
          command.expectedRevision,
          currentRevision,
          command.id
        )
      );
    }
  }

  return diagnostics;
}

function resolveRecordSource(
  transaction: Readonly<EditTransaction>
): EditCommandSource {
  const first = transaction.commands[0];
  return first?.source ?? "system";
}

function rejectedExecution(
  currentState: CommandBusHistoryState,
  diagnostics: EditCommandDiagnostic[],
  transactionDiagnostics: EditCommandDiagnostic[] = []
): CommandBusExecutionResult {
  const all = [...diagnostics, ...transactionDiagnostics];
  return {
    status: "rejected",
    state: currentState,
    transactionResult: {
      status: "rejected",
      state: currentState,
      appliedCommandIds: [],
      changeSet: EMPTY_EDIT_CHANGE_SET,
      diagnostics: all,
      semanticStateChanged: false,
    },
    diagnostics: all,
    historyEntryCreated: false,
    revisionIncremented: false,
  };
}

/**
 * Orchestrate pure transaction dispatch + history/revision commit.
 *
 * Rejected / noop → no history, no revision bump.
 * Applied → one history entry, revision +1, applied record.
 */
export function executeEditTransactionWithHistory(
  input: ExecuteEditTransactionWithHistoryInput
): CommandBusExecutionResult {
  const { currentState, transaction, context, registry, historyAdapter } =
    input;

  const revisionConflicts = collectRevisionConflicts(
    transaction,
    context.currentRevision
  );
  if (revisionConflicts.length > 0) {
    return rejectedExecution(
      currentState as CommandBusHistoryState,
      revisionConflicts
    );
  }

  if (context.currentRevision !== currentState.editRevision) {
    return rejectedExecution(currentState as CommandBusHistoryState, [
      revisionConflictDiagnostic(
        context.currentRevision,
        currentState.editRevision,
        String(transaction.id)
      ),
    ]);
  }

  const transactionResult = dispatchEditTransaction({
    state: currentState,
    transaction,
    context,
    registry,
  });

  if (
    transactionResult.status === "rejected" ||
    transactionResult.status === "noop" ||
    !transactionResult.semanticStateChanged
  ) {
    return {
      status: transactionResult.status,
      state: currentState as CommandBusHistoryState,
      transactionResult: {
        ...transactionResult,
        state: currentState as CommandBusHistoryState,
      },
      diagnostics: [...transactionResult.diagnostics],
      historyEntryCreated: false,
      revisionIncremented: false,
    };
  }

  const beforeRevision = currentState.editRevision;
  const afterRevision = nextEditRevision(beforeRevision);
  const afterState: CommandBusHistoryState = {
    ...transactionResult.state,
    editRevision: afterRevision,
    engravingMetaFingerprint:
      transactionResult.state.engravingMetaFingerprint,
  };

  const appliedRecord = createAppliedEditTransactionRecord({
    transactionId: transaction.id,
    commandIds: transactionResult.appliedCommandIds,
    source: resolveRecordSource(transaction),
    beforeRevision,
    afterRevision,
    changeSet: transactionResult.changeSet,
    label: transaction.label,
  });

  const commit = historyAdapter.commitApplied({
    beforeState: currentState,
    afterState,
    record: appliedRecord,
  });

  if (!commit.ok) {
    // Failed commit — leave original state untouched (no half-write).
    return rejectedExecution(
      currentState as CommandBusHistoryState,
      [commit.diagnostic],
      transactionResult.diagnostics
    );
  }

  return {
    status: "applied",
    state: afterState,
    transactionResult: {
      ...transactionResult,
      state: afterState,
    },
    diagnostics: [...transactionResult.diagnostics],
    appliedRecord,
    historyEntryCreated: true,
    revisionIncremented: true,
  };
}
