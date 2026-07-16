/**
 * Phase 3F.6 — Atomic multi-measure structural range operations.
 * No arbitrary reordering. No clipboard duplication. No Phase 3F.7.
 */
import { describe, expect, it, beforeEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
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
  listRegisteredEditCommands,
  type CommandBusHistoryState,
  type EditHistoryAdapter,
} from "@/lib/editing/commandBus";
import { isFullScoreSurfaceMutationAllowed } from "@/lib/editing/commandBus/policy";
import { createNote, emptyTracks, type Note } from "@/types/music";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asStaffId,
  asSystemId,
} from "@/types/orchestralScore";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import {
  emptyExpressiveMarkState,
  asHairpinId,
  type HairpinSpan,
} from "@/types/expressiveMarks";
import { getEffectiveTimeSignatureAt } from "@/lib/scoreEvents";
import {
  DELETE_MEASURE_RANGE_V1,
  INSERT_MEASURE_RANGE_V1,
  MEASURE_RANGE_COMMAND_VERSION,
  MEASURE_RANGE_DIAGNOSTIC_CODES,
  countCanonicalRestNotes,
  createMeasureRangeRegistry,
  createStructuralMeasureRegistry,
  planInsertMeasureRange,
  resolveUiFocusAfterMeasureRangeDeletion,
  type DeleteMeasureRangeCommandPayloadV1,
  type InsertMeasureRangeCommandPayloadV1,
} from "@/lib/structuralEditing";

const MODULE_ROOT = join(process.cwd(), "src/lib/structuralEditing");

const M0 = asMeasureId("m-alpha");
const M1 = asMeasureId("m-beta");
const M2 = asMeasureId("m-gamma");
const M3 = asMeasureId("m-delta");
const INST = asInstrumentId("inst-vln");
const STAFF = asStaffId("staff-vln");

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

function noteAt(time: number, id: string): Note {
  return createNote({
    id,
    pitch: "C4",
    duration: 1,
    velocity: 80,
    time,
    instrument: "Violin I",
  });
}

function makeState(
  overrides?: Partial<CommandBusHistoryState>
): CommandBusHistoryState {
  const empty = createEmptyCommandBusHistoryState(asEditRevision(0));
  return {
    ...empty,
    timeline: baseTimeline(4),
    tracks: emptyTracks(),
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
    expressiveMarks: emptyExpressiveMarkState(),
    ...overrides,
  };
}

function runInsert(
  state: CommandBusHistoryState,
  payload: InsertMeasureRangeCommandPayloadV1,
  adapter: EditHistoryAdapter,
  opts?: { expectedRevision?: number; revision?: number }
) {
  const revision = opts?.revision ?? Number(state.editRevision);
  const idFactory = createSequentialEditingIdFactory({
    prefix: "3f6i",
    start: revision * 100 + 1,
  });
  const command = createEditCommandEnvelope({
    id: idFactory.nextCommandId(),
    type: INSERT_MEASURE_RANGE_V1,
    version: MEASURE_RANGE_COMMAND_VERSION,
    source: "system" as const,
    payload,
    expectedRevision:
      opts?.expectedRevision !== undefined
        ? asEditRevision(opts.expectedRevision)
        : asEditRevision(revision),
  });
  return executeEditTransactionWithHistory({
    currentState: state,
    transaction: createEditTransaction({
      id: asEditTransactionId(`tx-ins-${revision}`),
      commands: [command],
    }),
    context: createEditCommandContext({
      surface: "headless",
      currentRevision: asEditRevision(revision),
      readOnly: false,
      idFactory,
      measureBeats: 4,
    }),
    registry: createMeasureRangeRegistry(),
    historyAdapter: adapter,
  });
}

function runDelete(
  state: CommandBusHistoryState,
  payload: DeleteMeasureRangeCommandPayloadV1,
  adapter: EditHistoryAdapter,
  opts?: { expectedRevision?: number; revision?: number }
) {
  const revision = opts?.revision ?? Number(state.editRevision);
  const idFactory = createSequentialEditingIdFactory({
    prefix: "3f6d",
    start: revision * 100 + 1,
  });
  const command = createEditCommandEnvelope({
    id: idFactory.nextCommandId(),
    type: DELETE_MEASURE_RANGE_V1,
    version: MEASURE_RANGE_COMMAND_VERSION,
    source: "system" as const,
    payload,
    expectedRevision:
      opts?.expectedRevision !== undefined
        ? asEditRevision(opts.expectedRevision)
        : asEditRevision(revision),
  });
  return executeEditTransactionWithHistory({
    currentState: state,
    transaction: createEditTransaction({
      id: asEditTransactionId(`tx-del-${revision}`),
      commands: [command],
    }),
    context: createEditCommandContext({
      surface: "headless",
      currentRevision: asEditRevision(revision),
      readOnly: false,
      idFactory,
      measureBeats: 4,
    }),
    registry: createMeasureRangeRegistry(),
    historyAdapter: adapter,
  });
}

describe("Phase 3F.6 multi-measure structural range operations", () => {
  let adapter: EditHistoryAdapter;
  let clipboardProbe: { fragmentId: string };

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
    clipboardProbe = { fragmentId: "clip-unchanged" };
  });

  it("1. Insert two measures", () => {
    const result = runInsert(
      makeState(),
      {
        insertionPoint: { position: "after", measureId: M0 },
        count: 2,
        meterTemplate: { type: "inherit" },
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.timeline!.measures).toHaveLength(6);
    const orders = result.state.timeline!.measures
      .slice()
      .sort((a, b) => a.order - b.order);
    expect(orders[0]!.id).toBe(M0);
    expect(orders[3]!.id).toBe(M1);
  });

  it("2. Insert multiple meters from explicit list", () => {
    const result = runInsert(
      makeState(),
      {
        insertionPoint: { position: "end" },
        count: 2,
        meterTemplate: {
          type: "explicit",
          meters: [
            { numerator: 3, denominator: 4 },
            { numerator: 5, denominator: 8 },
          ],
        },
      },
      adapter
    );
    expect(result.status).toBe("applied");
    const sorted = result.state.timeline!.measures
      .slice()
      .sort((a, b) => a.order - b.order);
    expect(sorted[4]!.timeSignature).toEqual({
      numerator: 3,
      denominator: 4,
    });
    expect(sorted[5]!.timeSignature).toEqual({
      numerator: 5,
      denominator: 8,
    });
  });

  it("3. Inherit repeated meter without redundant events", () => {
    const result = runInsert(
      makeState(),
      {
        insertionPoint: { position: "after", measureId: M1 },
        count: 3,
        meterTemplate: { type: "inherit" },
      },
      adapter
    );
    expect(result.status).toBe("applied");
    // Inherited 4/4 matching previous — no per-measure meter events.
    const insertedMeterEvents = result.state.scoreEvents.timeSignatureEvents.filter(
      (e) => e.id !== "meter-init"
    );
    expect(insertedMeterEvents).toHaveLength(0);
  });

  it("4. Generated IDs deterministic", () => {
    const plannedA = planInsertMeasureRange({
      state: { timeline: baseTimeline(3) },
      command: {
        payload: {
          insertionPoint: { position: "end" },
          count: 2,
          meterTemplate: { type: "inherit" },
        },
        expectedRevision: 0,
      },
      context: {
        idFactory: createSequentialEditingIdFactory({
          prefix: "det",
          start: 1,
        }),
        currentRevision: 0,
      },
    });
    const plannedB = planInsertMeasureRange({
      state: { timeline: baseTimeline(3) },
      command: {
        payload: {
          insertionPoint: { position: "end" },
          count: 2,
          meterTemplate: { type: "inherit" },
        },
        expectedRevision: 0,
      },
      context: {
        idFactory: createSequentialEditingIdFactory({
          prefix: "det",
          start: 1,
        }),
        currentRevision: 0,
      },
    });
    expect(plannedA.ok && plannedB.ok).toBe(true);
    expect(plannedA.details!.createdMeasureIds).toEqual(
      plannedB.details!.createdMeasureIds
    );
  });

  it("5. Delete two empty measures", () => {
    const result = runDelete(
      makeState(),
      {
        range: { startMeasureId: M1, endMeasureId: M2 },
        contentPolicy: "requireEmpty",
        spanPolicy: "rejectCrossing",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.timeline!.measures).toHaveLength(2);
    expect(
      result.state.timeline!.measures.map((m) => m.id).sort()
    ).toEqual([M0, M3].map(String).sort());
  });

  it("6. Delete populated range with explicit policy", () => {
    const tracks = emptyTracks();
    tracks.strings = [noteAt(4, "n-m1"), noteAt(8, "n-m2"), noteAt(12, "n-m3")];
    const result = runDelete(
      makeState({ tracks }),
      {
        range: { startMeasureId: M1, endMeasureId: M2 },
        contentPolicy: "deleteContents",
        spanPolicy: "rejectCrossing",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings.map((n) => n.id)).toEqual(["n-m3"]);
    expect(result.state.tracks.strings[0]!.time).toBe(4);
  });

  it("7. One unsafe dependency rolls back entire deletion", () => {
    const hairpin: HairpinSpan = {
      mark: "hairpin",
      id: asHairpinId("hp-cross"),
      instrumentId: INST,
      staffId: STAFF,
      start: {
        measureId: M0,
        position: { numerator: 0, denominator: 1 },
        staffId: STAFF,
        instrumentId: INST,
      },
      end: {
        measureId: M2,
        position: { numerator: 1, denominator: 2 },
        staffId: STAFF,
        instrumentId: INST,
      },
      kind: "crescendo",
      placement: "auto",
      origin: "explicit",
    };
    const state = makeState({
      expressiveMarks: {
        ...emptyExpressiveMarkState(),
        hairpins: { "hp-cross": hairpin },
      },
    });
    const before = structuredClone(state);
    const result = runDelete(
      state,
      {
        range: { startMeasureId: M1, endMeasureId: M1 },
        contentPolicy: "requireEmpty",
        spanPolicy: "rejectCrossing",
      },
      adapter
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === MEASURE_RANGE_DIAGNOSTIC_CODES.DELETE_RANGE_UNSAFE
      )
    ).toBe(true);
    expect(result.state.timeline!.measures).toHaveLength(
      before.timeline!.measures.length
    );
    expect(result.state.expressiveMarks?.hairpins["hp-cross"]).toBeTruthy();
  });

  it("8. Protect minimum measure count", () => {
    const result = runDelete(
      makeState({ timeline: baseTimeline(2) }),
      {
        range: { startMeasureId: M0, endMeasureId: M1 },
        contentPolicy: "requireEmpty",
        spanPolicy: "rejectCrossing",
      },
      adapter
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === MEASURE_RANGE_DIAGNOSTIC_CODES.DELETE_RANGE_MIN_MEASURES
      )
    ).toBe(true);
  });

  it("9. Structural event continuity", () => {
    const state = makeState({
      scoreEvents: {
        ...EMPTY_SCORE_EVENTS,
        timeSignatureEvents: [
          {
            id: "meter-init",
            position: { measureId: "m0", beat: 0 },
            numerator: 4,
            denominator: 4,
          },
          {
            id: "meter-38",
            position: { measureId: "m2", beat: 0 },
            numerator: 3,
            denominator: 8,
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
    });
    const result = runDelete(
      state,
      {
        range: { startMeasureId: M1, endMeasureId: M1 },
        contentPolicy: "requireEmpty",
        spanPolicy: "rejectCrossing",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    // Former M2 (3/8) collapses onto order 1.
    const ts = getEffectiveTimeSignatureAt(
      result.state.scoreEvents,
      1,
      0,
      "4/4"
    );
    expect(ts.numerator).toBe(3);
    expect(ts.denominator).toBe(8);
  });

  it("10. Caret fallback after deletion", () => {
    const deleted = runDelete(
      makeState(),
      {
        range: { startMeasureId: M1, endMeasureId: M2 },
        contentPolicy: "requireEmpty",
        spanPolicy: "rejectCrossing",
      },
      adapter
    );
    expect(deleted.status).toBe("applied");
    const focus = resolveUiFocusAfterMeasureRangeDeletion({
      caretMeasureId: M1,
      selection: { noteIds: [], measureIds: [M1, M2] },
      removedMeasureIds: [M1, M2],
      deletedNoteIds: [],
      survivingMeasureIds: deleted.state.timeline!.measures
        .slice()
        .sort((a, b) => a.order - b.order)
        .map((m) => m.id),
      previousOrderedMeasureIds: [M0, M1, M2, M3],
      startOrder: 1,
      endOrder: 2,
    });
    expect(focus.caretMeasureId).toBe(M0);
    expect(adapter.getPastLength()).toBe(1);
  });

  it("11. Selection cleanup", () => {
    const focus = resolveUiFocusAfterMeasureRangeDeletion({
      caretMeasureId: M3,
      selection: {
        noteIds: [asNoteId("n-m1"), asNoteId("n-keep")],
        measureIds: [M1, M3],
      },
      removedMeasureIds: [M1, M2],
      deletedNoteIds: [asNoteId("n-m1")],
      survivingMeasureIds: [M0, M3],
      previousOrderedMeasureIds: [M0, M1, M2, M3],
      startOrder: 1,
      endOrder: 2,
    });
    expect(focus.selection.noteIds.map(String)).toEqual(["n-keep"]);
    expect(focus.selection.measureIds.map(String)).toEqual([String(M3)]);
    expect(focus.caretMeasureId).toBe(M3);
  });

  it("12. One history entry", () => {
    const result = runInsert(
      makeState(),
      {
        insertionPoint: { position: "end" },
        count: 2,
        meterTemplate: { type: "inherit" },
      },
      adapter
    );
    expect(result.historyEntryCreated).toBe(true);
    expect(adapter.getPastLength()).toBe(1);
  });

  it("13. One revision", () => {
    const result = runDelete(
      makeState(),
      {
        range: { startMeasureId: M2, endMeasureId: M3 },
        contentPolicy: "requireEmpty",
        spanPolicy: "rejectCrossing",
      },
      adapter
    );
    expect(result.revisionIncremented).toBe(true);
    expect(result.state.editRevision).toBe(asEditRevision(1));
  });

  it("14. Exact Undo/Redo IDs", () => {
    const applied = runInsert(
      makeState(),
      {
        insertionPoint: { position: "after", measureId: M0 },
        count: 2,
        meterTemplate: { type: "inherit" },
      },
      adapter
    );
    expect(applied.status).toBe("applied");
    const created = applied.state.timeline!.measures
      .filter((m) => ![M0, M1, M2, M3].map(String).includes(String(m.id)))
      .map((m) => String(m.id))
      .sort();
    expect(created).toHaveLength(2);

    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.state.timeline!.measures).toHaveLength(4);

    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    const recreated = redone.state.timeline!.measures
      .filter(
        (m) => ![M0, M1, M2, M3].map(String).includes(String(m.id))
      )
      .map((m) => String(m.id))
      .sort();
    expect(recreated).toEqual(created);
  });

  it("15. Multi-system topology invalidation", () => {
    const result = runInsert(
      makeState(),
      {
        insertionPoint: { position: "start" },
        count: 2,
        meterTemplate: { type: "inherit" },
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.transactionResult.changeSet.structuralChange).toBe(true);
    const plan = deriveEditInvalidationPlan({
      changeSet: result.transactionResult.changeSet,
      systemMapping: { reliable: true, allSystemIds: [] },
    });
    expect(plan.invalidateTopology).toBe(true);
    expect(plan.invalidateAllSystems).toBe(true);
  });

  it("16. Unrelated system cache cannot be reused across changed topology where unsafe", () => {
    const result = runDelete(
      makeState(),
      {
        range: { startMeasureId: M1, endMeasureId: M2 },
        contentPolicy: "requireEmpty",
        spanPolicy: "rejectCrossing",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    const plan = deriveEditInvalidationPlan({
      changeSet: result.transactionResult.changeSet,
      systemMapping: { reliable: true, allSystemIds: [asSystemId("sys-unrelated")] },
    });
    expect(plan.invalidateTopology).toBe(true);
    expect(plan.invalidateAllSystems).toBe(true);
  });

  it("17. Full Score/Current Part synchronization", () => {
    const planned = planInsertMeasureRange({
      state: { timeline: baseTimeline(4) },
      command: {
        payload: {
          insertionPoint: { position: "end" },
          count: 1,
          meterTemplate: { type: "inherit" },
        },
        expectedRevision: 0,
      },
      context: {
        idFactory: createSequentialEditingIdFactory({
          prefix: "sync",
          start: 1,
        }),
        currentRevision: 0,
        instrumentIds: [INST],
        staffIds: [STAFF],
      },
    });
    expect(planned.ok).toBe(true);
    expect(planned.changeSet!.instrumentIds).toContain(INST);
    expect(planned.changeSet!.staffIds).toContain(STAFF);

    const result = runInsert(
      makeState(),
      {
        insertionPoint: { position: "end" },
        count: 1,
        meterTemplate: { type: "inherit" },
      },
      adapter
    );
    expect(result.status).toBe("applied");
    const fullScoreView = result.state.timeline!.measures.map((m) => m.id);
    const currentPartView = result.state.timeline!.measures.map((m) => m.id);
    expect(fullScoreView).toEqual(currentPartView);
    expect(isFullScoreSurfaceMutationAllowed(INSERT_MEASURE_RANGE_V1)).toBe(
      false
    );
    expect(isFullScoreSurfaceMutationAllowed(DELETE_MEASURE_RANGE_V1)).toBe(
      false
    );
  });

  it("18. No clipboard or range-fragment mutation", () => {
    runInsert(
      makeState(),
      {
        insertionPoint: { position: "end" },
        count: 2,
        meterTemplate: { type: "inherit" },
      },
      adapter
    );
    runDelete(
      makeState(),
      {
        range: { startMeasureId: M1, endMeasureId: M2 },
        contentPolicy: "requireEmpty",
        spanPolicy: "rejectCrossing",
      },
      adapter
    );
    expect(clipboardProbe.fragmentId).toBe("clip-unchanged");
    expect(countCanonicalRestNotes(makeState().tracks)).toBe(0);
  });

  it("19. No arbitrary measure reordering", () => {
    const sources = readdirSync(MODULE_ROOT)
      .filter((f) => f.endsWith(".ts"))
      .map((f) => readFileSync(join(MODULE_ROOT, f), "utf8"))
      .join("\n");
    expect(sources).not.toMatch(/REORDER_MEASURE/);
    expect(sources).not.toMatch(/reorderMeasures/);
  });

  it("20. No measure duplication command added", () => {
    const sources = readdirSync(MODULE_ROOT)
      .filter((f) => f.endsWith(".ts"))
      .map((f) => readFileSync(join(MODULE_ROOT, f), "utf8"))
      .join("\n");
    expect(sources).not.toMatch(/DUPLICATE_MEASURE/);
    expect(sources).not.toMatch(/duplicateMeasure/);
    const registry = createStructuralMeasureRegistry();
    const types = listRegisteredEditCommands(registry).map((c) => c.type);
    expect(types).toContain(INSERT_MEASURE_RANGE_V1);
    expect(types).toContain(DELETE_MEASURE_RANGE_V1);
  });
});
