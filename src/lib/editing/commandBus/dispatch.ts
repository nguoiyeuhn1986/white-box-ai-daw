/**
 * Phase 3A.2 — Pure edit-command dispatcher.
 *
 * Pipeline: validate envelope → resolve → validate handler → execute →
 * normalize ChangeSet → (dev) immutability checks → result.
 */

import { createEditChangeSet, EMPTY_EDIT_CHANGE_SET } from "./changeSet";
import { EDIT_COMMAND_DIAGNOSTIC_CODES } from "./diagnostics";
import { asEditCommandId } from "./ids";
import {
  resolveEditCommandHandler,
  type EditCommandRegistry,
} from "./registry";
import { rejectedEditResult } from "./result";
import type {
  EditChangeSet,
  EditCommandContext,
  EditCommandDiagnostic,
  EditCommandEnvelope,
  EditCommandResult,
  EditCommandStatus,
} from "./types";

export type DispatchEditCommandInput<TState> = {
  state: Readonly<TState>;
  command: Readonly<EditCommandEnvelope<string, unknown>>;
  context: Readonly<EditCommandContext>;
  registry: EditCommandRegistry<TState>;
};

const FALLBACK_COMMAND_ID = asEditCommandId("edit-command-dispatch");

function isDevRuntime(): boolean {
  return process.env.NODE_ENV !== "production";
}

function snapshotJson(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return "[unserializable]";
  }
}

function hasErrorDiagnostics(
  diagnostics: readonly EditCommandDiagnostic[]
): boolean {
  return diagnostics.some((d) => d.severity === "error");
}

function validateEnvelope(
  command: Readonly<EditCommandEnvelope<string, unknown>>
): EditCommandDiagnostic[] {
  const commandId =
    typeof command.id === "string" && command.id.length > 0
      ? command.id
      : FALLBACK_COMMAND_ID;
  const diagnostics: EditCommandDiagnostic[] = [];

  if (typeof command.type !== "string" || command.type.trim().length === 0) {
    diagnostics.push({
      code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_TYPE_MISSING,
      severity: "error",
      commandId,
      message: "Command type is required",
    });
  }

  if (
    typeof command.version !== "number" ||
    !Number.isInteger(command.version) ||
    command.version < 1
  ) {
    diagnostics.push({
      code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_VERSION_INVALID,
      severity: "error",
      commandId,
      message: "Command version must be an integer >= 1",
    });
  }

  return diagnostics;
}

function normalizeChangeSet(changeSet: EditChangeSet): EditChangeSet {
  return createEditChangeSet({
    noteIds: changeSet.noteIds,
    instrumentIds: changeSet.instrumentIds,
    staffIds: changeSet.staffIds,
    measureIds: changeSet.measureIds,
    relationIds: changeSet.relationIds,
    engravingMarkIds: changeSet.engravingMarkIds,
    structuralChange: changeSet.structuralChange,
  });
}

function isValidResultShape<TState>(
  result: unknown
): result is EditCommandResult<TState> {
  if (!result || typeof result !== "object") return false;
  const r = result as EditCommandResult<TState>;
  const statusOk =
    r.status === "applied" || r.status === "noop" || r.status === "rejected";
  if (!statusOk) return false;
  if (!r.changeSet || typeof r.changeSet !== "object") return false;
  if (!Array.isArray(r.diagnostics)) return false;
  if (!("state" in r)) return false;
  return true;
}

function assertDevImmutability(
  stateBefore: string,
  commandBefore: string,
  state: unknown,
  command: unknown
): EditCommandDiagnostic | null {
  if (!isDevRuntime()) return null;
  if (snapshotJson(state) !== stateBefore) {
    return {
      code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_RESULT_INVALID,
      severity: "error",
      commandId: FALLBACK_COMMAND_ID,
      message: "Handler mutated input state",
    };
  }
  if (snapshotJson(command) !== commandBefore) {
    return {
      code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_RESULT_INVALID,
      severity: "error",
      commandId: FALLBACK_COMMAND_ID,
      message: "Handler mutated input command",
    };
  }
  return null;
}

function sanitizeExceptionMessage(error: unknown): string {
  if (error instanceof Error) {
    // Message only — never attach stack traces to diagnostics.
    return error.message || "Handler threw an error";
  }
  return "Handler threw an error";
}

export function dispatchEditCommand<TState>(
  input: DispatchEditCommandInput<TState>
): EditCommandResult<TState> {
  const { state, command, context, registry } = input;
  const commandId =
    typeof command.id === "string" && command.id.length > 0
      ? command.id
      : FALLBACK_COMMAND_ID;

  const envelopeDiagnostics = validateEnvelope(command);
  if (hasErrorDiagnostics(envelopeDiagnostics)) {
    return rejectedEditResult(state as TState, envelopeDiagnostics);
  }

  const resolved = resolveEditCommandHandler(
    registry,
    command.type,
    command.version,
    commandId
  );
  if (!resolved.ok) {
    return rejectedEditResult(state as TState, [resolved.diagnostic]);
  }

  const stateBefore = snapshotJson(state);
  const commandBefore = snapshotJson(command);

  let validationDiagnostics: EditCommandDiagnostic[];
  try {
    validationDiagnostics = resolved.handler.validate(state, command, context);
  } catch (error) {
    return rejectedEditResult(state as TState, [
      {
        code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_HANDLER_EXCEPTION,
        severity: "error",
        commandId,
        message: sanitizeExceptionMessage(error),
      },
    ]);
  }

  if (hasErrorDiagnostics(validationDiagnostics)) {
    const hasValidationFailed = validationDiagnostics.some(
      (d) =>
        d.code === EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_VALIDATION_FAILED
    );
    const diagnostics = hasValidationFailed
      ? validationDiagnostics
      : [
          {
            code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_VALIDATION_FAILED,
            severity: "error" as const,
            commandId,
            message: "Command validation failed",
          },
          ...validationDiagnostics,
        ];
    return rejectedEditResult(state as TState, diagnostics);
  }

  let rawResult: EditCommandResult<TState>;
  try {
    rawResult = resolved.handler.execute(state, command, context);
  } catch (error) {
    return rejectedEditResult(state as TState, [
      {
        code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_HANDLER_EXCEPTION,
        severity: "error",
        commandId,
        message: sanitizeExceptionMessage(error),
      },
    ]);
  }

  const immutabilityError = assertDevImmutability(
    stateBefore,
    commandBefore,
    state,
    command
  );
  if (immutabilityError) {
    return rejectedEditResult(state as TState, [immutabilityError]);
  }

  if (!isValidResultShape<TState>(rawResult)) {
    return rejectedEditResult(state as TState, [
      {
        code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_RESULT_INVALID,
        severity: "error",
        commandId,
        message: "Handler returned an invalid result shape",
      },
    ]);
  }

  const status: EditCommandStatus = rawResult.status;
  if (status === "noop" || status === "rejected") {
    if (rawResult.state !== state) {
      return rejectedEditResult(state as TState, [
        {
          code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_RESULT_INVALID,
          severity: "error",
          commandId,
          message: `${status} results must return the original state reference`,
        },
      ]);
    }
  }

  const changeSet = normalizeChangeSet(rawResult.changeSet);
  const normalizedEmpty =
    !changeSet.structuralChange &&
    changeSet.noteIds.length === 0 &&
    changeSet.instrumentIds.length === 0 &&
    changeSet.staffIds.length === 0 &&
    changeSet.measureIds.length === 0 &&
    changeSet.relationIds.length === 0 &&
    changeSet.engravingMarkIds.length === 0;

  return {
    status,
    state: rawResult.state,
    changeSet: normalizedEmpty ? EMPTY_EDIT_CHANGE_SET : changeSet,
    diagnostics: [...validationDiagnostics, ...rawResult.diagnostics],
  };
}
