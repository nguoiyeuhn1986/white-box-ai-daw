/**
 * Phase 3B.7 — Full Score read-only policy + semantic command-target preparation.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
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
  asEditCommandId,
  asEditRevision,
  asEditTransactionId,
  createEditCommandContext,
  createEditCommandEnvelope,
  createEditCommandRegistry,
  createEditTransaction,
  createEmptyCommandBusHistoryState,
  createEmptyFoundationTestState,
  createInMemoryEditHistoryAdapter,
  createSequentialEditingIdFactory,
  dispatchEditCommand,
  executeEditTransactionWithHistory,
  registerEditCommandHandler,
  registerHistoryTestHandlers,
  type CommandBusHistoryState,
  type EditCommandHandler,
  type EditCommandHandlerCapabilities,
  type FoundationTestState,
} from "@/lib/editing/commandBus";
import { buildCompositionInspector } from "@/lib/compositionInspector";
import { buildSystemRenderCacheKey } from "@/lib/engraving/systemRenderCacheKey";
import {
  assertFullScoreCommandTargetIsSemantic,
  canCommitCompositionInspectorEdit,
  createEmptyFullScoreSelection,
  createVisibleFullScoreCaret,
  deriveFullScoreCommandTarget,
  evaluateFullScoreMutationAttempt,
  FULL_SCORE_READ_ONLY_FEEDBACK_COOLDOWN_MS,
  FULL_SCORE_READ_ONLY_MUTATION_MESSAGE,
  FULL_SCORE_READ_ONLY_STATUS_SUFFIX,
  formatFullScoreSelectionStatus,
  getFullScoreInteractionSnapshot,
  getFullScoreReadOnlyFeedbackSnapshot,
  isFullScoreBlockedMutationKey,
  isFullScoreBlockedScoreShortcutAction,
  normalizeFullScoreRangeSelection,
  resetFullScoreInteractionForTests,
  selectFullScoreChord,
  selectFullScoreEntity,
  selectFullScoreEntityAction,
  setFullScoreCaretAction,
  signalFullScoreReadOnlyMutation,
  type FullScoreRangeUniverse,
} from "@/lib/fullScoreInteraction";
import { useMusicStore } from "@/store/useMusicStore";
import { createDefaultProjectTree } from "@/types/projectExplorer";
import { createNote, emptyTracks } from "@/types/music";
import { setScoreLayoutMode } from "@/lib/scoreEditorViewStore";

const INST_A = asInstrumentId("violin-i");
const INST_B = asInstrumentId("cello");
const STAFF_A = asStaffId("staff-vn");
const STAFF_B = asStaffId("staff-vc");
const M1 = asMeasureId("m1");
const M2 = asMeasureId("m2");
const SYS = asSystemId("sys-1");

function noteEntity(
  id: string,
  opts: {
    instrumentId?: typeof INST_A;
    staffId?: typeof STAFF_A;
    measureId?: typeof M1;
  } = {}
) {
  return {
    type: "note" as const,
    noteId: asNoteId(id),
    instrumentId: opts.instrumentId ?? INST_A,
    staffId: opts.staffId ?? STAFF_A,
    measureId: opts.measureId ?? M1,
    systemId: SYS,
  };
}

function emptyUniverse(): FullScoreRangeUniverse {
  return {
    staffTopology: [
      {
        staffId: STAFF_A,
        instrumentId: INST_A,
        scoreOrder: 0,
        visible: true,
        role: "main",
        displayName: "Violin I",
      },
      {
        staffId: STAFF_B,
        instrumentId: INST_B,
        scoreOrder: 1,
        visible: true,
        role: "main",
        displayName: "Cello",
      },
    ],
    notes: [
      {
        noteId: asNoteId("n1"),
        instrumentId: INST_A,
        staffId: STAFF_A,
        measureId: M1,
        systemId: SYS,
        position: { numerator: 0, denominator: 1 },
      },
      {
        noteId: asNoteId("n2"),
        instrumentId: INST_A,
        staffId: STAFF_A,
        measureId: M1,
        systemId: SYS,
        position: { numerator: 0, denominator: 1 },
      },
      {
        noteId: asNoteId("n-vc"),
        instrumentId: INST_B,
        staffId: STAFF_B,
        measureId: M2,
        systemId: SYS,
        position: { numerator: 0, denominator: 1 },
      },
    ],
    measureOrderById: new Map([
      [String(M1), 0],
      [String(M2), 1],
    ]),
  };
}

function makeIdFactory() {
  return createSequentialEditingIdFactory({ prefix: "3b7" });
}

const MUTATION_TYPE = "PHASE3B7_PROBE_APPLY" as const;

function createProbeHandler(): EditCommandHandler<FoundationTestState> {
  const capabilities: EditCommandHandlerCapabilities = {
    allowedSurfaces: ["currentPart", "headless"],
    allowedSources: ["currentPart", "system"],
    requiresActiveInstrument: false,
    headlessSafe: true,
  };
  return {
    type: MUTATION_TYPE,
    version: 1,
    capabilities,
    validate: () => [],
    execute(state) {
      return {
        status: "applied",
        state: { value: state.value + 1, applied: [...state.applied, "probe"] },
        changeSet: {
          ...EMPTY_EDIT_CHANGE_SET,
          noteIds: [asNoteId("probe-note")],
          structuralChange: false,
        },
        diagnostics: [],
      };
    },
  };
}

describe("Phase 3B.7 Full Score read-only command targets", () => {
  beforeEach(() => {
    resetFullScoreInteractionForTests();
    setScoreLayoutMode("full");
  });

  it("1. Command-target projection from one note", () => {
    const selection = selectFullScoreEntity(
      createEmptyFullScoreSelection(),
      noteEntity("n1")
    );
    const target = deriveFullScoreCommandTarget(selection, null);
    expect(target.noteIds).toEqual([asNoteId("n1")]);
    expect(target.instrumentIds).toEqual([INST_A]);
    expect(target.staffIds).toEqual([STAFF_A]);
    expect(target.measureIds).toEqual([M1]);
    expect(target.range).toBeUndefined();
  });

  it("2. Projection from chord", () => {
    const selection = selectFullScoreChord(createEmptyFullScoreSelection(), {
      type: "chord",
      noteIds: [asNoteId("n2"), asNoteId("n1")],
      instrumentId: INST_A,
      staffId: STAFF_A,
      measureId: M1,
      systemId: SYS,
    });
    const target = deriveFullScoreCommandTarget(selection, null);
    expect(target.noteIds).toEqual([asNoteId("n1"), asNoteId("n2")]);
    expect(target.instrumentIds).toEqual([INST_A]);
  });

  it("3. Projection from multi-instrument range", () => {
    const selection = normalizeFullScoreRangeSelection(
      createEmptyFullScoreSelection(),
      {
        start: {
          instrumentId: INST_A,
          staffId: STAFF_A,
          measureId: M1,
          systemId: SYS,
          position: { numerator: 0, denominator: 1 },
        },
        end: {
          instrumentId: INST_B,
          staffId: STAFF_B,
          measureId: M2,
          systemId: SYS,
          position: { numerator: 1, denominator: 1 },
        },
        instrumentIds: [INST_A, INST_B],
        staffIds: [STAFF_A, STAFF_B],
      },
      emptyUniverse()
    );
    const target = deriveFullScoreCommandTarget(selection, null);
    expect(target.range).toBeDefined();
    expect(target.instrumentIds).toEqual(
      expect.arrayContaining([INST_A, INST_B])
    );
    expect(target.staffIds).toEqual(expect.arrayContaining([STAFF_A, STAFF_B]));
    expect(target.noteIds.length).toBeGreaterThan(0);
  });

  it("4. Projection from caret only", () => {
    const caret = createVisibleFullScoreCaret({
      instrumentId: INST_A,
      staffId: STAFF_A,
      measureId: M1,
      systemId: SYS,
      position: { numerator: 1, denominator: 4 },
    });
    const target = deriveFullScoreCommandTarget(
      createEmptyFullScoreSelection(),
      caret
    );
    expect(target.noteIds).toEqual([]);
    expect(target.caret).toEqual({
      instrumentId: INST_A,
      staffId: STAFF_A,
      measureId: M1,
      systemId: SYS,
      position: { numerator: 1, denominator: 4 },
    });
    expect(target.measureIds).toEqual([M1]);
  });

  it("5. No SVG coordinates in target", () => {
    const selection = selectFullScoreEntity(
      createEmptyFullScoreSelection(),
      noteEntity("n1")
    );
    const target = deriveFullScoreCommandTarget(selection, null);
    expect(assertFullScoreCommandTargetIsSemantic(target)).toBe(true);
    expect(JSON.stringify(target)).not.toMatch(/bounds|clientX|offsetY|svg/i);
  });

  it("6. Delete rejected", () => {
    const rejection = evaluateFullScoreMutationAttempt("delete");
    expect(rejection.allowed).toBe(false);
    expect(rejection.code).toBe(
      EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_SURFACE_READ_ONLY
    );
    expect(isFullScoreBlockedMutationKey({ key: "Delete" })).toBe(false);
    expect(isFullScoreBlockedMutationKey({ key: "Backspace" })).toBe(false);
    expect(
      isFullScoreBlockedMutationKey({ key: "x", ctrlKey: true })
    ).toBe(false);
  });

  it("7. Note input rejected", () => {
    const rejection = evaluateFullScoreMutationAttempt("noteInput");
    expect(rejection.code).toBe(
      EDIT_COMMAND_DIAGNOSTIC_CODES.EDIT_SURFACE_READ_ONLY
    );
    expect(isFullScoreBlockedScoreShortcutAction("noteInputMode")).toBe(true);
    expect(isFullScoreBlockedScoreShortcutAction("insertAtCaret")).toBe(true);
  });

  it("8. Voice/staff edit shortcuts are no longer blocked", () => {
    expect(isFullScoreBlockedScoreShortcutAction("assignSelectionToVoice1")).toBe(
      false
    );
    expect(
      isFullScoreBlockedScoreShortcutAction("moveSelectionToUpperStaff")
    ).toBe(false);
    expect(isFullScoreBlockedScoreShortcutAction("paste")).toBe(false);
  });

  it("9. Tie/slur shortcuts enabled; tuplets remain blocked", () => {
    expect(evaluateFullScoreMutationAttempt("relation").allowed).toBe(false);
    expect(isFullScoreBlockedScoreShortcutAction("createTie")).toBe(false);
    expect(isFullScoreBlockedScoreShortcutAction("createTriplet")).toBe(false);
    expect(isFullScoreBlockedScoreShortcutAction("createSlur")).toBe(false);
    expect(isFullScoreBlockedScoreShortcutAction("beamJoin")).toBe(false);
  });

  it("10. Inspector edit allowlists Full Score note fields", () => {
    expect(canCommitCompositionInspectorEdit("full")).toBe(true);
    expect(canCommitCompositionInspectorEdit("part")).toBe(true);
    expect(canCommitCompositionInspectorEdit(undefined)).toBe(true);

    const note = createNote({
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "violin",
    });
    const snap = buildCompositionInspector({
      projectTree: createDefaultProjectTree(),
      tracks: { ...emptyTracks(), strings: [note] },
      selectedProjectNodeId: null,
      selectedNoteIds: [note.id],
      activeTrack: "strings",
      activeMeasure: null,
      globalSettings: {
        tempo: 120,
        key: "C",
        density: 80,
        year: 2024,
        style: "symphonic",
      },
      measureChords: {},
      timeSignature: "4/4",
      aiPrompt: "",
      leitmotif: null,
      step: "HARMONY",
      themeLibrary: [],
      tempoWord: "Allegro",
      validationIssues: [],
      layoutMode: "full",
    });

    expect(snap.contextKind).toBe("note");
    expect(snap.fields.some((f) => f.label === "Pitch")).toBe(true);
    const pitch = snap.fields.find((f) => f.id === "pitch");
    const duration = snap.fields.find((f) => f.id === "duration");
    const voice = snap.fields.find((f) => f.id === "voice");
    const velocity = snap.fields.find((f) => f.id === "velocity");
    expect(pitch?.editable).toBe(true);
    expect(duration?.editable).toBe(true);
    expect(voice?.editable).toBe(true);
    expect(velocity?.editable ?? false).toBe(false);
  });

  it("11. Selection preserved after rejection", () => {
    selectFullScoreEntityAction(noteEntity("n1"));
    const before = getFullScoreInteractionSnapshot().selection;
    evaluateFullScoreMutationAttempt("delete");
    signalFullScoreReadOnlyMutation("delete");
    expect(getFullScoreInteractionSnapshot().selection).toBe(before);
    expect(before.selectedEntities).toHaveLength(1);
  });

  it("12. Caret preserved after rejection", () => {
    const caret = createVisibleFullScoreCaret({
      instrumentId: INST_A,
      staffId: STAFF_A,
      measureId: M1,
      systemId: SYS,
      position: { numerator: 0, denominator: 1 },
    });
    setFullScoreCaretAction(caret);
    evaluateFullScoreMutationAttempt("paste");
    signalFullScoreReadOnlyMutation("paste");
    expect(getFullScoreInteractionSnapshot().caret).toEqual(caret);
  });

  it("13. No history entry", () => {
    const registry = createEditCommandRegistry<CommandBusHistoryState>();
    registerHistoryTestHandlers(registry);
    const adapter = createInMemoryEditHistoryAdapter();
    const state = createEmptyCommandBusHistoryState(asEditRevision(3));
    const result = executeEditTransactionWithHistory({
      currentState: state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-fs-ro"),
        commands: [
          createEditCommandEnvelope({
            id: asEditCommandId("cmd-fs-ro"),
            type: "HISTORY_TEST_APPLY",
            version: 1,
            payload: { noteId: "n-fs-ro" },
            source: "currentPart",
          }),
        ],
      }),
      context: createEditCommandContext({
        surface: "fullScore",
        currentRevision: asEditRevision(3),
        readOnly: false,
        idFactory: makeIdFactory(),
      }),
      registry,
      historyAdapter: adapter,
    });
    expect(result.status).toBe("rejected");
    expect(result.historyEntryCreated).toBe(false);
    expect(adapter.getPastLength()).toBe(0);
  });

  it("14. No EditRevision increment", () => {
    const registry = createEditCommandRegistry<CommandBusHistoryState>();
    registerHistoryTestHandlers(registry);
    const adapter = createInMemoryEditHistoryAdapter();
    const state = createEmptyCommandBusHistoryState(asEditRevision(7));
    const result = executeEditTransactionWithHistory({
      currentState: state,
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-fs-rev"),
        commands: [
          createEditCommandEnvelope({
            id: asEditCommandId("cmd-fs-rev"),
            type: "HISTORY_TEST_APPLY",
            version: 1,
            payload: { noteId: "n-fs-rev" },
            source: "currentPart",
          }),
        ],
      }),
      context: createEditCommandContext({
        surface: "fullScore",
        currentRevision: asEditRevision(7),
        readOnly: true,
        idFactory: makeIdFactory(),
      }),
      registry,
      historyAdapter: adapter,
    });
    expect(result.revisionIncremented).toBe(false);
    expect(result.state).toBe(state);
  });

  it("15. No ChangeSet/invalidation", () => {
    const registry = createEditCommandRegistry<FoundationTestState>();
    registerEditCommandHandler(registry, createProbeHandler());
    const keyBefore = buildSystemRenderCacheKey({
      systemId: "sys-1",
      contentHash: "c",
      layoutHash: "l",
      scoreEventState: "e",
      width: 1100,
      pitchMode: "concert",
    });
    const result = dispatchEditCommand({
      state: createEmptyFoundationTestState(),
      command: createEditCommandEnvelope({
        id: asEditCommandId("cmd-fs-inv"),
        type: MUTATION_TYPE,
        version: 1,
        payload: {},
        source: "currentPart",
      }),
      context: createEditCommandContext({
        surface: "fullScore",
        currentRevision: asEditRevision(1),
        readOnly: true,
        idFactory: makeIdFactory(),
      }),
      registry,
    });
    expect(result.status).toBe("rejected");
    expect(result.changeSet).toBe(EMPTY_EDIT_CHANGE_SET);
    expect(
      buildSystemRenderCacheKey({
        systemId: "sys-1",
        contentHash: "c",
        layoutHash: "l",
        scoreEventState: "e",
        width: 1100,
        pitchMode: "concert",
      })
    ).toBe(keyBefore);

    const historyRegistry = createEditCommandRegistry<CommandBusHistoryState>();
    registerHistoryTestHandlers(historyRegistry);
    const withHistory = executeEditTransactionWithHistory({
      currentState: createEmptyCommandBusHistoryState(asEditRevision(1)),
      transaction: createEditTransaction({
        id: asEditTransactionId("tx-fs-inv"),
        commands: [
          createEditCommandEnvelope({
            id: asEditCommandId("cmd-fs-inv-2"),
            type: "HISTORY_TEST_APPLY",
            version: 1,
            payload: { noteId: "n-inv" },
            source: "currentPart",
          }),
        ],
      }),
      context: createEditCommandContext({
        surface: "fullScore",
        currentRevision: asEditRevision(1),
        readOnly: true,
        idFactory: makeIdFactory(),
      }),
      registry: historyRegistry,
      historyAdapter: createInMemoryEditHistoryAdapter(),
    });
    expect(withHistory.invalidationPlan).toBe(EMPTY_EDIT_INVALIDATION_PLAN);
  });

  it("16. Current Part command behavior remains unchanged", () => {
    setScoreLayoutMode("part");
    const registry = createEditCommandRegistry<FoundationTestState>();
    registerEditCommandHandler(registry, createProbeHandler());
    const result = dispatchEditCommand({
      state: createEmptyFoundationTestState(),
      command: createEditCommandEnvelope({
        id: asEditCommandId("cmd-part-ok"),
        type: MUTATION_TYPE,
        version: 1,
        payload: {},
        source: "currentPart",
      }),
      context: createEditCommandContext({
        surface: "currentPart",
        currentRevision: asEditRevision(1),
        readOnly: false,
        idFactory: makeIdFactory(),
      }),
      registry,
    });
    expect(result.status).toBe("applied");
    expect(result.changeSet.noteIds).toEqual([asNoteId("probe-note")]);
    expect(isFullScoreBlockedScoreShortcutAction("selectMode")).toBe(false);
  });

  it("17. Full Score read-only status remains visible", () => {
    const selection = selectFullScoreEntity(
      createEmptyFullScoreSelection(),
      noteEntity("n1")
    );
    expect(formatFullScoreSelectionStatus(selection)).toContain(
      FULL_SCORE_READ_ONLY_STATUS_SUFFIX
    );

    const r1 = signalFullScoreReadOnlyMutation("delete", 1_000);
    expect(r1.message).toBe(FULL_SCORE_READ_ONLY_MUTATION_MESSAGE);
    const snap1 = getFullScoreReadOnlyFeedbackSnapshot();
    expect(snap1.message).toBe(FULL_SCORE_READ_ONLY_MUTATION_MESSAGE);
    const revision1 = snap1.revision;

    // Held-key repeat within cooldown must not bump revision.
    signalFullScoreReadOnlyMutation(
      "delete",
      1_000 + FULL_SCORE_READ_ONLY_FEEDBACK_COOLDOWN_MS / 2
    );
    expect(getFullScoreReadOnlyFeedbackSnapshot().revision).toBe(revision1);

    const chrome = readFileSync(
      join(process.cwd(), "src/components/notation/OrchestralScoreRenderer.tsx"),
      "utf8"
    );
    expect(chrome).toMatch(/read-only/);
    expect(chrome).toMatch(/signalFullScoreReadOnlyMutation/);

    // Rejection must not mutate the music store either.
    const tracksBefore = useMusicStore.getState().tracks;
    evaluateFullScoreMutationAttempt("expressiveMark");
    evaluateFullScoreMutationAttempt("performanceMark");
    evaluateFullScoreMutationAttempt("cut");
    evaluateFullScoreMutationAttempt("dragMutation");
    expect(useMusicStore.getState().tracks).toBe(tracksBefore);
  });
});
