/**
 * Phase 3A.2 / 3A.5 — Pure edit-command handler contract.
 *
 * Handlers must not touch Zustand, React, DOM, VexFlow, cache, or history.
 * validate / execute must not mutate state, command, or context.
 * Capabilities are explicit metadata — never inferred from command names.
 */

import type {
  EditCommandContext,
  EditCommandDiagnostic,
  EditCommandEnvelope,
  EditCommandResult,
  EditCommandSource,
} from "./types";

export type EditCommandSurface = "currentPart" | "fullScore" | "headless";

export type EditCommandHandlerCapabilities = {
  allowedSources: EditCommandSource[];
  allowedSurfaces: EditCommandSurface[];
  requiresActiveInstrument: boolean;
  headlessSafe: boolean;
};

export type EditCommandHandler<
  TState,
  TCommand extends EditCommandEnvelope<string, unknown> = EditCommandEnvelope<
    string,
    unknown
  >,
> = {
  type: TCommand["type"];
  version: number;
  capabilities: EditCommandHandlerCapabilities;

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

/** Permissive capabilities for foundation/test handlers (not product pilots). */
export const FOUNDATION_TEST_HANDLER_CAPABILITIES: EditCommandHandlerCapabilities =
  {
    allowedSources: ["currentPart", "system", "import"],
    allowedSurfaces: ["currentPart", "headless"],
    requiresActiveInstrument: false,
    headlessSafe: true,
  };
