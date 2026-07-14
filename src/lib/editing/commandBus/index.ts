/**
 * Phase 3A.1–3A.4 — Canonical editing command bus.
 *
 * Contracts, registry, dispatcher, transactions, history/revision adapter.
 * No React UI wiring. No Current Part command migration.
 */

export {
  asEditCommandId,
  asEditTransactionId,
  asEditRevision,
  type EditCommandId,
  type EditTransactionId,
  type EditRevision,
} from "./ids";

export {
  EDIT_COMMAND_SOURCES,
  type EditCommandSource,
  type EditCommandEnvelope,
  type EditingIdFactory,
  type EditCommandContext,
  type EditCommandStatus,
  type EditCommandDiagnostic,
  type EditChangeSet,
  type EditCommandResult,
} from "./types";

export {
  EMPTY_EDIT_CHANGE_SET,
  createEditChangeSet,
  normalizeEditChangeSet,
  mergeEditChangeSets,
  dedupeSortIds,
  type EditChangeSetInput,
} from "./changeSet";

export {
  appliedEditResult,
  noopEditResult,
  rejectedEditResult,
} from "./result";

export {
  createEditCommandEnvelope,
  createSequentialEditingIdFactory,
  createEditCommandContext,
  type CreateEditCommandEnvelopeInput,
  type SequentialEditingIdFactoryOptions,
  type CreateEditCommandContextInput,
} from "./envelope";

export {
  EDIT_COMMAND_DIAGNOSTIC_CODES,
  type EditCommandDiagnosticCode,
} from "./diagnostics";

export type {
  EditCommandHandler,
  AnyEditCommandHandler,
} from "./handler";

export {
  createEditCommandRegistry,
  registerEditCommandHandler,
  resolveEditCommandHandler,
  listRegisteredEditCommands,
  editCommandHandlerKey,
  type EditCommandRegistry,
  type RegisteredEditCommandInfo,
  type RegisterEditCommandHandlerResult,
  type ResolveEditCommandHandlerResult,
} from "./registry";

export {
  dispatchEditCommand,
  type DispatchEditCommandInput,
} from "./dispatch";

export {
  createEditTransaction,
  dispatchEditTransaction,
  getEditTransactionDepthForTests,
  type EditTransaction,
  type EditTransactionResult,
  type DispatchEditTransactionInput,
  type CreateEditTransactionInput,
} from "./transaction";

export {
  createAppliedEditTransactionRecord,
  type AppliedEditTransactionRecord,
  type CreateAppliedEditTransactionRecordInput,
} from "./appliedRecord";

export {
  computeEngravingMetaFingerprint,
  toNotationHistorySnapshot,
  cloneNotationHistorySnapshot,
  createEmptyCommandBusHistoryState,
  withCommandBusHistoryFields,
  snapshotsEqual,
  isValidNotationHistorySnapshot,
  nextEditRevision,
  type CommandBusHistoryState,
} from "./historyState";

export {
  createInMemoryEditHistoryAdapter,
  type EditHistoryAdapter,
  type EditHistoryEntry,
  type EditHistoryAdapterCommitResult,
  type EditHistoryAdapterRestoreResult,
  type CreateInMemoryEditHistoryAdapterOptions,
} from "./historyAdapter";

export {
  executeEditTransactionWithHistory,
  type CommandBusExecutionResult,
  type ExecuteEditTransactionWithHistoryInput,
} from "./executeWithHistory";

export {
  EDIT_HISTORY_DIAGNOSTIC_CODES,
  type EditHistoryDiagnosticCode,
} from "./historyDiagnostics";

export {
  TEST_NOOP_TYPE,
  TEST_REJECT_TYPE,
  TEST_APPLY_TYPE,
  TEST_COMMAND_VERSION,
  createEmptyFoundationTestState,
  testNoopHandler,
  testRejectHandler,
  testApplyHandler,
  registerFoundationTestHandlers,
  type FoundationTestState,
  type TestNoopCommand,
  type TestRejectCommand,
  type TestApplyCommand,
} from "./referenceCommands";

export {
  HISTORY_NOOP_TYPE,
  HISTORY_REJECT_TYPE,
  HISTORY_APPLY_TYPE,
  HISTORY_COMMAND_VERSION,
  historyHeuristicCounters,
  historyNoopHandler,
  historyRejectHandler,
  historyApplyHandler,
  registerHistoryTestHandlers,
  type HistoryNoopCommand,
  type HistoryRejectCommand,
  type HistoryApplyCommand,
} from "./historyTestCommands";
