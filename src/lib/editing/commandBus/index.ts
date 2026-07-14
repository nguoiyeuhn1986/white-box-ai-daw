/**
 * Phase 3A.1–3A.3 — Canonical editing command bus.
 *
 * Contracts, typed registry, pure dispatcher, atomic transactions.
 * No React wiring. No product store mutation. No history integration.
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
