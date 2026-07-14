/**
 * Phase 3A.3 — Atomic editing transactions and ChangeSet merge tests.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asStaffId,
} from "@/types/orchestralScore";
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
  asEditTransactionId,
  createEditChangeSet,
  createEditCommandContext,
  createEditCommandEnvelope,
  createEditCommandRegistry,
  createEditTransaction,
  createEmptyFoundationTestState,
  createSequentialEditingIdFactory,
  dispatchEditTransaction,
  getEditTransactionDepthForTests,
  mergeEditChangeSets,
  normalizeEditChangeSet,
  registerEditCommandHandler,
  registerFoundationTestHandlers,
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
    idFactory: createSequentialEditingIdFactory({ prefix: "3a3" }),
  });
}

function makeRegistry() {
  const registry = createEditCommandRegistry<FoundationTestState>();
  registerFoundationTestHandlers(registry);
  return registry;
}

function applyCmd(id: string, label: string) {
  return createEditCommandEnvelope({
    id: asEditCommandId(id),
    type: TEST_APPLY_TYPE,
    version: TEST_COMMAND_VERSION,
    source: "system",
    payload: { label },
  });
}

function noopCmd(id: string) {
  return createEditCommandEnvelope({
    id: asEditCommandId(id),
    type: TEST_NOOP_TYPE,
    version: TEST_COMMAND_VERSION,
    source: "system",
    payload: {},
  });
}

function rejectCmd(id: string, reason?: string) {
  return createEditCommandEnvelope({
    id: asEditCommandId(id),
    type: TEST_REJECT_TYPE,
    version: TEST_COMMAND_VERSION,
    source: "system",
    payload: reason ? { reason } : {},
  });
}

describe("Phase 3A.3 atomic editing transactions", () => {
  it("1. two commands apply in order", () => {
    const registry = makeRegistry();
    const state = createEmptyFoundationTestState();
    const tx = createEditTransaction({
      id: asEditTransactionId("tx-1"),
      commands: [applyCmd("c1", "first"), applyCmd("c2", "second")],
    });

    const result = dispatchEditTransaction({
      state,
      transaction: tx,
      context: makeContext(),
      registry,
    });

    expect(result.status).toBe("applied");
    expect(result.state.value).toBe(2);
    expect(result.state.applied).toEqual(["first", "second"]);
    expect(result.appliedCommandIds).toEqual([
      asEditCommandId("c1"),
      asEditCommandId("c2"),
    ]);
    expect(result.semanticStateChanged).toBe(true);
  });

  it("2. second command sees first command state", () => {
    const registry = makeRegistry();
    const result = dispatchEditTransaction({
      state: createEmptyFoundationTestState(),
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-2"),
        commands: [applyCmd("a", "A"), applyCmd("b", "B")],
      }),
      context: makeContext(),
      registry,
    });

    expect(result.state.applied[0]).toBe("A");
    expect(result.state.applied[1]).toBe("B");
    expect(result.state.value).toBe(2);
  });

  it("3. rejected command rolls back entire transaction", () => {
    const registry = makeRegistry();
    const state = createEmptyFoundationTestState();
    const result = dispatchEditTransaction({
      state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-3"),
        commands: [
          applyCmd("ok", "keep"),
          rejectCmd("bad", "nope"),
          applyCmd("later", "never"),
        ],
      }),
      context: makeContext(),
      registry,
    });

    expect(result.status).toBe("rejected");
    expect(result.state).toBe(state);
    expect(result.state.value).toBe(0);
    expect(result.appliedCommandIds).toEqual([]);
    expect(result.changeSet).toBe(EMPTY_EDIT_CHANGE_SET);
    expect(result.semanticStateChanged).toBe(false);
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_TRANSACTION_REJECTED
      )
    ).toBe(true);
  });

  it("4. exception rolls back entire transaction", () => {
    const registry = makeRegistry();
    const boom: EditCommandHandler<FoundationTestState> = {
      type: "BOOM_TX",
      version: 1,
      capabilities: FOUNDATION_TEST_HANDLER_CAPABILITIES,
      validate() {
        return [];
      },
      execute() {
        throw new Error("explode");
      },
    };
    registerEditCommandHandler(registry, boom);

    const state = createEmptyFoundationTestState();
    const result = dispatchEditTransaction({
      state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-4"),
        commands: [
          applyCmd("before", "x"),
          createEditCommandEnvelope({
            id: asEditCommandId("boom"),
            type: "BOOM_TX",
            version: 1,
            source: "system",
            payload: {},
          }),
        ],
      }),
      context: makeContext(),
      registry,
    });

    expect(result.status).toBe("rejected");
    expect(result.state).toBe(state);
    expect(result.changeSet).toBe(EMPTY_EDIT_CHANGE_SET);
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_HANDLER_EXCEPTION
      )
    ).toBe(true);
  });

  it("5. all no-op transaction returns noop", () => {
    const registry = makeRegistry();
    const state = createEmptyFoundationTestState();
    const result = dispatchEditTransaction({
      state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-5"),
        commands: [noopCmd("n1"), noopCmd("n2")],
      }),
      context: makeContext(),
      registry,
    });

    expect(result.status).toBe("noop");
    expect(result.state).toBe(state);
    expect(result.appliedCommandIds).toEqual([]);
    expect(result.changeSet).toBe(EMPTY_EDIT_CHANGE_SET);
    expect(result.semanticStateChanged).toBe(false);
  });

  it("6. applied + no-op transaction is applied", () => {
    const registry = makeRegistry();
    const result = dispatchEditTransaction({
      state: createEmptyFoundationTestState(),
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-6"),
        commands: [applyCmd("a1", "only"), noopCmd("n1")],
      }),
      context: makeContext(),
      registry,
    });

    expect(result.status).toBe("applied");
    expect(result.state.value).toBe(1);
    expect(result.appliedCommandIds).toEqual([asEditCommandId("a1")]);
    expect(result.semanticStateChanged).toBe(true);
  });

  it("7. empty transaction is rejected", () => {
    const registry = makeRegistry();
    const state = createEmptyFoundationTestState();
    const result = dispatchEditTransaction({
      state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-empty"),
        commands: [],
      }),
      context: makeContext(),
      registry,
    });

    expect(result.status).toBe("rejected");
    expect(result.state).toBe(state);
    expect(
      result.diagnostics.some(
        (d) => d.code === EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_TRANSACTION_EMPTY
      )
    ).toBe(true);
  });

  it("8. duplicate command IDs are rejected", () => {
    const registry = makeRegistry();
    const state = createEmptyFoundationTestState();
    const result = dispatchEditTransaction({
      state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-dup"),
        commands: [applyCmd("same", "a"), applyCmd("same", "b")],
      }),
      context: makeContext(),
      registry,
    });

    expect(result.status).toBe("rejected");
    expect(result.state).toBe(state);
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_TRANSACTION_DUPLICATE_COMMAND_ID
      )
    ).toBe(true);
  });

  it("9. ChangeSet merge and deduplication", () => {
    const a = createEditChangeSet({
      noteIds: [asNoteId("n2"), asNoteId("n1"), asNoteId("n1")],
      relationIds: ["r-b", "", "r-a", "r-a"],
      structuralChange: false,
    });
    const b = createEditChangeSet({
      noteIds: [asNoteId("n1"), asNoteId("n3")],
      instrumentIds: [asInstrumentId("piano")],
      structuralChange: true,
    });

    const merged = mergeEditChangeSets(a, b);
    expect(merged.noteIds).toEqual([
      asNoteId("n1"),
      asNoteId("n2"),
      asNoteId("n3"),
    ]);
    expect(merged.relationIds).toEqual(["r-a", "r-b"]);
    expect(merged.instrumentIds).toEqual([asInstrumentId("piano")]);
    expect(merged.structuralChange).toBe(true);
  });

  it("10. deterministic ID ordering from normalizeEditChangeSet", () => {
    const normalized = normalizeEditChangeSet({
      noteIds: [asNoteId("z"), asNoteId("a"), asNoteId("m")],
      staffIds: [asStaffId("s2"), asStaffId("s1")],
      measureIds: [asMeasureId("m10"), asMeasureId("m2")],
      engravingMarkIds: ["mark-b", "mark-a", "  ", ""],
    });

    expect(normalized.noteIds).toEqual([
      asNoteId("a"),
      asNoteId("m"),
      asNoteId("z"),
    ]);
    expect(normalized.staffIds).toEqual([asStaffId("s1"), asStaffId("s2")]);
    expect(normalized.measureIds).toEqual([
      asMeasureId("m10"),
      asMeasureId("m2"),
    ]);
    expect(normalized.engravingMarkIds).toEqual(["mark-a", "mark-b"]);
    expect(normalizeEditChangeSet({})).toBe(EMPTY_EDIT_CHANGE_SET);
  });

  it("11. original state remains unchanged after rollback", () => {
    const registry = makeRegistry();
    const state = freezeDeep(createEmptyFoundationTestState());
    const before = JSON.stringify(state);

    dispatchEditTransaction({
      state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-11"),
        commands: [applyCmd("x", "tmp"), rejectCmd("y")],
      }),
      context: makeContext(),
      registry,
    });

    expect(JSON.stringify(state)).toBe(before);
    expect(state.value).toBe(0);
  });

  it("12. one transaction produces one semantic result", () => {
    const registry = makeRegistry();
    const result = dispatchEditTransaction({
      state: createEmptyFoundationTestState(),
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-12"),
        label: "batch",
        commands: [applyCmd("p1", "p1"), applyCmd("p2", "p2")],
      }),
      context: makeContext(),
      registry,
    });

    expect(result.status).toBe("applied");
    expect(result.semanticStateChanged).toBe(true);
    expect(result.changeSet).toEqual(
      mergeEditChangeSets(
        createEditChangeSet({ relationIds: ["test-apply:p1"] }),
        createEditChangeSet({ relationIds: ["test-apply:p2"] })
      )
    );
    expect(result.changeSet.relationIds).toEqual([
      "test-apply:p1",
      "test-apply:p2",
    ]);
  });

  it("13. nested transactions are rejected", () => {
    const registry = createEditCommandRegistry<FoundationTestState>();
    registerFoundationTestHandlers(registry);

    const nestedCaller: EditCommandHandler<FoundationTestState> = {
      type: "NESTED_TX",
      version: 1,
      capabilities: FOUNDATION_TEST_HANDLER_CAPABILITIES,
      validate() {
        return [];
      },
      execute(state, _command, context) {
        const nested = dispatchEditTransaction({
          state,
          transaction: createEditTransaction({
            id: asEditTransactionId("inner"),
            commands: [noopCmd("inner-noop")],
          }),
          context,
          registry,
        });
        expect(nested.status).toBe("rejected");
        expect(
          nested.diagnostics.some(
            (d) =>
              d.code ===
              EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_TRANSACTION_NESTED_UNSUPPORTED
          )
        ).toBe(true);
        return {
          status: "applied",
          state: {
            value: state.value + 1,
            applied: [...state.applied, "nested-caller"],
          },
          changeSet: EMPTY_EDIT_CHANGE_SET,
          diagnostics: [],
        };
      },
    };
    registerEditCommandHandler(registry, nestedCaller);

    expect(getEditTransactionDepthForTests()).toBe(0);

    const outer = dispatchEditTransaction({
      state: createEmptyFoundationTestState(),
      transaction: createEditTransaction({
        id: asEditTransactionId("outer"),
        commands: [
          createEditCommandEnvelope({
            id: asEditCommandId("nest"),
            type: "NESTED_TX",
            version: 1,
            source: "system",
            payload: {},
          }),
        ],
      }),
      context: makeContext(),
      registry,
    });

    expect(outer.status).toBe("applied");
    expect(getEditTransactionDepthForTests()).toBe(0);
  });

  it("14. no external side effects in transaction modules", () => {
    const dir = join(process.cwd(), "src/lib/editing/commandBus");
    const files = readdirSync(dir).filter(
      (name) => name.endsWith(".ts") && !name.includes(".test.")
    );
    const stripComments = (source: string) =>
      source
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|[^:])\/\/.*$/gm, "$1");
    const forbidden =
      /\b(window|HTMLElement|VexFlow|vexflow|useMusicStore|zustand|localStorage|fetch\()\b/;

    for (const name of files) {
      // Pilot adapter is the intentional store/history boundary for Phase 3A.7.
      if (name.startsWith("currentPartPilotAdapter")) continue;

      const source = stripComments(readFileSync(join(dir, name), "utf8"));
      expect(source, name).not.toMatch(forbidden);
      expect(source, name).not.toMatch(/from ["']react["']/);
      expect(source, name).not.toMatch(/from ["']@\/store\//);
      expect(source, name).not.toMatch(/from ["']@\/components\//);
      expect(source, name).not.toMatch(/from ["']@\/lib\/engraving\//);
      if (!name.startsWith("currentPartPilot")) {
        expect(source, name).not.toMatch(/pushHistory|undoNotation|redoNotation/);
      }
    }
  });
});
