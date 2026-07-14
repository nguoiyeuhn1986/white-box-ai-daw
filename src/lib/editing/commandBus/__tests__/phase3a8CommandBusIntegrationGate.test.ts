/**
 * Phase 3A.8 — Canonical Editing Command Bus Integration Gate.
 *
 * Validates contracts, registry, transactions, history, policies, invalidation,
 * and Current Part staff/voice pilot integration. No new product features.
 *
 * Run: npx vitest run src/lib/editing/commandBus/__tests__/phase3a8CommandBusIntegrationGate.test.ts
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { createNote, emptyTracks } from "@/types/music";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asProjectId,
  asStaffId,
  asSystemId,
} from "@/types/orchestralScore";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { emptyVoiceRoutingState, resolvePartVoiceCatalog } from "@/lib/notation/voices";
import { matchScoreShortcut } from "@/lib/scoreEditorShortcuts";
import {
  resetScoreEditorViewForTests,
  setScoreLayoutMode,
} from "@/lib/scoreEditorViewStore";
import { setScoreEditorFocused } from "@/lib/scoreEditorFocus";
import {
  ASSIGN_NOTES_TO_VOICE_V1,
  CURRENT_PART_PILOT_COMMAND_VERSION,
  DISABLED_EDIT_COMMAND_SOURCES,
  EDIT_COMMAND_DIAGNOSTIC_CODES,
  EMPTY_EDIT_CHANGE_SET,
  EMPTY_EDIT_INVALIDATION_PLAN,
  HISTORY_APPLY_TYPE,
  HISTORY_COMMAND_VERSION,
  HISTORY_NOOP_TYPE,
  HISTORY_REJECT_TYPE,
  MOVE_NOTES_TO_STAFF_V1,
  TEST_APPLY_TYPE,
  TEST_COMMAND_VERSION,
  TEST_NOOP_TYPE,
  TEST_REJECT_TYPE,
  asEditCommandId,
  asEditRevision,
  asEditTransactionId,
  createAssignNotesToVoiceTransaction,
  createEditChangeSet,
  createEditCommandContext,
  createEditCommandEnvelope,
  createEditCommandRegistry,
  createEditTransaction,
  createEmptyCommandBusHistoryState,
  createEmptyFoundationTestState,
  createInMemoryEditHistoryAdapter,
  createMoveNotesToStaffTransaction,
  createPilotSideEffectRecorder,
  createSequentialEditingIdFactory,
  deriveEditInvalidationPlan,
  dispatchEditCommand,
  dispatchEditTransaction,
  executeEditHistoryRedoWithEffects,
  executeEditHistoryUndoWithEffects,
  executeEditTransactionWithHistory,
  getCurrentPartPilotDevMetadata,
  getCurrentPartPilotRegistry,
  mergeEditChangeSets,
  normalizeEditChangeSet,
  publishCurrentPartOpenEffects,
  registerEditCommandHandler,
  registerFoundationTestHandlers,
  registerHistoryTestHandlers,
  resetCurrentPartPilotDevMetadataForTests,
  resetCurrentPartPilotRegistryForTests,
  resolveEditCommandHandler,
  runCurrentPartPilotTransaction,
  setCurrentPartPilotEditRevision,
  withCommandBusHistoryFields,
  type CommandBusHistoryState,
  type EditCommandHandler,
  type FoundationTestState,
} from "@/lib/editing/commandBus";

const projectId = asProjectId("phase3a8-gate");
const template = buildSymphonyStandardTemplate(projectId);
const documentSlice = {
  instruments: template.instruments,
  staves: template.staves,
  staffTrackMappings: template.mappings,
};

function pianoStaff(index: 0 | 1) {
  return findStaffForLegacyInstrument(documentSlice, "piano", index)!;
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function makeHistoryContext(revision: number) {
  return createEditCommandContext({
    surface: "headless",
    currentRevision: asEditRevision(revision),
    readOnly: false,
    idFactory: createSequentialEditingIdFactory({ prefix: "3a8" }),
  });
}

function historyRegistry() {
  const registry = createEditCommandRegistry<CommandBusHistoryState>();
  registerHistoryTestHandlers(registry);
  return registry;
}

function applyCmd(id: string, noteId: string) {
  return createEditCommandEnvelope({
    id: asEditCommandId(id),
    type: HISTORY_APPLY_TYPE,
    version: HISTORY_COMMAND_VERSION,
    source: "currentPart",
    payload: { noteId, label: noteId },
  });
}

function keyEvent(init: {
  key: string;
  code?: string;
  altKey?: boolean;
  ctrlKey?: boolean;
}): KeyboardEvent {
  return init as unknown as KeyboardEvent;
}

describe("Phase 3A.8 Canonical Editing Command Bus Integration Gate", () => {
  beforeEach(() => {
    resetCurrentPartPilotRegistryForTests();
    resetCurrentPartPilotDevMetadataForTests();
    setCurrentPartPilotEditRevision(0);
    resetScoreEditorViewForTests();
    setScoreLayoutMode("part");
    setScoreEditorFocused(true);
  });

  afterEach(() => {
    setScoreEditorFocused(false);
    resetScoreEditorViewForTests();
  });

  it("1. Command envelope serialization", () => {
    const envelope = createEditCommandEnvelope({
      id: asEditCommandId("ser-1"),
      type: MOVE_NOTES_TO_STAFF_V1,
      version: CURRENT_PART_PILOT_COMMAND_VERSION,
      source: "currentPart",
      payload: {
        instrumentId: asInstrumentId("piano"),
        noteIds: [asNoteId("n1")],
        targetStaffId: asStaffId("staff-1"),
      },
      expectedRevision: asEditRevision(3),
    });
    const json = JSON.stringify(envelope);
    const parsed = JSON.parse(json) as typeof envelope;
    expect(parsed).toEqual(envelope);
    expect(typeof parsed.id).toBe("string");
    expect(typeof parsed.payload).toBe("object");
    expect(Object.values(parsed).every((v) => typeof v !== "function")).toBe(
      true
    );
  });

  it("2. Registry type/version resolution", () => {
    const registry = createEditCommandRegistry<FoundationTestState>();
    registerFoundationTestHandlers(registry);
    const resolved = resolveEditCommandHandler(
      registry,
      TEST_APPLY_TYPE,
      TEST_COMMAND_VERSION
    );
    expect(resolved.ok).toBe(true);
    if (resolved.ok) {
      expect(resolved.handler.type).toBe(TEST_APPLY_TYPE);
      expect(resolved.handler.version).toBe(TEST_COMMAND_VERSION);
    }
  });

  it("3. Unknown command rejection", () => {
    const registry = createEditCommandRegistry<FoundationTestState>();
    registerFoundationTestHandlers(registry);
    const result = dispatchEditCommand({
      state: createEmptyFoundationTestState(),
      command: createEditCommandEnvelope({
        id: asEditCommandId("unknown"),
        type: "DOES_NOT_EXIST",
        version: 1,
        source: "system",
        payload: {},
      }),
      context: createEditCommandContext({
        surface: "headless",
        currentRevision: asEditRevision(0),
        readOnly: false,
        idFactory: createSequentialEditingIdFactory({ prefix: "u" }),
      }),
      registry,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_HANDLER_NOT_FOUND
      )
    ).toBe(true);
  });

  it("4. Handler validation before execution", () => {
    let validateCount = 0;
    let executeCount = 0;
    const registry = createEditCommandRegistry<FoundationTestState>();
    const handler: EditCommandHandler<FoundationTestState> = {
      type: "GATE_VALIDATE_FIRST",
      version: 1,
      capabilities: {
        allowedSources: ["system"],
        allowedSurfaces: ["headless"],
        requiresActiveInstrument: false,
        headlessSafe: true,
      },
      validate() {
        validateCount += 1;
        return [
          {
            code: EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_COMMAND_VALIDATION_FAILED,
            severity: "error",
            commandId: asEditCommandId("v"),
            message: "blocked",
          },
        ];
      },
      execute(state) {
        executeCount += 1;
        return {
          status: "applied",
          state: { ...state, value: state.value + 1 },
          changeSet: EMPTY_EDIT_CHANGE_SET,
          diagnostics: [],
        };
      },
    };
    registerFoundationTestHandlers(registry);
    const reg = registerEditCommandHandler(
      registry,
      handler as EditCommandHandler<FoundationTestState>
    );
    expect(reg.ok).toBe(true);

    const result = dispatchEditCommand({
      state: createEmptyFoundationTestState(),
      command: createEditCommandEnvelope({
        id: asEditCommandId("v"),
        type: "GATE_VALIDATE_FIRST",
        version: 1,
        source: "system",
        payload: {},
      }),
      context: createEditCommandContext({
        surface: "headless",
        currentRevision: asEditRevision(0),
        readOnly: false,
        idFactory: createSequentialEditingIdFactory({ prefix: "v" }),
      }),
      registry,
    });

    expect(result.status).toBe("rejected");
    expect(validateCount).toBe(1);
    expect(executeCount).toBe(0);
  });

  it("5. Atomic two-command transaction", () => {
    const registry = historyRegistry();
    const state = createEmptyCommandBusHistoryState(asEditRevision(0));
    const result = dispatchEditTransaction({
      state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-atomic"),
        commands: [applyCmd("c1", "n1"), applyCmd("c2", "n2")],
      }),
      context: makeHistoryContext(0),
      registry,
    });
    expect(result.status).toBe("applied");
    expect(result.appliedCommandIds).toHaveLength(2);
    expect(result.state.tracks.strings.map((n) => n.id).sort()).toEqual([
      "n1",
      "n2",
    ]);
  });

  it("6. Transaction rollback", () => {
    const registry = historyRegistry();
    const state = createEmptyCommandBusHistoryState(asEditRevision(0));
    const result = dispatchEditTransaction({
      state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-rb"),
        commands: [
          applyCmd("c1", "n1"),
          createEditCommandEnvelope({
            id: asEditCommandId("c-reject"),
            type: HISTORY_REJECT_TYPE,
            version: HISTORY_COMMAND_VERSION,
            source: "system",
            payload: { reason: "fail" },
          }),
        ],
      }),
      context: makeHistoryContext(0),
      registry,
    });
    expect(result.status).toBe("rejected");
    expect(result.state).toBe(state);
    expect(result.state.tracks.strings).toHaveLength(0);
  });

  it("7. Duplicate command ID rejection", () => {
    const registry = historyRegistry();
    const result = dispatchEditTransaction({
      state: createEmptyCommandBusHistoryState(asEditRevision(0)),
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-dup"),
        commands: [applyCmd("same", "n1"), applyCmd("same", "n2")],
      }),
      context: makeHistoryContext(0),
      registry,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_TRANSACTION_DUPLICATE_COMMAND_ID
      )
    ).toBe(true);
  });

  it("8–9. Applied transaction creates one history entry and increments revision once", () => {
    const adapter = createInMemoryEditHistoryAdapter();
    const state = createEmptyCommandBusHistoryState(asEditRevision(0));
    const result = executeEditTransactionWithHistory({
      currentState: state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-hist"),
        commands: [applyCmd("c1", "n1"), applyCmd("c2", "n2")],
      }),
      context: makeHistoryContext(0),
      registry: historyRegistry(),
      historyAdapter: adapter,
    });
    expect(result.status).toBe("applied");
    expect(result.historyEntryCreated).toBe(true);
    expect(adapter.getPastLength()).toBe(1);
    expect(result.revisionIncremented).toBe(true);
    expect(result.state.editRevision).toBe(asEditRevision(1));
  });

  it("10. No-op creates no history", () => {
    const adapter = createInMemoryEditHistoryAdapter();
    const result = executeEditTransactionWithHistory({
      currentState: createEmptyCommandBusHistoryState(asEditRevision(0)),
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-noop"),
        commands: [
          createEditCommandEnvelope({
            id: asEditCommandId("noop"),
            type: HISTORY_NOOP_TYPE,
            version: HISTORY_COMMAND_VERSION,
            source: "system",
            payload: {},
          }),
        ],
      }),
      context: makeHistoryContext(0),
      registry: historyRegistry(),
      historyAdapter: adapter,
    });
    expect(result.status).toBe("noop");
    expect(result.historyEntryCreated).toBe(false);
    expect(adapter.getPastLength()).toBe(0);
  });

  it("11. Rejected command creates no history", () => {
    const adapter = createInMemoryEditHistoryAdapter();
    const result = executeEditTransactionWithHistory({
      currentState: createEmptyCommandBusHistoryState(asEditRevision(0)),
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-rej"),
        commands: [
          createEditCommandEnvelope({
            id: asEditCommandId("rej"),
            type: HISTORY_REJECT_TYPE,
            version: HISTORY_COMMAND_VERSION,
            source: "system",
            payload: { reason: "no" },
          }),
        ],
      }),
      context: makeHistoryContext(0),
      registry: historyRegistry(),
      historyAdapter: adapter,
    });
    expect(result.status).toBe("rejected");
    expect(result.historyEntryCreated).toBe(false);
    expect(adapter.getPastLength()).toBe(0);
  });

  it("12–13. Undo restores exact before state; Redo restores exact stable IDs", () => {
    const adapter = createInMemoryEditHistoryAdapter();
    const fx = createPilotSideEffectRecorder();
    const before = createEmptyCommandBusHistoryState(asEditRevision(0));
    const applied = executeEditTransactionWithHistory({
      currentState: before,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-ur"),
        commands: [applyCmd("c1", "stable-note")],
      }),
      context: makeHistoryContext(0),
      registry: historyRegistry(),
      historyAdapter: adapter,
      sideEffects: fx.adapter,
    });
    expect(applied.status).toBe("applied");
    const appliedNoteId = applied.state.tracks.strings[0]?.id;
    expect(appliedNoteId).toBe("stable-note");

    const undone = executeEditHistoryUndoWithEffects({
      currentState: applied.state,
      historyAdapter: adapter,
      sideEffects: fx.adapter,
    });
    expect(undone.ok).toBe(true);
    expect(undone.state.tracks.strings).toHaveLength(0);
    expect(undone.state.editRevision).toBe(asEditRevision(0));

    const redone = executeEditHistoryRedoWithEffects({
      currentState: undone.state,
      historyAdapter: adapter,
      sideEffects: fx.adapter,
    });
    expect(redone.ok).toBe(true);
    expect(redone.state.tracks.strings[0]?.id).toBe(appliedNoteId);
    expect(redone.state.editRevision).toBe(asEditRevision(1));
  });

  it("14. Stale expectedRevision rejection", () => {
    const adapter = createInMemoryEditHistoryAdapter();
    const result = executeEditTransactionWithHistory({
      currentState: createEmptyCommandBusHistoryState(asEditRevision(2)),
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-stale"),
        expectedRevision: asEditRevision(0),
        commands: [applyCmd("c1", "n1")],
      }),
      context: makeHistoryContext(2),
      registry: historyRegistry(),
      historyAdapter: adapter,
    });
    expect(result.status).toBe("rejected");
    expect(result.historyEntryCreated).toBe(false);
    expect(
      result.diagnostics.some(
        (d) => d.code === EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_REVISION_CONFLICT
      )
    ).toBe(true);
  });

  it("15. Full Score mutation rejection", () => {
    const registry = createEditCommandRegistry<FoundationTestState>();
    registerFoundationTestHandlers(registry);
    const result = dispatchEditCommand({
      state: createEmptyFoundationTestState(),
      command: createEditCommandEnvelope({
        id: asEditCommandId("fs"),
        type: TEST_APPLY_TYPE,
        version: TEST_COMMAND_VERSION,
        source: "currentPart",
        payload: { label: "x" },
      }),
      context: createEditCommandContext({
        surface: "fullScore",
        currentRevision: asEditRevision(0),
        readOnly: true,
        idFactory: createSequentialEditingIdFactory({ prefix: "fs" }),
        activeInstrumentId: asInstrumentId("piano"),
      }),
      registry,
    });
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_SURFACE_READ_ONLY
      )
    ).toBe(true);
  });

  it("16–17. MIDI and AI sources disabled", () => {
    expect(DISABLED_EDIT_COMMAND_SOURCES).toEqual(
      expect.arrayContaining(["midi", "ai"])
    );
    const registry = createEditCommandRegistry<FoundationTestState>();
    registerFoundationTestHandlers(registry);

    for (const source of ["midi", "ai"] as const) {
      const result = dispatchEditCommand({
        state: createEmptyFoundationTestState(),
        command: createEditCommandEnvelope({
          id: asEditCommandId(`src-${source}`),
          type: TEST_APPLY_TYPE,
          version: TEST_COMMAND_VERSION,
          source,
          payload: { label: source },
        }),
        context: createEditCommandContext({
          surface: "currentPart",
          currentRevision: asEditRevision(0),
          readOnly: false,
          idFactory: createSequentialEditingIdFactory({ prefix: source }),
          activeInstrumentId: asInstrumentId("piano"),
        }),
        registry,
      });
      expect(result.status).toBe("rejected");
      expect(
        result.diagnostics.some(
          (d) => d.code === EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_SOURCE_DISABLED
        )
      ).toBe(true);
    }
  });

  it("18. ChangeSet merge and normalization", () => {
    const a = createEditChangeSet({
      noteIds: [asNoteId("b"), asNoteId("a"), asNoteId("a")],
      staffIds: [asStaffId("s2"), asStaffId("s1")],
    });
    const b = createEditChangeSet({
      noteIds: [asNoteId("c")],
      structuralChange: true,
    });
    const merged = mergeEditChangeSets(a, b);
    expect([...merged.noteIds]).toEqual(["a", "b", "c"]);
    expect([...merged.staffIds]).toEqual(["s1", "s2"]);
    expect(merged.structuralChange).toBe(true);
    expect(normalizeEditChangeSet({})).toBe(EMPTY_EDIT_CHANGE_SET);
  });

  it("19. Precise affected-system invalidation", () => {
    const sysA = asSystemId("sys-a");
    const sysB = asSystemId("sys-b");
    const plan = deriveEditInvalidationPlan({
      changeSet: createEditChangeSet({
        noteIds: [asNoteId("n1")],
        staffIds: [asStaffId("staff-1")],
      }),
      systemMapping: {
        reliable: true,
        allSystemIds: [sysA, sysB],
        measureByNoteId: { n1: asMeasureId("m1") },
        systemsByMeasureId: { m1: [sysA] },
        systemsByStaffId: { "staff-1": [sysA] },
      },
    });
    expect(plan.invalidateAllSystems).toBe(false);
    expect(plan.affectedSystemIds).toEqual([sysA]);
    expect(plan.affectedSystemIds).not.toContain(sysB);
  });

  it("20. Conservative fallback invalidation", () => {
    const plan = deriveEditInvalidationPlan({
      changeSet: createEditChangeSet({ noteIds: [asNoteId("unknown")] }),
      systemMapping: {
        reliable: true,
        allSystemIds: [asSystemId("sys-a"), asSystemId("sys-b")],
      },
    });
    expect(plan.invalidateAllSystems).toBe(true);
  });

  it("21. Current Part open preserves shared cache", () => {
    const effects = publishCurrentPartOpenEffects();
    expect(effects.invalidationPlan).toBe(EMPTY_EDIT_INVALIDATION_PLAN);
    expect(effects.events).toHaveLength(0);
  });

  it("22. Staff-move pilot through command bus", () => {
    const upper = pianoStaff(0);
    const lower = pianoStaff(1);
    const note = createNote({
      id: "sm",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });
    const tracks = { ...emptyTracks(), strings: [note] };
    const noteRouting = {
      ...emptyNoteRoutingState(),
      assignments: {
        [note.id]: {
          noteId: asNoteId(note.id),
          staffId: upper,
          origin: "explicit" as const,
        },
      },
    };
    const snapshot = withCommandBusHistoryFields(
      {
        ...createEmptyCommandBusHistoryState(asEditRevision(0)),
        tracks,
        noteRouting,
      },
      asEditRevision(0)
    );
    const result = runCurrentPartPilotTransaction({
      snapshot,
      scoreDocument: documentSlice,
      transaction: createMoveNotesToStaffTransaction({
        transactionId: asEditTransactionId("tx-sm"),
        commandId: asEditCommandId("cmd-sm"),
        instrumentId: "piano",
        noteIds: [note.id],
        targetStaffId: lower,
      }),
      activeInstrumentId: asInstrumentId("piano"),
      sourceSurface: "headless",
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(result.status).toBe("applied");
    expect(result.state.noteRouting.assignments[note.id]?.staffId).toBe(lower);
    expect(getCurrentPartPilotDevMetadata().lastCommandType).toBe(
      MOVE_NOTES_TO_STAFF_V1
    );
  });

  it("23. Voice-assignment pilot through command bus", () => {
    const catalog = resolvePartVoiceCatalog({
      instrumentId: "piano",
      orchestralDocument: {
        ...documentSlice,
        noteRouting: emptyNoteRoutingState(),
      } as never,
    })!;
    const upper = pianoStaff(0);
    const note = createNote({
      id: "va",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
    });
    const tracks = { ...emptyTracks(), strings: [note] };
    const noteRouting = {
      ...emptyNoteRoutingState(),
      assignments: {
        [note.id]: {
          noteId: asNoteId(note.id),
          staffId: upper,
          origin: "explicit" as const,
        },
      },
    };
    const voice2 = catalog.voices.find(
      (v) => v.ordinal === 2 && String(v.homeStaffId) === String(upper)
    )!;
    const snapshot = withCommandBusHistoryFields(
      {
        ...createEmptyCommandBusHistoryState(asEditRevision(0)),
        tracks,
        noteRouting,
        voiceRouting: emptyVoiceRoutingState(),
      },
      asEditRevision(0)
    );
    const result = runCurrentPartPilotTransaction({
      snapshot,
      scoreDocument: documentSlice,
      voiceDefinitions: catalog.voices,
      transaction: createAssignNotesToVoiceTransaction({
        transactionId: asEditTransactionId("tx-va"),
        commands: [
          {
            commandId: asEditCommandId("cmd-va"),
            instrumentId: "piano",
            noteIds: [note.id],
            targetVoiceId: voice2.id,
          },
        ],
      }),
      activeInstrumentId: asInstrumentId("piano"),
      sourceSurface: "headless",
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(result.status).toBe("applied");
    expect(result.state.voiceRouting?.assignments[note.id]?.voiceId).toBe(
      voice2.id
    );
    expect(result.state.noteRouting.assignments[note.id]?.staffId).toBe(upper);
    expect(getCurrentPartPilotDevMetadata().lastCommandType).toBe(
      ASSIGN_NOTES_TO_VOICE_V1
    );
  });

  it("24. Staff and voice identities remain independent", () => {
    const catalog = resolvePartVoiceCatalog({
      instrumentId: "piano",
      orchestralDocument: {
        ...documentSlice,
        noteRouting: emptyNoteRoutingState(),
      } as never,
    })!;
    const upper = pianoStaff(0);
    const lower = pianoStaff(1);
    const note = createNote({
      id: "ind",
      pitch: "C5",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "piano",
      track: "strings",
      staffClef: "treble",
    });
    const tracks = { ...emptyTracks(), strings: [note] };
    const noteRouting = {
      ...emptyNoteRoutingState(),
      assignments: {
        [note.id]: {
          noteId: asNoteId(note.id),
          staffId: upper,
          origin: "explicit" as const,
        },
      },
    };
    const voice2 = catalog.voices.find(
      (v) => v.ordinal === 2 && String(v.homeStaffId) === String(upper)
    )!;
    const voiceRouting = {
      assignments: {
        [note.id]: {
          noteId: asNoteId(note.id),
          voiceId: voice2.id,
          origin: "explicit" as const,
        },
      },
    };
    const snapshot = withCommandBusHistoryFields(
      {
        ...createEmptyCommandBusHistoryState(asEditRevision(0)),
        tracks,
        noteRouting,
        voiceRouting,
      },
      asEditRevision(0)
    );
    const moved = runCurrentPartPilotTransaction({
      snapshot,
      scoreDocument: documentSlice,
      voiceDefinitions: catalog.voices,
      transaction: createMoveNotesToStaffTransaction({
        transactionId: asEditTransactionId("tx-ind"),
        commandId: asEditCommandId("cmd-ind"),
        instrumentId: "piano",
        noteIds: [note.id],
        targetStaffId: lower,
      }),
      activeInstrumentId: asInstrumentId("piano"),
      sourceSurface: "headless",
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(moved.status).toBe("applied");
    expect(moved.state.noteRouting.assignments[note.id]?.staffId).toBe(lower);
    expect(moved.state.voiceRouting?.assignments[note.id]?.voiceId).toBe(
      voice2.id
    );
  });

  it("25. Existing Current Part shortcuts still work", () => {
    expect(
      matchScoreShortcut(keyEvent({ key: "ArrowUp", altKey: true }), "select")
    ).toEqual({ action: "moveSelectionToUpperStaff" });
    expect(
      matchScoreShortcut(keyEvent({ key: "ArrowDown", altKey: true }), "select")
    ).toEqual({ action: "moveSelectionToLowerStaff" });
    expect(
      matchScoreShortcut(
        keyEvent({ key: "2", altKey: true, ctrlKey: true, code: "Digit2" }),
        "select"
      )
    ).toEqual({ action: "assignSelectionToVoice2" });
  });

  it("26. No duplicate direct store mutation", () => {
    const storeSource = readFileSync(
      join(process.cwd(), "src/store/useMusicStore.ts"),
      "utf8"
    );
    expect(storeSource).not.toMatch(
      /import\s*\{\s*moveNotesToPartStaff\s*\}\s*from/
    );
    expect(storeSource).not.toMatch(/moveNotesToPartStaff\s*\(/);
    expect(storeSource).not.toMatch(/assignNotesToVoiceOrdinal\s*\(/);
    expect(storeSource).toMatch(/runCurrentPartPilotTransaction/);
    expect(storeSource).toMatch(/createMoveNotesToStaffTransaction/);
    expect(storeSource).toMatch(/createAssignNotesToVoiceTransaction/);
  });

  it("27. Save/load schema remains unchanged", () => {
    const loadSave = readFileSync(
      join(process.cwd(), "src/lib/orchestralScore/persistence/loadSave.ts"),
      "utf8"
    );
    expect(loadSave).toMatch(/schemaVersion:\s*1/);
    expect(loadSave).toMatch(/data\.schemaVersion === 1/);
    // Command bus must not introduce a new persistence schema field.
    const busDir = join(process.cwd(), "src/lib/editing/commandBus");
    for (const name of readdirSync(busDir).filter((n) => n.endsWith(".ts"))) {
      const src = readFileSync(join(busDir, name), "utf8");
      expect(src).not.toMatch(/schemaVersion/);
      expect(src).not.toMatch(/quickSaveScore|quickLoadScore|localStorage/);
    }
  });

  it("28. Playback/MIDI/export/AI behavior remains unchanged", () => {
    const busDir = join(process.cwd(), "src/lib/editing/commandBus");
    for (const name of readdirSync(busDir).filter(
      (n) => n.endsWith(".ts") && !n.includes(".test.")
    )) {
      const src = stripComments(readFileSync(join(busDir, name), "utf8"));
      expect(src, name).not.toMatch(
        /\b(Tone\.|WebMidi|MIDIOutput|exportMusicXml|exportMidi|runAiComposer|websocket|WebSocket|fetch\()\b/i
      );
    }
    expect(DISABLED_EDIT_COMMAND_SOURCES).toEqual(
      expect.arrayContaining(["midi", "ai"])
    );
  });

  describe("architectural assertions", () => {
    it("handlers are pure and free of React / VexFlow / Zustand / DOM", () => {
      const handlerFiles = [
        "currentPartPilotCommands.ts",
        "referenceCommands.ts",
        "historyTestCommands.ts",
        "handler.ts",
        "dispatch.ts",
        "transaction.ts",
        "changeSet.ts",
        "invalidationPlan.ts",
        "policy.ts",
      ];
      const forbidden =
        /\b(window|HTMLElement|VexFlow|vexflow|useMusicStore|zustand|localStorage|fetch\()\b/;
      for (const name of handlerFiles) {
        const src = stripComments(
          readFileSync(
            join(process.cwd(), "src/lib/editing/commandBus", name),
            "utf8"
          )
        );
        expect(src, name).not.toMatch(forbidden);
        expect(src, name).not.toMatch(/from ["']react["']/);
        expect(src, name).not.toMatch(/from ["']@\/store\//);
        expect(src, name).not.toMatch(/from ["']@\/components\//);
      }
    });

    it("envelopes contain no functions; ChangeSets are semantic IDs only", () => {
      const envelope = createEditCommandEnvelope({
        id: asEditCommandId("arch-1"),
        type: TEST_NOOP_TYPE,
        version: TEST_COMMAND_VERSION,
        source: "system",
        payload: { noteIds: [asNoteId("n1")] },
      });
      const serialized = JSON.parse(JSON.stringify(envelope)) as Record<
        string,
        unknown
      >;
      const walk = (value: unknown): void => {
        if (typeof value === "function") {
          throw new Error("function found in envelope");
        }
        if (value && typeof value === "object") {
          for (const child of Object.values(value as object)) walk(child);
        }
      };
      walk(serialized);

      const changeSet = createEditChangeSet({
        noteIds: [asNoteId("n1")],
        staffIds: [asStaffId("s1")],
        instrumentIds: [asInstrumentId("piano")],
      });
      expect(Object.keys(changeSet).sort()).toEqual(
        [
          "engravingMarkIds",
          "instrumentIds",
          "measureIds",
          "noteIds",
          "relationIds",
          "staffIds",
          "structuralChange",
        ].sort()
      );
      expect(changeSet).not.toHaveProperty("tracks");
      expect(changeSet).not.toHaveProperty("state");
    });

    it("invalidation side effects happen outside handlers", () => {
      const handlerSrc = stripComments(
        readFileSync(
          join(
            process.cwd(),
            "src/lib/editing/commandBus/currentPartPilotCommands.ts"
          ),
          "utf8"
        )
      );
      expect(handlerSrc).not.toMatch(/applyInvalidation|publishEvent|sideEffects/);
      expect(handlerSrc).not.toMatch(/deriveEditInvalidationPlan/);

      const effectsSrc = readFileSync(
        join(process.cwd(), "src/lib/editing/commandBus/editEffects.ts"),
        "utf8"
      );
      expect(effectsSrc).toMatch(/applyInvalidation/);
      expect(effectsSrc).toMatch(/publishEvent/);
    });

    it("Full Score remains read-only; no caret/selection/collab/network", () => {
      const store = readFileSync(
        join(process.cwd(), "src/store/useMusicStore.ts"),
        "utf8"
      );
      expect(store).not.toMatch(/fullScoreCaret|fullScoreSelection|enableFullScoreEdit/);
      expect(store).not.toMatch(/collaborativeEditing|presenceCursor|yjs|websocket/i);

      const policy = readFileSync(
        join(process.cwd(), "src/lib/editing/commandBus/policy.ts"),
        "utf8"
      );
      expect(policy).toMatch(/EDIT_SURFACE_READ_ONLY/);
      expect(policy).toMatch(/fullScore/);

      // Foundation TEST_REJECT still exists; Full Score path stays rejected above.
      void TEST_REJECT_TYPE;
      expect(getCurrentPartPilotRegistry()).toBeTruthy();
    });
  });
});
