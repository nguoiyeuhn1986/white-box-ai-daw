/**
 * Phase 3A.1 — Canonical editing command bus contracts.
 *
 * Type/model foundation only. No React wiring. No store mutation.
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
