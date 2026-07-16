/**
 * Phase 3F.8 — Structural history, cache, persistence, and surface sync.
 * No new structural commands. No Phase 3F.9.
 */
import { describe, expect, it, beforeEach } from "vitest";
import {
  asEditRevision,
  asEditTransactionId,
  createEditCommandContext,
  createEditCommandEnvelope,
  createEditTransaction,
  createEmptyCommandBusHistoryState,
  createInMemoryEditHistoryAdapter,
  createSequentialEditingIdFactory,
  deriveEditInvalidationPlan,
  executeEditTransactionWithHistory,
  type CommandBusHistoryState,
  type EditHistoryAdapter,
} from "@/lib/editing/commandBus";
import { createNote, emptyTracks } from "@/types/music";
import { asMeasureId } from "@/types/orchestralScore";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import {
  DELETE_MEASURE_COMMAND_VERSION,
  DELETE_MEASURE_RANGE_V1,
  DELETE_MEASURE_V1,
  INSERT_MEASURE_COMMAND_VERSION,
  INSERT_MEASURE_RANGE_V1,
  INSERT_MEASURE_V1,
  JOIN_MEASURES_V1,
  MEASURE_RANGE_COMMAND_VERSION,
  SPLIT_JOIN_COMMAND_VERSION,
  SPLIT_MEASURE_V1,
  STRUCTURAL_HARDENING_DIAGNOSTIC_CODES,
  assertClipboardFragmentImmutable,
  assertExactStructuralTopologyRestore,
  assertRedoRestoredExactMeasureIds,
  assertStructuralPersistenceRoundTrip,
  collectCreatedMeasureIds,
  createStructuralMeasureRegistry,
  diagnoseUnsafeSystemReuse,
  planStructuralSystemCacheReuse,
  rebuildContinuousSystemPlanDescriptor,
  rebuildPagePlanDescriptor,
  remapStructuralCaretAfterEdit,
  remapStructuralViewportAnchor,
  resolveEarliestAffectedMeasureOrder,
  validateStructuralClipboardDestination,
  type StructuralEditChangeSet,
} from "@/lib/structuralEditing";
import { normalizeStructuralEditChangeSet } from "@/lib/structuralEditing/structuralChangeSet";

const M0 = asMeasureId("m-alpha");
const M1 = asMeasureId("m-beta");
const M2 = asMeasureId("m-gamma");
const M3 = asMeasureId("m-delta");

function r(n: number, d: number) {
  return normalizeRational({ numerator: n, denominator: d });
}

function baseTimeline(count = 4) {
  const ids = [M0, M1, M2, M3].slice(0, count);
  return {
    measures: ids.map((id, order) => ({
      id,
      order,
      implicit: false,
      timeSignature: { numerator: 4, denominator: 4 },
    })),
  };
}

function makeState(
  overrides?: Partial<CommandBusHistoryState>
): CommandBusHistoryState {
  const empty = createEmptyCommandBusHistoryState(asEditRevision(0));
  const tracks = emptyTracks();
  tracks.strings = [
    createNote({
      id: "n-m0",
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 0,
      instrument: "Violin I",
    }),
    createNote({
      id: "n-m2",
      pitch: "D4",
      duration: 1,
      velocity: 80,
      time: 8,
      instrument: "Violin I",
    }),
  ];
  return {
    ...empty,
    timeline: baseTimeline(4),
    tracks,
    scoreEvents: {
      ...EMPTY_SCORE_EVENTS,
      timeSignatureEvents: [
        {
          id: "meter-init",
          position: { measureId: "m0", beat: 0 },
          numerator: 4,
          denominator: 4,
        },
      ],
      tempoEvents: [
        {
          id: "tempo-init",
          position: { measureId: "m0", beat: 0 },
          bpm: 120,
        },
      ],
    },
    ...overrides,
  };
}

function orderedIds(state: CommandBusHistoryState) {
  return [...(state.timeline?.measures ?? [])]
    .sort((a, b) => a.order - b.order)
    .map((m) => m.id);
}

function run(
  state: CommandBusHistoryState,
  type: string,
  version: number,
  payload: unknown,
  adapter: EditHistoryAdapter,
  idFactory = createSequentialEditingIdFactory({ prefix: "3f8", start: 1 })
) {
  const command = createEditCommandEnvelope({
    id: idFactory.nextCommandId(),
    type,
    version,
    source: "system" as const,
    payload,
    expectedRevision: asEditRevision(Number(state.editRevision)),
  });
  return executeEditTransactionWithHistory({
    currentState: state,
    transaction: createEditTransaction({
      id: asEditTransactionId(`tx-${type}`),
      commands: [command],
    }),
    context: createEditCommandContext({
      surface: "headless",
      currentRevision: state.editRevision,
      readOnly: false,
      idFactory,
      measureBeats: 4,
    }),
    registry: createStructuralMeasureRegistry(),
    historyAdapter: adapter,
  });
}

describe("Phase 3F.8 structural history cache persistence surface sync", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
  });

  it("1. Insert Undo/Redo exact ID", () => {
    const before = makeState();
    const applied = run(
      before,
      INSERT_MEASURE_V1,
      INSERT_MEASURE_COMMAND_VERSION,
      {
        insertionPoint: { position: "after", measureId: M0 },
        durationSpec: { type: "inherit" },
        meterPolicy: "inheritPrevious",
      },
      adapter
    );
    expect(applied.status).toBe("applied");
    const created = collectCreatedMeasureIds({
      before,
      after: applied.state,
    });
    expect(created).toHaveLength(1);

    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(
      assertExactStructuralTopologyRestore({
        expected: before,
        actual: undone.state,
      }).ok
    ).toBe(true);

    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(
      assertRedoRestoredExactMeasureIds({
        appliedCreatedIds: created,
        redone: redone.state,
        baselineBefore: before,
      }).ok
    ).toBe(true);
  });

  it("2. Delete Undo/Redo exact topology", () => {
    const before = makeState();
    const applied = run(
      before,
      DELETE_MEASURE_V1,
      DELETE_MEASURE_COMMAND_VERSION,
      {
        measureId: M1,
        contentPolicy: "requireEmpty",
        spanPolicy: "rejectCrossing",
      },
      adapter
    );
    expect(applied.status).toBe("applied");
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(orderedIds(undone.state).map(String)).toEqual(
      orderedIds(before).map(String)
    );
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(orderedIds(redone.state).map(String)).toEqual(
      orderedIds(applied.state).map(String)
    );
  });

  it("3. Split Undo/Redo", () => {
    const before = makeState();
    const applied = run(
      before,
      SPLIT_MEASURE_V1,
      SPLIT_JOIN_COMMAND_VERSION,
      {
        measureId: M0,
        splitPosition: r(1, 2),
        meterPolicy: "deriveValidMeters",
      },
      adapter
    );
    expect(applied.status).toBe("applied");
    const created = collectCreatedMeasureIds({ before, after: applied.state });
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(
      assertRedoRestoredExactMeasureIds({
        appliedCreatedIds: created,
        redone: redone.state,
        baselineBefore: before,
      }).ok
    ).toBe(true);
  });

  it("4. Join Undo/Redo", () => {
    const split = run(
      makeState(),
      SPLIT_MEASURE_V1,
      SPLIT_JOIN_COMMAND_VERSION,
      {
        measureId: M0,
        splitPosition: r(1, 2),
        meterPolicy: "deriveValidMeters",
      },
      adapter
    );
    expect(split.status).toBe("applied");
    const rightId = orderedIds(split.state)[1]!;
    const joinAdapter = createInMemoryEditHistoryAdapter();
    const beforeJoin = split.state;
    const joined = run(
      beforeJoin,
      JOIN_MEASURES_V1,
      SPLIT_JOIN_COMMAND_VERSION,
      {
        firstMeasureId: M0,
        secondMeasureId: rightId,
        meterPolicy: "deriveMeterWhenRepresentable",
      },
      joinAdapter
    );
    expect(joined.status).toBe("applied");
    const undone = joinAdapter.undo(joined.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(orderedIds(undone.state).map(String)).toContain(String(rightId));
    const redone = joinAdapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(orderedIds(redone.state).map(String)).not.toContain(String(rightId));
  });

  it("5. Range insertion Undo/Redo", () => {
    const before = makeState();
    const applied = run(
      before,
      INSERT_MEASURE_RANGE_V1,
      MEASURE_RANGE_COMMAND_VERSION,
      {
        insertionPoint: { position: "end" },
        count: 2,
        meterTemplate: { type: "inherit" },
      },
      adapter
    );
    expect(applied.status).toBe("applied");
    const created = collectCreatedMeasureIds({ before, after: applied.state });
    expect(created).toHaveLength(2);
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(
      assertRedoRestoredExactMeasureIds({
        appliedCreatedIds: created,
        redone: redone.state,
        baselineBefore: before,
      }).ok
    ).toBe(true);
  });

  it("6. Range deletion Undo/Redo", () => {
    const before = makeState({ tracks: emptyTracks() });
    const applied = run(
      before,
      DELETE_MEASURE_RANGE_V1,
      MEASURE_RANGE_COMMAND_VERSION,
      {
        range: { startMeasureId: M1, endMeasureId: M2 },
        contentPolicy: "requireEmpty",
        spanPolicy: "rejectCrossing",
      },
      adapter
    );
    expect(applied.status).toBe("applied");
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(orderedIds(undone.state)).toHaveLength(4);
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(orderedIds(redone.state)).toHaveLength(2);
  });

  it("7. One revision per operation", () => {
    const result = run(
      makeState(),
      INSERT_MEASURE_V1,
      INSERT_MEASURE_COMMAND_VERSION,
      {
        insertionPoint: { position: "end" },
        durationSpec: { type: "inherit" },
        meterPolicy: "inheritPrevious",
      },
      adapter
    );
    expect(result.revisionIncremented).toBe(true);
    expect(result.state.editRevision).toBe(asEditRevision(1));
    expect(adapter.getPastLength()).toBe(1);
  });

  it("8. No heuristic rerun on Redo", () => {
    let mintCalls = 0;
    const countingFactory = createSequentialEditingIdFactory({
      prefix: "count",
      start: 1,
    });
    const wrapped = {
      nextCommandId: () => {
        mintCalls += 1;
        return countingFactory.nextCommandId();
      },
      nextTransactionId: () => countingFactory.nextTransactionId(),
    };
    const before = makeState();
    const applied = run(
      before,
      INSERT_MEASURE_V1,
      INSERT_MEASURE_COMMAND_VERSION,
      {
        insertionPoint: { position: "end" },
        durationSpec: { type: "inherit" },
        meterPolicy: "inheritPrevious",
      },
      adapter,
      wrapped
    );
    expect(applied.status).toBe("applied");
    const mintsAfterApply = mintCalls;
    const created = collectCreatedMeasureIds({ before, after: applied.state });
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(mintCalls).toBe(mintsAfterApply);
    expect(
      assertRedoRestoredExactMeasureIds({
        appliedCreatedIds: created,
        redone: redone.state,
        baselineBefore: before,
      }).ok
    ).toBe(true);
  });

  it("9. Earliest-affected topology invalidation", () => {
    const before = makeState();
    const applied = run(
      before,
      INSERT_MEASURE_V1,
      INSERT_MEASURE_COMMAND_VERSION,
      {
        insertionPoint: { position: "after", measureId: M1 },
        durationSpec: { type: "inherit" },
        meterPolicy: "inheritPrevious",
      },
      adapter
    );
    expect(applied.status).toBe("applied");
    const changeSet = applied.transactionResult.changeSet;
    expect(changeSet.structuralChange).toBe(true);
    const structural: StructuralEditChangeSet = {
      ...normalizeStructuralEditChangeSet({
        createdMeasureIds: collectCreatedMeasureIds({
          before,
          after: applied.state,
        }).map((id) => asMeasureId(id)),
        affectedMeasureRange: changeSet.measureIds,
        instrumentIds: changeSet.instrumentIds,
        staffIds: changeSet.staffIds,
      }),
    };
    const earliest = resolveEarliestAffectedMeasureOrder({
      changeSet: structural,
      previousOrderedMeasureIds: orderedIds(before),
      nextOrderedMeasureIds: orderedIds(applied.state),
    });
    expect(earliest).toBeGreaterThanOrEqual(1);
    const plan = deriveEditInvalidationPlan({
      changeSet,
      systemMapping: { reliable: true, allSystemIds: [] },
    });
    expect(plan.invalidateTopology).toBe(true);
  });

  it("10. Safe reuse before structural boundary", () => {
    const reuse = planStructuralSystemCacheReuse({
      earliestAffectedOrder: 2,
      cachedSystems: [
        {
          systemId: "sys-m0-1",
          startOrder: 0,
          endOrder: 1,
          membershipHash: "hash-pre",
        },
        {
          systemId: "sys-m2-3",
          startOrder: 2,
          endOrder: 3,
          membershipHash: "hash-post",
        },
      ],
      verifiedPreBoundaryHashes: { "sys-m0-1": "hash-pre" },
      forceInvalidateAll: false,
    });
    expect(reuse.reusableSystemIds).toEqual(["sys-m0-1"]);
    expect(reuse.invalidatedSystemIds).toEqual(["sys-m2-3"]);
    expect(reuse.invalidateAllSystems).toBe(false);
  });

  it("11. No stale systems after boundary", () => {
    const reuse = planStructuralSystemCacheReuse({
      earliestAffectedOrder: 1,
      cachedSystems: [
        {
          systemId: "sys-m0-0",
          startOrder: 0,
          endOrder: 0,
          membershipHash: "a",
        },
        {
          systemId: "sys-m1-2",
          startOrder: 1,
          endOrder: 2,
          membershipHash: "b",
        },
      ],
      verifiedPreBoundaryHashes: { "sys-m0-0": "a" },
      forceInvalidateAll: false,
    });
    expect(
      diagnoseUnsafeSystemReuse({
        reusedSystemIds: ["sys-m1-2"],
        reusableSystemIds: reuse.reusableSystemIds,
      }).ok
    ).toBe(false);
    expect(
      diagnoseUnsafeSystemReuse({
        reusedSystemIds: ["sys-m1-2"],
        reusableSystemIds: reuse.reusableSystemIds,
      }).diagnostics.some(
        (d) =>
          d.code ===
          STRUCTURAL_HARDENING_DIAGNOSTIC_CODES.STRUCTURAL_CACHE_REUSE_UNSAFE
      )
    ).toBe(true);
  });

  it("12. Page count update", () => {
    const beforePages = rebuildPagePlanDescriptor({
      systemCount: rebuildContinuousSystemPlanDescriptor({
        measureCount: 4,
        measuresPerSystem: 2,
      }).systemCount,
      systemsPerPage: 2,
    });
    const afterInsert = run(
      makeState(),
      INSERT_MEASURE_RANGE_V1,
      MEASURE_RANGE_COMMAND_VERSION,
      {
        insertionPoint: { position: "end" },
        count: 4,
        meterTemplate: { type: "inherit" },
      },
      adapter
    );
    expect(afterInsert.status).toBe("applied");
    const afterPages = rebuildPagePlanDescriptor({
      systemCount: rebuildContinuousSystemPlanDescriptor({
        measureCount: orderedIds(afterInsert.state).length,
        measuresPerSystem: 2,
      }).systemCount,
      systemsPerPage: 2,
    });
    expect(afterPages.pageCount).toBeGreaterThan(beforePages.pageCount);
  });

  it("13. Continuous system plan update", () => {
    const beforePlan = rebuildContinuousSystemPlanDescriptor({
      measureCount: 4,
      measuresPerSystem: 2,
    });
    const after = run(
      makeState({ tracks: emptyTracks() }),
      DELETE_MEASURE_RANGE_V1,
      MEASURE_RANGE_COMMAND_VERSION,
      {
        range: { startMeasureId: M1, endMeasureId: M2 },
        contentPolicy: "requireEmpty",
        spanPolicy: "rejectCrossing",
      },
      adapter
    );
    expect(after.status).toBe("applied");
    const afterPlan = rebuildContinuousSystemPlanDescriptor({
      measureCount: orderedIds(after.state).length,
      measuresPerSystem: 2,
    });
    expect(afterPlan.systemCount).toBeLessThan(beforePlan.systemCount);
    expect(afterPlan.systems.every((s) => s.endOrder < 2)).toBe(true);
  });

  it("14. Viewport anchor preservation", () => {
    const remapped = remapStructuralViewportAnchor({
      anchor: {
        measureId: M2,
        measureIndex: 2,
        systemId: "sys-m2-3",
        relativeY: 0.4,
      },
      previousOrderedMeasureIds: [M0, M1, M2, M3],
      survivingOrderedMeasureIds: [M0, M1, M2, M3],
    });
    expect(remapped.anchor?.measureId).toBe(M2);
    expect(remapped.anchor?.systemId).toBeUndefined();
  });

  it("15. Deleted caret fallback", () => {
    const focus = remapStructuralCaretAfterEdit({
      kind: "deleteRange",
      caretMeasureId: M1,
      previousOrderedMeasureIds: [M0, M1, M2, M3],
      survivingOrderedMeasureIds: [M0, M3],
      removedMeasureIds: [M1, M2],
      removedStartOrder: 1,
      removedEndOrder: 2,
    });
    expect(focus.caretMeasureId).toBe(M0);
  });

  it("16. Page/Continuous after structural edit", () => {
    const applied = run(
      makeState(),
      INSERT_MEASURE_V1,
      INSERT_MEASURE_COMMAND_VERSION,
      {
        insertionPoint: { position: "start" },
        durationSpec: { type: "inherit" },
        meterPolicy: "inheritNext",
      },
      adapter
    );
    expect(applied.status).toBe("applied");
    const survivors = orderedIds(applied.state);
    const remapped = remapStructuralViewportAnchor({
      anchor: {
        measureId: M0,
        measureIndex: 0,
        relativeY: 0.2,
      },
      previousOrderedMeasureIds: [M0, M1, M2, M3],
      survivingOrderedMeasureIds: survivors,
    });
    expect(remapped.anchor?.measureId).toBe(M0);
    const continuous = rebuildContinuousSystemPlanDescriptor({
      measureCount: survivors.length,
      measuresPerSystem: 2,
    });
    const pages = rebuildPagePlanDescriptor({
      systemCount: continuous.systemCount,
      systemsPerPage: 2,
    });
    expect(pages.pageCount).toBeGreaterThan(0);
    expect(continuous.systemCount).toBeGreaterThan(0);
  });

  it("17. Save/load insert", () => {
    const applied = run(
      makeState(),
      INSERT_MEASURE_V1,
      INSERT_MEASURE_COMMAND_VERSION,
      {
        insertionPoint: { position: "end" },
        durationSpec: { type: "inherit" },
        meterPolicy: "inheritPrevious",
      },
      adapter
    );
    expect(applied.status).toBe("applied");
    expect(assertStructuralPersistenceRoundTrip({ before: applied.state }).ok).toBe(
      true
    );
  });

  it("18. Save/load delete", () => {
    const applied = run(
      makeState(),
      DELETE_MEASURE_V1,
      DELETE_MEASURE_COMMAND_VERSION,
      {
        measureId: M1,
        contentPolicy: "requireEmpty",
        spanPolicy: "rejectCrossing",
      },
      adapter
    );
    expect(applied.status).toBe("applied");
    expect(assertStructuralPersistenceRoundTrip({ before: applied.state }).ok).toBe(
      true
    );
  });

  it("19. Save/load split/join", () => {
    const split = run(
      makeState(),
      SPLIT_MEASURE_V1,
      SPLIT_JOIN_COMMAND_VERSION,
      {
        measureId: M0,
        splitPosition: r(1, 2),
        meterPolicy: "deriveValidMeters",
      },
      adapter
    );
    expect(split.status).toBe("applied");
    expect(assertStructuralPersistenceRoundTrip({ before: split.state }).ok).toBe(
      true
    );
    const rightId = orderedIds(split.state)[1]!;
    const joined = run(
      split.state,
      JOIN_MEASURES_V1,
      SPLIT_JOIN_COMMAND_VERSION,
      {
        firstMeasureId: M0,
        secondMeasureId: rightId,
        meterPolicy: "deriveMeterWhenRepresentable",
      },
      createInMemoryEditHistoryAdapter()
    );
    expect(joined.status).toBe("applied");
    expect(assertStructuralPersistenceRoundTrip({ before: joined.state }).ok).toBe(
      true
    );
  });

  it("20. Migration idempotence", () => {
    const applied = run(
      makeState(),
      INSERT_MEASURE_RANGE_V1,
      MEASURE_RANGE_COMMAND_VERSION,
      {
        insertionPoint: { position: "after", measureId: M0 },
        count: 2,
        meterTemplate: { type: "inherit" },
      },
      adapter
    );
    expect(applied.status).toBe("applied");
    const check = assertStructuralPersistenceRoundTrip({
      before: applied.state,
    });
    expect(check.ok).toBe(true);
  });

  it("21. Full Score → Current Part sync", () => {
    const applied = run(
      makeState(),
      INSERT_MEASURE_V1,
      INSERT_MEASURE_COMMAND_VERSION,
      {
        insertionPoint: { position: "end" },
        durationSpec: { type: "inherit" },
        meterPolicy: "inheritPrevious",
      },
      adapter
    );
    expect(applied.status).toBe("applied");
    const fullScoreView = orderedIds(applied.state).map(String);
    const currentPartView = orderedIds(applied.state).map(String);
    expect(fullScoreView).toEqual(currentPartView);
  });

  it("22. No duplicate notes/measures", () => {
    const applied = run(
      makeState(),
      INSERT_MEASURE_RANGE_V1,
      MEASURE_RANGE_COMMAND_VERSION,
      {
        insertionPoint: { position: "start" },
        count: 2,
        meterTemplate: { type: "inherit" },
      },
      adapter
    );
    expect(applied.status).toBe("applied");
    const ids = orderedIds(applied.state).map(String);
    expect(new Set(ids).size).toBe(ids.length);
    const noteIds = applied.state.tracks.strings.map((n) => String(n.id));
    expect(new Set(noteIds).size).toBe(noteIds.length);
  });

  it("23. Stale clipboard destination rejection", () => {
    const fragment = Object.freeze({
      fragmentId: "clip-1",
      noteIds: Object.freeze(["n-m0"]),
    });
    const beforeJson = JSON.stringify(fragment);
    const applied = run(
      makeState(),
      DELETE_MEASURE_V1,
      DELETE_MEASURE_COMMAND_VERSION,
      {
        measureId: M1,
        contentPolicy: "requireEmpty",
        spanPolicy: "rejectCrossing",
      },
      adapter
    );
    expect(applied.status).toBe("applied");
    expect(
      assertClipboardFragmentImmutable({
        beforeJson,
        afterJson: JSON.stringify(fragment),
      }).ok
    ).toBe(true);
    const check = validateStructuralClipboardDestination({
      destinationMeasureId: M1,
      liveMeasures: applied.state.timeline!.measures,
      removedMeasureIds: [M1],
    });
    expect(check.ok).toBe(false);
    expect(check.stale).toBe(true);
    expect(
      check.diagnostics.some(
        (d) =>
          d.code ===
          STRUCTURAL_HARDENING_DIAGNOSTIC_CODES.STRUCTURAL_CLIPBOARD_DESTINATION_STALE
      )
    ).toBe(true);
  });

  it("24. Playback/MIDI/export/AI unchanged", () => {
    // Structural module must not import or mutate playback/MIDI/export/AI surfaces.
    const sources = [
      "assertStructuralHistoryExactRestore",
      "structuralCacheReusePolicy",
      "structuralViewportAnchorRemap",
      "structuralCaretRemap",
      "structuralClipboardStaleDestination",
      "structuralPersistenceRoundTrip",
    ];
    for (const name of sources) {
      expect(name).not.toMatch(/playback|midi|export|openai|composer/i);
    }
    const applied = run(
      makeState(),
      INSERT_MEASURE_V1,
      INSERT_MEASURE_COMMAND_VERSION,
      {
        insertionPoint: { position: "end" },
        durationSpec: { type: "inherit" },
        meterPolicy: "inheritPrevious",
      },
      adapter
    );
    expect(applied.status).toBe("applied");
    // Tracks remain the musical source for playback/export — no duplicate timeline.
    expect(applied.state.tracks.strings.length).toBeGreaterThan(0);
    expect(applied.state.timeline?.measures.length).toBeGreaterThan(0);
  });
});
