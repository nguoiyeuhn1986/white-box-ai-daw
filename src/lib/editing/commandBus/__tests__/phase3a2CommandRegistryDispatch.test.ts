/**
 * Phase 3A.2 — Typed command registry and pure dispatcher tests.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  EDIT_COMMAND_DIAGNOSTIC_CODES,
  EMPTY_EDIT_CHANGE_SET,
  FOUNDATION_TEST_HANDLER_CAPABILITIES,
  TEST_APPLY_TYPE,
  TEST_COMMAND_VERSION,
  TEST_NOOP_TYPE,
  TEST_REJECT_TYPE,
  asEditCommandId,
  asEditRevision,
  createEditCommandContext,
  createEditCommandEnvelope,
  createEditCommandRegistry,
  createEmptyFoundationTestState,
  createSequentialEditingIdFactory,
  dispatchEditCommand,
  listRegisteredEditCommands,
  registerEditCommandHandler,
  registerFoundationTestHandlers,
  resolveEditCommandHandler,
  testApplyHandler,
  testNoopHandler,
  testRejectHandler,
  type EditCommandHandler,
  type FoundationTestState,
} from "@/lib/editing/commandBus";

function freezeDeep<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.freeze(value);
    for (const child of Object.values(value as object)) {
      freezeDeep(child);
    }
  }
  return value;
}

function makeContext() {
  return createEditCommandContext({
    surface: "headless",
    currentRevision: asEditRevision(1),
    readOnly: false,
    idFactory: createSequentialEditingIdFactory({ prefix: "3a2" }),
  });
}

function makeRegistry() {
  const registry = createEditCommandRegistry<FoundationTestState>();
  registerFoundationTestHandlers(registry);
  return registry;
}

describe("Phase 3A.2 command registry and dispatcher", () => {
  it("1. registers and resolves handlers by type + version", () => {
    const registry = createEditCommandRegistry<FoundationTestState>();
    expect(registerEditCommandHandler(registry, testNoopHandler).ok).toBe(true);

    const resolved = resolveEditCommandHandler(
      registry,
      TEST_NOOP_TYPE,
      TEST_COMMAND_VERSION
    );
    expect(resolved.ok).toBe(true);
    if (resolved.ok) {
      expect(resolved.handler.type).toBe(TEST_NOOP_TYPE);
      expect(resolved.handler.version).toBe(TEST_COMMAND_VERSION);
    }
  });

  it("2. rejects duplicate handler registrations", () => {
    const registry = createEditCommandRegistry<FoundationTestState>();
    expect(registerEditCommandHandler(registry, testNoopHandler).ok).toBe(true);
    const dup = registerEditCommandHandler(registry, testNoopHandler);
    expect(dup.ok).toBe(false);
    if (!dup.ok) {
      expect(dup.diagnostic.code).toBe(
        EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_DUPLICATE_HANDLER
      );
    }
  });

  it("3. rejects unknown commands", () => {
    const registry = makeRegistry();
    const result = dispatchEditCommand({
      state: createEmptyFoundationTestState(),
      command: createEditCommandEnvelope({
        id: asEditCommandId("unknown-1"),
        type: "DOES_NOT_EXIST",
        version: 1,
        source: "system",
        payload: {},
      }),
      context: makeContext(),
      registry,
    });
    expect(result.status).toBe("rejected");
    expect(result.state).toEqual(createEmptyFoundationTestState());
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_HANDLER_NOT_FOUND
      )
    ).toBe(true);
  });

  it("4. rejects unsupported versions when type exists", () => {
    const registry = makeRegistry();
    const result = dispatchEditCommand({
      state: createEmptyFoundationTestState(),
      command: createEditCommandEnvelope({
        id: asEditCommandId("bad-ver"),
        type: TEST_NOOP_TYPE,
        version: 99,
        source: "system",
        payload: {},
      }),
      context: makeContext(),
      registry,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_VERSION_UNSUPPORTED
      )
    ).toBe(true);
  });

  it("5. runs handler validation before execution", () => {
    let executed = false;
    const registry = createEditCommandRegistry<FoundationTestState>();
    const handler: EditCommandHandler<FoundationTestState> = {
      type: "PROBE_VALIDATE",
      version: 1,
      capabilities: FOUNDATION_TEST_HANDLER_CAPABILITIES,
      validate(state, command) {
        return [
          {
            code: "PROBE_ERROR",
            severity: "error",
            commandId: command.id,
            message: `value=${state.value}`,
          },
        ];
      },
      execute(state) {
        executed = true;
        return {
          status: "applied",
          state: { value: state.value + 100, applied: state.applied },
          changeSet: EMPTY_EDIT_CHANGE_SET,
          diagnostics: [],
        };
      },
    };
    registerEditCommandHandler(registry, handler);

    const state = createEmptyFoundationTestState();
    const result = dispatchEditCommand({
      state,
      command: createEditCommandEnvelope({
        id: asEditCommandId("probe-1"),
        type: "PROBE_VALIDATE",
        version: 1,
        source: "system",
        payload: {},
      }),
      context: makeContext(),
      registry,
    });

    expect(executed).toBe(false);
    expect(result.status).toBe("rejected");
    expect(result.state).toBe(state);
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_VALIDATION_FAILED
      )
    ).toBe(true);
  });

  it("6. rejected validation does not execute (TEST_REJECT)", () => {
    const registry = makeRegistry();
    const state = createEmptyFoundationTestState();
    const result = dispatchEditCommand({
      state,
      command: createEditCommandEnvelope({
        id: asEditCommandId("reject-1"),
        type: TEST_REJECT_TYPE,
        version: TEST_COMMAND_VERSION,
        source: "system",
        payload: { reason: "blocked" },
      }),
      context: makeContext(),
      registry,
    });
    expect(result.status).toBe("rejected");
    expect(result.state).toBe(state);
    expect(result.changeSet).toBe(EMPTY_EDIT_CHANGE_SET);
    expect(
      result.diagnostics.some((d) => d.message === "blocked")
    ).toBe(true);
    expect(
      result.diagnostics.some((d) =>
        d.message?.includes("execute should not run")
      )
    ).toBe(false);
  });

  it("7. returns a no-op result (TEST_NOOP)", () => {
    const registry = makeRegistry();
    const state = createEmptyFoundationTestState();
    const result = dispatchEditCommand({
      state,
      command: createEditCommandEnvelope({
        id: asEditCommandId("noop-1"),
        type: TEST_NOOP_TYPE,
        version: TEST_COMMAND_VERSION,
        source: "system",
        payload: {},
      }),
      context: makeContext(),
      registry,
    });
    expect(result.status).toBe("noop");
    expect(result.state).toBe(state);
    expect(result.changeSet).toBe(EMPTY_EDIT_CHANGE_SET);
  });

  it("8. returns an applied result (TEST_APPLY)", () => {
    const registry = makeRegistry();
    const state = createEmptyFoundationTestState();
    const result = dispatchEditCommand({
      state,
      command: createEditCommandEnvelope({
        id: asEditCommandId("apply-1"),
        type: TEST_APPLY_TYPE,
        version: TEST_COMMAND_VERSION,
        source: "system",
        payload: { label: "alpha" },
      }),
      context: makeContext(),
      registry,
    });
    expect(result.status).toBe("applied");
    expect(result.state).not.toBe(state);
    expect(result.state.value).toBe(1);
    expect(result.state.applied).toEqual(["alpha"]);
    expect(result.changeSet.relationIds).toEqual(["test-apply:alpha"]);
  });

  it("9. converts handler exceptions into diagnostics without stacks", () => {
    const registry = createEditCommandRegistry<FoundationTestState>();
    const boom: EditCommandHandler<FoundationTestState> = {
      type: "BOOM",
      version: 1,
      capabilities: FOUNDATION_TEST_HANDLER_CAPABILITIES,
      validate() {
        return [];
      },
      execute() {
        const err = new Error("kaboom");
        err.stack = "Error: kaboom\n    at secret.ts:1:1";
        throw err;
      },
    };
    registerEditCommandHandler(registry, boom);

    const result = dispatchEditCommand({
      state: createEmptyFoundationTestState(),
      command: createEditCommandEnvelope({
        id: asEditCommandId("boom-1"),
        type: "BOOM",
        version: 1,
        source: "system",
        payload: {},
      }),
      context: makeContext(),
      registry,
    });

    expect(result.status).toBe("rejected");
    const diag = result.diagnostics.find(
      (d) =>
        d.code === EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_HANDLER_EXCEPTION
    );
    expect(diag?.message).toBe("kaboom");
    expect(diag?.message).not.toMatch(/secret\.ts/);
    expect(JSON.stringify(result.diagnostics)).not.toMatch(/secret\.ts/);
  });

  it("10. keeps input state immutable across dispatch", () => {
    const registry = makeRegistry();
    const state = freezeDeep(createEmptyFoundationTestState());
    const before = JSON.stringify(state);

    dispatchEditCommand({
      state,
      command: createEditCommandEnvelope({
        id: asEditCommandId("imm-state"),
        type: TEST_APPLY_TYPE,
        version: TEST_COMMAND_VERSION,
        source: "system",
        payload: { label: "x" },
      }),
      context: makeContext(),
      registry,
    });

    expect(JSON.stringify(state)).toBe(before);
    expect(() => {
      (state as { value: number }).value = 99;
    }).toThrow();
  });

  it("11. keeps the command envelope immutable across dispatch", () => {
    const registry = makeRegistry();
    const command = freezeDeep(
      createEditCommandEnvelope({
        id: asEditCommandId("imm-cmd"),
        type: TEST_APPLY_TYPE,
        version: TEST_COMMAND_VERSION,
        source: "system" as const,
        payload: { label: "frozen" },
      })
    );
    const before = JSON.stringify(command);

    dispatchEditCommand({
      state: createEmptyFoundationTestState(),
      command,
      context: makeContext(),
      registry,
    });

    expect(JSON.stringify(command)).toBe(before);
    expect(() => {
      (command.payload as { label: string }).label = "mutated";
    }).toThrow();
  });

  it("12. registry registration order is deterministic", () => {
    const a = createEditCommandRegistry<FoundationTestState>();
    const b = createEditCommandRegistry<FoundationTestState>();
    registerEditCommandHandler(a, testRejectHandler);
    registerEditCommandHandler(a, testApplyHandler);
    registerEditCommandHandler(a, testNoopHandler);
    registerEditCommandHandler(b, testRejectHandler);
    registerEditCommandHandler(b, testApplyHandler);
    registerEditCommandHandler(b, testNoopHandler);
    expect(listRegisteredEditCommands(a)).toEqual(
      listRegisteredEditCommands(b)
    );
    expect(listRegisteredEditCommands(a)).toEqual([
      { type: TEST_REJECT_TYPE, version: 1 },
      { type: TEST_APPLY_TYPE, version: 1 },
      { type: TEST_NOOP_TYPE, version: 1 },
    ]);
  });

  it("13. normalizes empty ChangeSet to the canonical empty instance", () => {
    const registry = createEditCommandRegistry<FoundationTestState>();
    const handler: EditCommandHandler<FoundationTestState> = {
      type: "EMPTY_CS",
      version: 1,
      capabilities: FOUNDATION_TEST_HANDLER_CAPABILITIES,
      validate() {
        return [];
      },
      execute(state) {
        return {
          status: "noop",
          state,
          changeSet: {
            noteIds: [],
            instrumentIds: [],
            staffIds: [],
            measureIds: [],
            relationIds: [],
            engravingMarkIds: [],
            structuralChange: false,
          },
          diagnostics: [],
        };
      },
    };
    registerEditCommandHandler(registry, handler);

    const state = createEmptyFoundationTestState();
    const result = dispatchEditCommand({
      state,
      command: createEditCommandEnvelope({
        id: asEditCommandId("empty-cs"),
        type: "EMPTY_CS",
        version: 1,
        source: "system",
        payload: {},
      }),
      context: makeContext(),
      registry,
    });

    expect(result.status).toBe("noop");
    expect(result.changeSet).toBe(EMPTY_EDIT_CHANGE_SET);
  });

  it("14. commandBus modules have no store or rendering dependencies", () => {
    const dir = join(process.cwd(), "src/lib/editing/commandBus");
    const files = readdirSync(dir).filter(
      (name) => name.endsWith(".ts") && !name.includes(".test.")
    );
    const stripComments = (source: string) =>
      source
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|[^:])\/\/.*$/gm, "$1");
    const forbidden =
      /\b(window|HTMLElement|VexFlow|vexflow|useMusicStore|zustand)\b/;

    for (const name of files) {
      // Phase 3A.7 store/history bridge — not a pure registry module.
      if (name.startsWith("currentPartPilotAdapter")) continue;

      const source = stripComments(readFileSync(join(dir, name), "utf8"));
      expect(source, name).not.toMatch(forbidden);
      expect(source, name).not.toMatch(/from ["']react["']/);
      expect(source, name).not.toMatch(/from ["']@\/store\//);
      expect(source, name).not.toMatch(/from ["']@\/components\//);
      expect(source, name).not.toMatch(/from ["']@\/lib\/engraving\//);
    }
  });
});
