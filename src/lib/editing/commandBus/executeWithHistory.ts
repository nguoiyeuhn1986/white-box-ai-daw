/**
 * Phase 3A.4 / 3A.6 — Execute edit transactions with history + optional effects.
 *
 * Pure dispatch runs first. Store/history mutation only after success.
 * Domain events + invalidation run only after successful commit (side-effect boundary).
 */

import { EMPTY_EDIT_CHANGE_SET } from "./changeSet";
import {
  createAppliedEditTransactionRecord,
  type AppliedEditTransactionRecord,
} from "./appliedRecord";
import type { EditingDomainEvent } from "./domainEvents";
import {
  publishAppliedEditEffects,
  publishRejectedEditEffects,
} from "./editEffects";
import { asEditCommandId, type EditRevision } from "./ids";
import type { EditHistoryAdapter } from "./historyAdapter";
import { EDIT_HISTORY_DIAGNOSTIC_CODES } from "./historyDiagnostics";
import {
  nextEditRevision,
  type CommandBusHistoryState,
} from "./historyState";
import type { EditInvalidationPlan } from "./invalidationPlan";
import type { EditSystemMapping } from "./invalidationPlan";
import { EMPTY_EDIT_INVALIDATION_PLAN } from "./invalidationPlan";
import type { EditCommandRegistry } from "./registry";
import type { EditSideEffectAdapter } from "./sideEffects";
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
  invalidationPlan: EditInvalidationPlan;
  domainEvents: EditingDomainEvent[];
};

export type ExecuteEditTransactionWithHistoryInput = {
  currentState: Readonly<CommandBusHistoryState>;
  transaction: Readonly<EditTransaction>;
  context: Readonly<EditCommandContext>;
  registry: EditCommandRegistry<CommandBusHistoryState>;
  historyAdapter: EditHistoryAdapter;
  /** Optional Phase 3A.6 side-effect boundary. */
  sideEffects?: EditSideEffectAdapter;
  systemMapping?: EditSystemMapping;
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
  transactionDiagnostics: EditCommandDiagnostic[] = [],
  sideEffects?: EditSideEffectAdapter,
  transactionId?: EditTransaction["id"]
): CommandBusExecutionResult {
  const all = [...diagnostics, ...transactionDiagnostics];
  let domainEvents: EditingDomainEvent[] = [];
  if (sideEffects && transactionId) {
    domainEvents = publishRejectedEditEffects({
      sideEffects,
      transactionId,
      diagnostics: all,
    }).events;
  }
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
    invalidationPlan: EMPTY_EDIT_INVALIDATION_PLAN,
    domainEvents,
  };
}

/**
 * Orchestrate pure transaction dispatch + history/revision commit.
 *
 * Rejected / noop → no history, no revision bump, no invalidation.
 * Applied → one history entry, revision +1, then optional domain events/invalidation.
 */
export function executeEditTransactionWithHistory(
  input: ExecuteEditTransactionWithHistoryInput
): CommandBusExecutionResult {
  const {
    currentState,
    transaction,
    context,
    registry,
    historyAdapter,
    sideEffects,
    systemMapping,
  } = input;

  const revisionConflicts = collectRevisionConflicts(
    transaction,
    context.currentRevision
  );
  if (revisionConflicts.length > 0) {
    return rejectedExecution(
      currentState as CommandBusHistoryState,
      revisionConflicts,
      [],
      sideEffects,
      transaction.id
    );
  }

  if (context.currentRevision !== currentState.editRevision) {
    return rejectedExecution(
      currentState as CommandBusHistoryState,
      [
        revisionConflictDiagnostic(
          context.currentRevision,
          currentState.editRevision,
          String(transaction.id)
        ),
      ],
      [],
      sideEffects,
      transaction.id
    );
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
    let domainEvents: EditingDomainEvent[] = [];
    if (transactionResult.status === "rejected" && sideEffects) {
      domainEvents = publishRejectedEditEffects({
        sideEffects,
        transactionId: transaction.id,
        diagnostics: transactionResult.diagnostics,
      }).events;
    }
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
      invalidationPlan: EMPTY_EDIT_INVALIDATION_PLAN,
      domainEvents,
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
    return rejectedExecution(
      currentState as CommandBusHistoryState,
      [commit.diagnostic],
      transactionResult.diagnostics,
      sideEffects,
      transaction.id
    );
  }

  let invalidationPlan = EMPTY_EDIT_INVALIDATION_PLAN;
  let domainEvents: EditingDomainEvent[] = [];
  let effectDiagnostics: EditCommandDiagnostic[] = [];

  if (sideEffects) {
    const effects = publishAppliedEditEffects({
      sideEffects,
      systemMapping,
      transactionId: transaction.id,
      revision: afterRevision,
      changeSet: transactionResult.changeSet,
      beforeState: currentState,
      afterState,
    });
    invalidationPlan = effects.invalidationPlan;
    domainEvents = effects.events;
    effectDiagnostics = effects.diagnostics;
  }

  return {
    status: "applied",
    state: afterState,
    transactionResult: {
      ...transactionResult,
      state: afterState,
    },
    diagnostics: [...transactionResult.diagnostics, ...effectDiagnostics],
    appliedRecord,
    historyEntryCreated: true,
    revisionIncremented: true,
    invalidationPlan,
    domainEvents,
  };
}
