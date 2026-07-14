/**
 * Phase 3A.2 — Pure edit-command handler contract.
 *
 * Handlers must not touch Zustand, React, DOM, VexFlow, cache, or history.
 * validate / execute must not mutate state, command, or context.
 */

import type {
  EditCommandContext,
  EditCommandDiagnostic,
  EditCommandEnvelope,
  EditCommandResult,
} from "./types";

export type EditCommandHandler<
  TState,
  TCommand extends EditCommandEnvelope<string, unknown> = EditCommandEnvelope<
    string,
    unknown
  >,
> = {
  type: TCommand["type"];
  version: number;

  validate(
    state: Readonly<TState>,
    command: Readonly<TCommand>,
    context: Readonly<EditCommandContext>
  ): EditCommandDiagnostic[];

  execute(
    state: Readonly<TState>,
    command: Readonly<TCommand>,
    context: Readonly<EditCommandContext>
  ): EditCommandResult<TState>;
};

/** Untyped handler stored in the registry (exact type recovered on resolve). */
export type AnyEditCommandHandler<TState> = EditCommandHandler<
  TState,
  EditCommandEnvelope<string, unknown>
>;
