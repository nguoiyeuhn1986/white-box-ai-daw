/**
 * Phase 3A.2 — Foundation / test-only reference commands.
 *
 * These validate registry + dispatcher infrastructure only.
 * Do not use as product note-editing commands.
 */

import { createEditChangeSet } from "./changeSet";
import { EDIT_COMMAND_DIAGNOSTIC_CODES } from "./diagnostics";
import {
  FOUNDATION_TEST_HANDLER_CAPABILITIES,
  type EditCommandHandler,
} from "./handler";
import {
  registerEditCommandHandler,
  type EditCommandRegistry,
} from "./registry";
import {
  appliedEditResult,
  noopEditResult,
  rejectedEditResult,
} from "./result";
import type { EditCommandEnvelope } from "./types";

export const TEST_NOOP_TYPE = "TEST_NOOP" as const;
export const TEST_REJECT_TYPE = "TEST_REJECT" as const;
export const TEST_APPLY_TYPE = "TEST_APPLY" as const;

export const TEST_COMMAND_VERSION = 1 as const;

export type FoundationTestState = {
  readonly value: number;
  readonly applied: readonly string[];
};

export type TestNoopCommand = EditCommandEnvelope<
  typeof TEST_NOOP_TYPE,
  Record<string, never>
>;

export type TestRejectCommand = EditCommandEnvelope<
  typeof TEST_REJECT_TYPE,
  { reason?: string }
>;

export type TestApplyCommand = EditCommandEnvelope<
  typeof TEST_APPLY_TYPE,
  { label?: string }
>;

export function createEmptyFoundationTestState(): FoundationTestState {
  return Object.freeze({
    value: 0,
    applied: Object.freeze([]) as readonly string[],
  });
}

export const testNoopHandler: EditCommandHandler<
  FoundationTestState,
  TestNoopCommand
> = {
  type: TEST_NOOP_TYPE,
  version: TEST_COMMAND_VERSION,
  capabilities: FOUNDATION_TEST_HANDLER_CAPABILITIES,
  validate() {
    return [];
  },
  execute(state) {
    return noopEditResult(state);
  },
};

export const testRejectHandler: EditCommandHandler<
  FoundationTestState,
  TestRejectCommand
> = {
  type: TEST_REJECT_TYPE,
  version: TEST_COMMAND_VERSION,
  capabilities: FOUNDATION_TEST_HANDLER_CAPABILITIES,
  validate(_state, command) {
    return [
      {
        code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_VALIDATION_FAILED,
        severity: "error",
        commandId: command.id,
        message: command.payload.reason ?? "TEST_REJECT always fails validation",
      },
    ];
  },
  execute(state, command) {
    // Should not run when validation fails; kept for contract completeness.
    return rejectedEditResult(state, [
      {
        code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_VALIDATION_FAILED,
        severity: "error",
        commandId: command.id,
        message: "TEST_REJECT execute should not run",
      },
    ]);
  },
};

export const testApplyHandler: EditCommandHandler<
  FoundationTestState,
  TestApplyCommand
> = {
  type: TEST_APPLY_TYPE,
  version: TEST_COMMAND_VERSION,
  capabilities: FOUNDATION_TEST_HANDLER_CAPABILITIES,
  validate() {
    return [];
  },
  execute(state, command) {
    const label = command.payload.label ?? command.id;
    const next: FoundationTestState = Object.freeze({
      value: state.value + 1,
      applied: Object.freeze([...state.applied, label]) as readonly string[],
    });
    return appliedEditResult(
      next,
      createEditChangeSet({
        relationIds: [`test-apply:${label}`],
        structuralChange: false,
      })
    );
  },
};

/** Registers the three foundation handlers on a registry instance. */
export function registerFoundationTestHandlers(
  registry: EditCommandRegistry<FoundationTestState>
): void {
  const results = [
    registerEditCommandHandler(registry, testNoopHandler),
    registerEditCommandHandler(registry, testRejectHandler),
    registerEditCommandHandler(registry, testApplyHandler),
  ];
  for (const result of results) {
    if (!result.ok) {
      throw new Error(result.diagnostic.message ?? result.diagnostic.code);
    }
  }
}
