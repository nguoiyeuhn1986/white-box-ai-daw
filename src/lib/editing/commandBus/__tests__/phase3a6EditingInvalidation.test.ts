/**
 * Phase 3A.6 — Editing ChangeSets, domain events, and invalidation.
 */
import { describe, expect, it, beforeEach } from "vitest";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asStaffId,
  asSystemId,
} from "@/types/orchestralScore";
import {
  EDIT_COMMAND_DIAGNOSTIC_CODES,
  EMPTY_EDIT_CHANGE_SET,
  EMPTY_EDIT_INVALIDATION_PLAN,
  HISTORY_APPLY_TYPE,
  HISTORY_COMMAND_VERSION,
  HISTORY_NOOP_TYPE,
  HISTORY_REJECT_TYPE,
  asEditCommandId,
  asEditRevision,
  asEditTransactionId,
  assertAppliedChangeSetCompleteness,
  createEditChangeSet,
  createEditCommandContext,
  createEditCommandEnvelope,
  createEditCommandRegistry,
  createEditTransaction,
  createEmptyCommandBusHistoryState,
  createInMemoryEditHistoryAdapter,
  createInMemoryEditSideEffectAdapter,
  createInMemoryEditSideEffectState,
  createSequentialEditingIdFactory,
  deriveEditInvalidationPlan,
  executeEditHistoryRedoWithEffects,
  executeEditHistoryUndoWithEffects,
  executeEditTransactionWithHistory,
  publishAppliedEditEffects,
  publishCurrentPartOpenEffects,
  registerHistoryTestHandlers,
  type CommandBusHistoryState,
  type EditHistoryAdapter,
  type EditSystemMapping,
  type InMemoryEditSideEffectState,
} from "@/lib/editing/commandBus";

const SYS_A = asSystemId("sys-a");
const SYS_B = asSystemId("sys-b");
const SYS_C = asSystemId("sys-c");
const M1 = asMeasureId("m1");
const M2 = asMeasureId("m2");
const M3 = asMeasureId("m3");
const NOTE_1 = asNoteId("n1");
const STAFF_1 = asStaffId("staff-1");
const INST_1 = asInstrumentId("inst-1");

function reliableMapping(
  overrides: Partial<EditSystemMapping> = {}
): EditSystemMapping {
  return {
    reliable: true,
    allSystemIds: [SYS_A, SYS_B, SYS_C],
    measureByNoteId: {
      n1: M1,
      n2: M2,
    },
    systemsByMeasureId: {
      m1: [SYS_A],
      m2: [SYS_B],
      m3: [SYS_B, SYS_C],
    },
    systemsByStaffId: {
      "staff-1": [SYS_A],
      "staff-2": [SYS_B],
      // historyApplyHandler default staff for applied notes
      "staff-upper": [SYS_A],
    },
    systemsByInstrumentId: {
      "inst-1": [SYS_A],
    },
    relationSpans: {
      "rel-span": {
        measureIds: [M1, M2, M3],
        systemIds: [SYS_A, SYS_B, SYS_C],
      },
    },
    ...overrides,
  };
}

function makeContext(revision: number) {
  return createEditCommandContext({
    surface: "headless",
    currentRevision: asEditRevision(revision),
    readOnly: false,
    idFactory: createSequentialEditingIdFactory({ prefix: "3a6" }),
  });
}

function makeRegistry() {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerHistoryTestHandlers(registry);
  return registry;
}

function applyCmd(id: string, noteId: string) {
  return createEditCommandEnvelope({
    id: asEditCommandId(id),
    type: HISTORY_APPLY_TYPE,
    version: HISTORY_COMMAND_VERSION,
    source: "currentPart" as const,
    payload: { noteId, label: noteId },
  });
}

function noopCmd(id: string) {
  return createEditCommandEnvelope({
    id: asEditCommandId(id),
    type: HISTORY_NOOP_TYPE,
    version: HISTORY_COMMAND_VERSION,
    source: "system" as const,
    payload: {},
  });
}

function rejectCmd(id: string) {
  return createEditCommandEnvelope({
    id: asEditCommandId(id),
    type: HISTORY_REJECT_TYPE,
    version: HISTORY_COMMAND_VERSION,
    source: "system" as const,
    payload: { reason: "blocked" },
  });
}

describe("Phase 3A.6 ChangeSets / domain events / invalidation", () => {
  let adapter: EditHistoryAdapter;
  let state: CommandBusHistoryState;
  let fxState: InMemoryEditSideEffectState;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
    state = createEmptyCommandBusHistoryState(asEditRevision(0));
    fxState = createInMemoryEditSideEffectState([
      String(SYS_A),
      String(SYS_B),
      String(SYS_C),
    ]);
  });

  it("1. note edit invalidates containing system", () => {
    const plan = deriveEditInvalidationPlan({
      changeSet: createEditChangeSet({ noteIds: [NOTE_1] }),
      systemMapping: reliableMapping(),
    });
    expect(plan.invalidateAllSystems).toBe(false);
    expect(plan.affectedSystemIds).toEqual([SYS_A]);
    expect(plan.affectedMeasureIds).toEqual([M1]);
  });

  it("2. staff move invalidates containing system", () => {
    const plan = deriveEditInvalidationPlan({
      changeSet: createEditChangeSet({ staffIds: [STAFF_1] }),
      systemMapping: reliableMapping(),
    });
    expect(plan.invalidateAllSystems).toBe(false);
    expect(plan.affectedSystemIds).toEqual([SYS_A]);
    expect(plan.affectedStaffIds).toEqual([STAFF_1]);
  });

  it("3. voice assignment invalidates containing system", () => {
    // Voice reassignment is expressed via affected note identity in the ChangeSet.
    const plan = deriveEditInvalidationPlan({
      changeSet: createEditChangeSet({ noteIds: [NOTE_1], staffIds: [STAFF_1] }),
      systemMapping: reliableMapping(),
    });
    expect(plan.invalidateAllSystems).toBe(false);
    expect(plan.affectedSystemIds).toEqual([SYS_A]);
  });

  it("4. relation span invalidates multiple systems", () => {
    const plan = deriveEditInvalidationPlan({
      changeSet: createEditChangeSet({
        relationIds: ["rel-span"],
        measureIds: [M1, M2, M3],
      }),
      systemMapping: reliableMapping(),
    });
    expect(plan.invalidateAllSystems).toBe(false);
    expect(plan.affectedSystemIds).toEqual([SYS_A, SYS_B, SYS_C]);
  });

  it("5. structural change invalidates topology", () => {
    const plan = deriveEditInvalidationPlan({
      changeSet: createEditChangeSet({
        instrumentIds: [INST_1],
        structuralChange: true,
      }),
      systemMapping: reliableMapping(),
    });
    expect(plan.invalidateTopology).toBe(true);
    expect(plan.invalidateAllSystems).toBe(true);
    expect(plan.affectedSystemIds).toEqual([SYS_A, SYS_B, SYS_C]);
  });

  it("6. unknown mapping falls back conservatively", () => {
    const plan = deriveEditInvalidationPlan({
      changeSet: createEditChangeSet({ noteIds: [asNoteId("unknown-note")] }),
      systemMapping: reliableMapping(),
    });
    expect(plan.invalidateAllSystems).toBe(true);
    expect(plan.affectedSystemIds).toEqual([SYS_A, SYS_B, SYS_C]);
  });

  it("7. empty ChangeSet produces no invalidation", () => {
    const plan = deriveEditInvalidationPlan({
      changeSet: EMPTY_EDIT_CHANGE_SET,
      systemMapping: reliableMapping(),
    });
    expect(plan).toBe(EMPTY_EDIT_INVALIDATION_PLAN);
    expect(plan.affectedSystemIds).toHaveLength(0);
    expect(plan.invalidateAllSystems).toBe(false);
  });

  it("8. rejected command produces no invalidation", () => {
    const sideEffects = createInMemoryEditSideEffectAdapter(fxState);
    const result = executeEditTransactionWithHistory({
      currentState: state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-reject"),
        commands: [rejectCmd("c-reject")],
      }),
      context: makeContext(0),
      registry: makeRegistry(),
      historyAdapter: adapter,
      sideEffects,
      systemMapping: reliableMapping(),
    });

    expect(result.status).toBe("rejected");
    expect(result.invalidationPlan).toBe(EMPTY_EDIT_INVALIDATION_PLAN);
    expect(fxState.invalidationPlans).toHaveLength(0);
    expect(fxState.cachedSystemIds.size).toBe(3);
    expect(result.domainEvents).toHaveLength(1);
    expect(result.domainEvents[0]?.type).toBe("EDIT_TRANSACTION_REJECTED");
  });

  it("9. no-op produces no invalidation", () => {
    const sideEffects = createInMemoryEditSideEffectAdapter(fxState);
    const result = executeEditTransactionWithHistory({
      currentState: state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-noop"),
        commands: [noopCmd("c-noop")],
      }),
      context: makeContext(0),
      registry: makeRegistry(),
      historyAdapter: adapter,
      sideEffects,
      systemMapping: reliableMapping(),
    });

    expect(result.status).toBe("noop");
    expect(result.invalidationPlan).toBe(EMPTY_EDIT_INVALIDATION_PLAN);
    expect(fxState.invalidationPlans).toHaveLength(0);
    expect(fxState.events).toHaveLength(0);
    expect(fxState.cachedSystemIds.size).toBe(3);
  });

  it("10. undo and redo invalidate equivalent systems", () => {
    const mapping = reliableMapping({
      measureByNoteId: { n1: M1 },
    });
    const sideEffects = createInMemoryEditSideEffectAdapter(fxState);

    const applied = executeEditTransactionWithHistory({
      currentState: state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-hist"),
        commands: [applyCmd("c1", "n1")],
      }),
      context: makeContext(0),
      registry: makeRegistry(),
      historyAdapter: adapter,
      sideEffects,
      systemMapping: mapping,
    });
    expect(applied.status).toBe("applied");
    const applyPlan = applied.invalidationPlan;
    expect(applyPlan.affectedSystemIds).toEqual([SYS_A]);
    expect(fxState.cachedSystemIds.has(String(SYS_A))).toBe(false);
    expect(fxState.cachedSystemIds.has(String(SYS_B))).toBe(true);

    // Restore cache to prove undo clears the same system again.
    fxState.cachedSystemIds.add(String(SYS_A));
    fxState.cachedSystemIds.add(String(SYS_B));
    fxState.cachedSystemIds.add(String(SYS_C));

    const undone = executeEditHistoryUndoWithEffects({
      currentState: applied.state,
      historyAdapter: adapter,
      sideEffects,
      systemMapping: mapping,
    });
    expect(undone.ok).toBe(true);
    expect(undone.effects?.invalidationPlan.affectedSystemIds).toEqual(
      applyPlan.affectedSystemIds
    );
    expect(undone.effects?.events[0]?.type).toBe("EDIT_HISTORY_UNDO");
    expect(fxState.cachedSystemIds.has(String(SYS_A))).toBe(false);
    expect(fxState.cachedSystemIds.has(String(SYS_B))).toBe(true);

    fxState.cachedSystemIds.add(String(SYS_A));

    const redone = executeEditHistoryRedoWithEffects({
      currentState: undone.state,
      historyAdapter: adapter,
      sideEffects,
      systemMapping: mapping,
    });
    expect(redone.ok).toBe(true);
    expect(redone.effects?.invalidationPlan.affectedSystemIds).toEqual(
      applyPlan.affectedSystemIds
    );
    expect(redone.effects?.events[0]?.type).toBe("EDIT_HISTORY_REDO");
    expect(fxState.cachedSystemIds.has(String(SYS_A))).toBe(false);
    expect(fxState.cachedSystemIds.has(String(SYS_B))).toBe(true);
  });

  it("11. Current Part open does not clear cache", () => {
    const result = publishCurrentPartOpenEffects();
    expect(result.invalidationPlan).toBe(EMPTY_EDIT_INVALIDATION_PLAN);
    expect(result.events).toHaveLength(0);
    expect(fxState.cachedSystemIds.size).toBe(3);
  });

  it("12. unrelated systems remain reusable", () => {
    const sideEffects = createInMemoryEditSideEffectAdapter(fxState);
    const result = executeEditTransactionWithHistory({
      currentState: state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-precise"),
        commands: [applyCmd("c1", "n1")],
      }),
      context: makeContext(0),
      registry: makeRegistry(),
      historyAdapter: adapter,
      sideEffects,
      systemMapping: reliableMapping({
        measureByNoteId: { n1: M1 },
      }),
    });

    expect(result.status).toBe("applied");
    expect(result.invalidationPlan.affectedSystemIds).toEqual([SYS_A]);
    expect(fxState.cachedSystemIds.has(String(SYS_A))).toBe(false);
    expect(fxState.cachedSystemIds.has(String(SYS_B))).toBe(true);
    expect(fxState.cachedSystemIds.has(String(SYS_C))).toBe(true);
  });

  it("13. event emitted only after committed mutation", () => {
    let failOnce = true;
    const failingAdapter = createInMemoryEditHistoryAdapter({
      failNextCommit: () => {
        if (failOnce) {
          failOnce = false;
          return true;
        }
        return false;
      },
    });
    const sideEffects = createInMemoryEditSideEffectAdapter(fxState);

    const failed = executeEditTransactionWithHistory({
      currentState: state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-fail-commit"),
        commands: [applyCmd("c1", "n1")],
      }),
      context: makeContext(0),
      registry: makeRegistry(),
      historyAdapter: failingAdapter,
      sideEffects,
      systemMapping: reliableMapping(),
    });

    expect(failed.status).toBe("rejected");
    expect(
      fxState.events.some((e) => e.type === "EDIT_TRANSACTION_APPLIED")
    ).toBe(false);
    expect(fxState.invalidationPlans).toHaveLength(0);
    // Rejection after failed commit still publishes REJECTED (no mutation kept).
    expect(failed.domainEvents.some((e) => e.type === "EDIT_TRANSACTION_REJECTED")).toBe(
      true
    );

    const committed = executeEditTransactionWithHistory({
      currentState: state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-ok-commit"),
        commands: [applyCmd("c2", "n2")],
      }),
      context: makeContext(0),
      registry: makeRegistry(),
      historyAdapter: failingAdapter,
      sideEffects,
      systemMapping: reliableMapping({
        measureByNoteId: { n2: M2 },
      }),
    });

    expect(committed.status).toBe("applied");
    expect(committed.domainEvents[0]?.type).toBe("EDIT_TRANSACTION_APPLIED");
    expect(fxState.renderRevisions).toContain(asEditRevision(1));
  });

  it("14. applied mutation with empty ChangeSet produces diagnostic", () => {
    const sideEffects = createInMemoryEditSideEffectAdapter(fxState);
    const before = createEmptyCommandBusHistoryState(asEditRevision(0));
    const after = createEmptyCommandBusHistoryState(asEditRevision(1));

    const diagnostics = assertAppliedChangeSetCompleteness({
      changeSet: EMPTY_EDIT_CHANGE_SET,
      beforeState: before,
      afterState: after,
    });
    expect(diagnostics[0]?.code).toBe(
      EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_CHANGESET_EMPTY_AFTER_APPLY
    );

    const effects = publishAppliedEditEffects({
      sideEffects,
      transactionId: asEditTransactionId("tx-empty-cs"),
      revision: asEditRevision(1),
      changeSet: EMPTY_EDIT_CHANGE_SET,
      beforeState: before,
      afterState: after,
      systemMapping: reliableMapping(),
    });

    expect(effects.diagnostics.some((d) => d.code === "EDIT_CHANGESET_EMPTY_AFTER_APPLY")).toBe(
      true
    );
    expect(fxState.diagnostics.some((d) => d.code === "EDIT_CHANGESET_EMPTY_AFTER_APPLY")).toBe(
      true
    );
    // Fail safe: escalate to full invalidation rather than leaving stale cache.
    expect(effects.invalidationPlan.invalidateAllSystems).toBe(true);
    expect(fxState.cachedSystemIds.size).toBe(0);
  });
});
