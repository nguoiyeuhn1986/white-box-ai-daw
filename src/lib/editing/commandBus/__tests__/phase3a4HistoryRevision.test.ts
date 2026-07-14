/**
 * Phase 3A.4 — Command bus history, revision, and undo/redo integration tests.
 */
import { describe, expect, it, beforeEach } from "vitest";
import {
  EDIT_COMMAND_DIAGNOSTIC_CODES,
  HISTORY_APPLY_TYPE,
  HISTORY_COMMAND_VERSION,
  HISTORY_NOOP_TYPE,
  HISTORY_REJECT_TYPE,
  asEditCommandId,
  asEditRevision,
  asEditTransactionId,
  createEditCommandContext,
  createEditCommandEnvelope,
  createEditCommandRegistry,
  createEditTransaction,
  createEmptyCommandBusHistoryState,
  createInMemoryEditHistoryAdapter,
  createSequentialEditingIdFactory,
  executeEditTransactionWithHistory,
  historyHeuristicCounters,
  registerHistoryTestHandlers,
  toNotationHistorySnapshot,
  type CommandBusHistoryState,
  type EditHistoryAdapter,
} from "@/lib/editing/commandBus";

function makeContext(revision: number) {
  return createEditCommandContext({
    surface: "headless",
    currentRevision: asEditRevision(revision),
    readOnly: false,
    idFactory: createSequentialEditingIdFactory({ prefix: "3a4" }),
  });
}

function makeRegistry() {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerHistoryTestHandlers(registry);
  return registry;
}

function applyCmd(id: string, noteId: string, label?: string) {
  return createEditCommandEnvelope({
    id: asEditCommandId(id),
    type: HISTORY_APPLY_TYPE,
    version: HISTORY_COMMAND_VERSION,
    source: "currentPart" as const,
    payload: { noteId, label: label ?? noteId },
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

describe("Phase 3A.4 history / revision / undo-redo", () => {
  let adapter: EditHistoryAdapter;
  let state: CommandBusHistoryState;

  beforeEach(() => {
    historyHeuristicCounters.reset();
    adapter = createInMemoryEditHistoryAdapter();
    state = createEmptyCommandBusHistoryState(asEditRevision(0));
  });

  it("1. applied transaction creates one history entry", () => {
    const result = executeEditTransactionWithHistory({
      currentState: state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-1"),
        commands: [applyCmd("c1", "n1")],
      }),
      context: makeContext(0),
      registry: makeRegistry(),
      historyAdapter: adapter,
    });

    expect(result.status).toBe("applied");
    expect(result.historyEntryCreated).toBe(true);
    expect(adapter.getPastLength()).toBe(1);
    expect(adapter.getEntries()).toHaveLength(1);
    expect(result.appliedRecord?.transactionId).toBe(
      asEditTransactionId("tx-1")
    );
  });

  it("2. applied transaction increments revision once", () => {
    const result = executeEditTransactionWithHistory({
      currentState: state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-2"),
        commands: [applyCmd("c1", "n1")],
      }),
      context: makeContext(0),
      registry: makeRegistry(),
      historyAdapter: adapter,
    });

    expect(result.revisionIncremented).toBe(true);
    expect(result.state.editRevision).toBe(asEditRevision(1));
    expect(result.appliedRecord?.beforeRevision).toBe(asEditRevision(0));
    expect(result.appliedRecord?.afterRevision).toBe(asEditRevision(1));
  });

  it("3. multi-command transaction increments revision once", () => {
    const result = executeEditTransactionWithHistory({
      currentState: state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-3"),
        commands: [applyCmd("c1", "n1", "a"), applyCmd("c2", "n2", "b")],
      }),
      context: makeContext(0),
      registry: makeRegistry(),
      historyAdapter: adapter,
    });

    expect(result.status).toBe("applied");
    expect(result.state.editRevision).toBe(asEditRevision(1));
    expect(result.revisionIncremented).toBe(true);
    expect(adapter.getPastLength()).toBe(1);
    expect(result.appliedRecord?.commandIds).toEqual([
      asEditCommandId("c1"),
      asEditCommandId("c2"),
    ]);
    expect(result.state.tracks.strings).toHaveLength(2);
  });

  it("4. rejected transaction creates no history", () => {
    const result = executeEditTransactionWithHistory({
      currentState: state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-4"),
        commands: [applyCmd("c1", "n1"), rejectCmd("bad")],
      }),
      context: makeContext(0),
      registry: makeRegistry(),
      historyAdapter: adapter,
    });

    expect(result.status).toBe("rejected");
    expect(result.historyEntryCreated).toBe(false);
    expect(result.revisionIncremented).toBe(false);
    expect(adapter.getPastLength()).toBe(0);
    expect(result.state).toBe(state);
    expect(result.state.editRevision).toBe(asEditRevision(0));
  });

  it("5. no-op transaction creates no history", () => {
    const result = executeEditTransactionWithHistory({
      currentState: state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-5"),
        commands: [noopCmd("n1"), noopCmd("n2")],
      }),
      context: makeContext(0),
      registry: makeRegistry(),
      historyAdapter: adapter,
    });

    expect(result.status).toBe("noop");
    expect(result.historyEntryCreated).toBe(false);
    expect(result.revisionIncremented).toBe(false);
    expect(adapter.getPastLength()).toBe(0);
    expect(result.state.editRevision).toBe(asEditRevision(0));
  });

  it("6. Undo restores exact before state", () => {
    const applied = executeEditTransactionWithHistory({
      currentState: state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-6"),
        commands: [applyCmd("c1", "n-undo", "u")],
      }),
      context: makeContext(0),
      registry: makeRegistry(),
      historyAdapter: adapter,
    });
    expect(applied.status).toBe("applied");

    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;

    expect(undone.state.editRevision).toBe(asEditRevision(0));
    expect(undone.state.tracks.strings).toHaveLength(0);
    expect(undone.state.noteRouting.assignments).toEqual({});
    expect(JSON.stringify(toNotationHistorySnapshot(undone.state))).toBe(
      JSON.stringify(toNotationHistorySnapshot(state))
    );
  });

  it("7. Redo restores exact after state", () => {
    const applied = executeEditTransactionWithHistory({
      currentState: state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-7"),
        commands: [applyCmd("c1", "n-redo", "r")],
      }),
      context: makeContext(0),
      registry: makeRegistry(),
      historyAdapter: adapter,
    });
    expect(applied.status).toBe("applied");
    const afterJson = JSON.stringify(applied.state);

    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;

    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;

    expect(JSON.stringify(redone.state)).toBe(afterJson);
    expect(redone.state.editRevision).toBe(asEditRevision(1));
  });

  it("8. stable IDs survive Redo", () => {
    const applied = executeEditTransactionWithHistory({
      currentState: state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-8"),
        commands: [applyCmd("c1", "stable-note-id", "stable")],
      }),
      context: makeContext(0),
      registry: makeRegistry(),
      historyAdapter: adapter,
    });
    const noteId = applied.state.tracks.strings[0]?.id;
    const artId = Object.keys(applied.state.expressiveMarks!.articulations)[0];
    expect(noteId).toBe("stable-note-id");

    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;

    expect(redone.state.tracks.strings[0]?.id).toBe(noteId);
    expect(Object.keys(redone.state.expressiveMarks!.articulations)[0]).toBe(
      artId
    );
    expect(
      redone.state.noteRouting.assignments["stable-note-id"]?.noteId
    ).toBe("stable-note-id");
  });

  it("9. noteRouting restored", () => {
    const applied = executeEditTransactionWithHistory({
      currentState: state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-9"),
        commands: [applyCmd("c1", "nr1", "nr")],
      }),
      context: makeContext(0),
      registry: makeRegistry(),
      historyAdapter: adapter,
    });
    expect(applied.state.noteRouting.assignments["nr1"]).toBeDefined();
    expect(applied.state.noteRouting.contentFingerprint).toBe("fp-nr");

    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.state.noteRouting.assignments["nr1"]).toBeUndefined();

    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(redone.state.noteRouting.assignments["nr1"]?.staffId).toBe(
      "staff-upper"
    );
    expect(redone.state.noteRouting.contentFingerprint).toBe("fp-nr");
  });

  it("10. voiceRouting restored", () => {
    const applied = executeEditTransactionWithHistory({
      currentState: state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-10"),
        commands: [
          createEditCommandEnvelope({
            id: asEditCommandId("c1"),
            type: HISTORY_APPLY_TYPE,
            version: HISTORY_COMMAND_VERSION,
            source: "currentPart",
            payload: { noteId: "vr1", voiceId: "voice-2", label: "vr" },
          }),
        ],
      }),
      context: makeContext(0),
      registry: makeRegistry(),
      historyAdapter: adapter,
    });
    expect(applied.state.voiceRouting?.assignments["vr1"]?.voiceId).toBe(
      "voice-2"
    );

    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.state.voiceRouting?.assignments["vr1"]).toBeUndefined();

    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(redone.state.voiceRouting?.assignments["vr1"]?.voiceId).toBe(
      "voice-2"
    );
  });

  it("11. engravingMeta fingerprint restored with source fields", () => {
    const applied = executeEditTransactionWithHistory({
      currentState: state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-11"),
        commands: [applyCmd("c1", "em1", "em")],
      }),
      context: makeContext(0),
      registry: makeRegistry(),
      historyAdapter: adapter,
    });
    const afterFp = applied.state.engravingMetaFingerprint;
    expect(afterFp).not.toBe(state.engravingMetaFingerprint);
    expect(applied.state.expressiveMarks?.articulations["art-em"]).toBeDefined();

    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.state.engravingMetaFingerprint).toBe(
      state.engravingMetaFingerprint
    );

    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(redone.state.engravingMetaFingerprint).toBe(afterFp);
    expect(redone.state.expressiveMarks?.articulations["art-em"]).toEqual(
      applied.state.expressiveMarks?.articulations["art-em"]
    );
  });

  it("12. stale expectedRevision is rejected without history", () => {
    const result = executeEditTransactionWithHistory({
      currentState: state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-12"),
        expectedRevision: asEditRevision(99),
        commands: [applyCmd("c1", "stale")],
      }),
      context: makeContext(0),
      registry: makeRegistry(),
      historyAdapter: adapter,
    });

    expect(result.status).toBe("rejected");
    expect(result.historyEntryCreated).toBe(false);
    expect(adapter.getPastLength()).toBe(0);
    const conflict = result.diagnostics.find(
      (d) => d.code === EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_REVISION_CONFLICT
    );
    expect(conflict).toBeDefined();
    expect(conflict?.entityIds).toEqual(["99", "0"]);
    expect(conflict?.message).toMatch(/expectedRevision 99/);
    expect(conflict?.message).toMatch(/current revision 0/);
  });

  it("13. Redo does not re-run command heuristics", () => {
    historyHeuristicCounters.reset();
    const applied = executeEditTransactionWithHistory({
      currentState: state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-13"),
        commands: [applyCmd("c1", "h1", "h")],
      }),
      context: makeContext(0),
      registry: makeRegistry(),
      historyAdapter: adapter,
    });
    expect(historyHeuristicCounters.applyExecuteCount).toBe(1);

    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;

    expect(historyHeuristicCounters.applyExecuteCount).toBe(1);
  });

  it("14. existing non-command history remains compatible", () => {
    // Legacy pushHistory-style snapshot coexistence.
    adapter.pushLegacySnapshot(toNotationHistorySnapshot(state));
    expect(adapter.getPastLength()).toBe(1);

    const applied = executeEditTransactionWithHistory({
      currentState: state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-14"),
        commands: [applyCmd("c1", "compat", "c")],
      }),
      context: makeContext(0),
      registry: makeRegistry(),
      historyAdapter: adapter,
    });
    expect(applied.status).toBe("applied");
    // Command-bus commit clears legacy-only stack and records one entry pair.
    expect(adapter.getEntries()).toHaveLength(1);
    expect(adapter.getEntries()[0]?.before).toEqual(
      toNotationHistorySnapshot(state)
    );
    expect(adapter.getEntries()[0]?.after.tracks.strings[0]?.id).toBe("compat");
  });
});
