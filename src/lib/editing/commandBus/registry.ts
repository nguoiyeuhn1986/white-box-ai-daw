/**
 * Phase 3A.2 — Typed edit-command registry.
 *
 * Local registry instances only — no module-level mutable singleton required.
 * Registration order is deterministic (append order of successful registers).
 */

import { asEditCommandId } from "./ids";
import { EDIT_COMMAND_DIAGNOSTIC_CODES } from "./diagnostics";
import type { AnyEditCommandHandler, EditCommandHandler } from "./handler";
import type { EditCommandDiagnostic, EditCommandEnvelope } from "./types";

const REGISTRY_DATA = Symbol("EditCommandRegistryData");

type RegistryData<TState> = {
  handlers: Map<string, AnyEditCommandHandler<TState>>;
  order: string[];
};

export type EditCommandRegistry<TState> = {
  readonly [REGISTRY_DATA]: RegistryData<TState>;
};

export type RegisteredEditCommandInfo = {
  type: string;
  version: number;
};

export type RegisterEditCommandHandlerResult =
  | { ok: true }
  | { ok: false; diagnostic: EditCommandDiagnostic };

const REGISTRY_DIAGNOSTIC_COMMAND_ID = asEditCommandId("edit-command-registry");

export function editCommandHandlerKey(type: string, version: number): string {
  return `${type}@${version}`;
}

function getRegistryData<TState>(
  registry: EditCommandRegistry<TState>
): RegistryData<TState> {
  return registry[REGISTRY_DATA];
}

export function createEditCommandRegistry<TState>(): EditCommandRegistry<TState> {
  return {
    [REGISTRY_DATA]: {
      handlers: new Map(),
      order: [],
    },
  };
}

export function registerEditCommandHandler<TState>(
  registry: EditCommandRegistry<TState>,
  handler: AnyEditCommandHandler<TState>
): RegisterEditCommandHandlerResult;
export function registerEditCommandHandler<
  TState,
  TCommand extends EditCommandEnvelope<string, unknown>,
>(
  registry: EditCommandRegistry<TState>,
  handler: EditCommandHandler<TState, TCommand>
): RegisterEditCommandHandlerResult;
export function registerEditCommandHandler<TState>(
  registry: EditCommandRegistry<TState>,
  handler: AnyEditCommandHandler<TState>
): RegisterEditCommandHandlerResult {
  const key = editCommandHandlerKey(handler.type, handler.version);
  const data = getRegistryData(registry);

  if (data.handlers.has(key)) {
    return {
      ok: false,
      diagnostic: {
        code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_DUPLICATE_HANDLER,
        severity: "error",
        commandId: REGISTRY_DIAGNOSTIC_COMMAND_ID,
        message: `Handler already registered for ${key}`,
        entityIds: [handler.type, String(handler.version)],
      },
    };
  }

  data.handlers.set(key, handler);
  data.order.push(key);
  return { ok: true };
}

export type ResolveEditCommandHandlerResult<TState> =
  | { ok: true; handler: AnyEditCommandHandler<TState> }
  | {
      ok: false;
      reason: "not_found" | "unsupported_version";
      diagnostic: EditCommandDiagnostic;
    };

export function resolveEditCommandHandler<TState>(
  registry: EditCommandRegistry<TState>,
  type: string,
  version: number,
  commandId = REGISTRY_DIAGNOSTIC_COMMAND_ID
): ResolveEditCommandHandlerResult<TState> {
  const data = getRegistryData(registry);
  const exactKey = editCommandHandlerKey(type, version);
  const exact = data.handlers.get(exactKey);
  if (exact) {
    return { ok: true, handler: exact };
  }

  const sameTypeVersions: number[] = [];
  for (const key of data.order) {
    const at = key.lastIndexOf("@");
    if (at <= 0) continue;
    const registeredType = key.slice(0, at);
    const registeredVersion = Number(key.slice(at + 1));
    if (registeredType === type && Number.isFinite(registeredVersion)) {
      sameTypeVersions.push(registeredVersion);
    }
  }

  if (sameTypeVersions.length > 0) {
    return {
      ok: false,
      reason: "unsupported_version",
      diagnostic: {
        code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_VERSION_UNSUPPORTED,
        severity: "error",
        commandId,
        message: `No handler for ${type}@${version}; registered versions: ${sameTypeVersions.join(", ")}`,
        entityIds: [type, String(version)],
      },
    };
  }

  return {
    ok: false,
    reason: "not_found",
    diagnostic: {
      code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_HANDLER_NOT_FOUND,
      severity: "error",
      commandId,
      message: `No handler registered for command type "${type}"`,
      entityIds: [type, String(version)],
    },
  };
}

/**
 * Development / test introspection. Order matches successful registration order.
 */
export function listRegisteredEditCommands<TState>(
  registry: EditCommandRegistry<TState>
): readonly RegisteredEditCommandInfo[] {
  const data = getRegistryData(registry);
  return data.order.map((key) => {
    const at = key.lastIndexOf("@");
    return {
      type: key.slice(0, at),
      version: Number(key.slice(at + 1)),
    };
  });
}
