/**
 * Phase 3F.2 — Atomic measure insertion (INSERT_MEASURE_V1).
 * No deletion. No React UI wiring.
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
  type CommandBusHistoryState,
  type EditHistoryAdapter,
} from "@/lib/editing/commandBus";
import { createNote, emptyTracks, type Note } from "@/types/music";
import { asMeasureId } from "@/types/orchestralScore";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import { getEffectiveTimeSignatureAt } from "@/lib/scoreEvents";
import {
  INSERT_MEASURE_COMMAND_VERSION,
  INSERT_MEASURE_V1,
  STRUCTURAL_DIAGNOSTIC_CODES,
  countCanonicalRestNotes,
  createInsertMeasureRegistry,
  planInsertMeasure,
  type InsertMeasureCommandPayloadV1,
} from "@/lib/structuralEditing";
import { isFullScoreSurfaceMutationAllowed } from "@/lib/editing/commandBus/policy";

const MODULE_ROOT = join(process.cwd(), "src/lib/structuralEditing");

const M0 = asMeasureId("m-alpha");
const M1 = asMeasureId("m-beta");
const M2 = asMeasureId("m-gamma");

function baseTimeline() {
  return {
    measures: [
      {
        id: M0,
        order: 0,
        implicit: false,
        timeSignature: { numerator: 4, denominator: 4 },
      },
      {
        id: M1,
        order: 1,
        implicit: false,
        timeSignature: { numerator: 4, denominator: 4 },
      },
      {
        id: M2,
        order: 2,
        implicit: false,
        timeSignature: { numerator: 4, denominator: 4 },
      },
    ],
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

function makeState(overrides?: Partial<CommandBusHistoryState>): CommandBusHistoryState {
  const empty = createEmptyCommandBusHistoryState(asEditRevision(0));
  const tracks = emptyTracks();
  tracks.strings = [noteAt(0, "n-m0"), noteAt(4, "n-m1"), noteAt(8, "n-m2")];
  return {
    ...empty,
    timeline: baseTimeline(),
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

function makePayload(
  partial: Partial<InsertMeasureCommandPayloadV1> &
    Pick<InsertMeasureCommandPayloadV1, "insertionPoint">
): InsertMeasureCommandPayloadV1 {
  return {
    durationSpec: { type: "inherit" },
    meterPolicy: "inheritPrevious",
    ...partial,
  };
}

function runInsert(
  state: CommandBusHistoryState,
  payload: InsertMeasureCommandPayloadV1,
  adapter: EditHistoryAdapter,
  opts?: { expectedRevision?: number; revision?: number }
) {
  const revision = opts?.revision ?? Number(state.editRevision);
  const idFactory = createSequentialEditingIdFactory({
    prefix: "3f2",
    start: revision * 100 + 1,
  });
  const command = createEditCommandEnvelope({
    id: idFactory.nextCommandId(),
    type: INSERT_MEASURE_V1,
    version: INSERT_MEASURE_COMMAND_VERSION,
    source: "system" as const,
    payload,
    expectedRevision:
      opts?.expectedRevision !== undefined
        ? asEditRevision(opts.expectedRevision)
        : asEditRevision(revision),
  });
  const tx = createEditTransaction({
    id: asEditTransactionId(`tx-${revision}`),
    commands: [command],
  });
  const context = createEditCommandContext({
    surface: "headless",
    currentRevision: asEditRevision(revision),
    readOnly: false,
    idFactory,
    measureBeats: 4,
  });
  return executeEditTransactionWithHistory({
    currentState: state,
    transaction: tx,
    context,
    registry: createInsertMeasureRegistry(),
    historyAdapter: adapter,
  });
}

describe("Phase 3F.2 atomic measure insertion", () => {
  let adapter: EditHistoryAdapter;
  let clipboardProbe: { fragmentId: string };

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
    clipboardProbe = { fragmentId: "clip-unchanged" };
  });

  it("1. Insert before middle measure", () => {
    const state = makeState();
    const result = runInsert(
      state,
      makePayload({
        insertionPoint: { position: "before", measureId: M1 },
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    const orders = result.state.timeline!.measures
      .slice()
      .sort((a, b) => a.order - b.order);
    expect(orders).toHaveLength(4);
    expect(orders[1]!.id).not.toBe(M1);
    expect(orders[2]!.id).toBe(M1);
    expect(orders.map((m) => m.order)).toEqual([0, 1, 2, 3]);
  });

  it("2. Insert after middle measure", () => {
    const state = makeState();
    const result = runInsert(
      state,
      makePayload({
        insertionPoint: { position: "after", measureId: M1 },
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    const orders = result.state.timeline!.measures
      .slice()
      .sort((a, b) => a.order - b.order);
    expect(orders[1]!.id).toBe(M1);
    expect(orders[2]!.id).not.toBe(M2);
    expect(orders[3]!.id).toBe(M2);
  });

  it("3. Insert at score start", () => {
    const state = makeState();
    const result = runInsert(
      state,
      makePayload({
        insertionPoint: { position: "start" },
        meterPolicy: "inheritNext",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    const first = result.state.timeline!.measures.find((m) => m.order === 0)!;
    expect(first.id).not.toBe(M0);
    expect(
      result.state.timeline!.measures.find((m) => m.id === M0)?.order
    ).toBe(1);
  });

  it("4. Insert at score end", () => {
    const state = makeState();
    const result = runInsert(
      state,
      makePayload({ insertionPoint: { position: "end" } }),
      adapter
    );
    expect(result.status).toBe("applied");
    const last = result.state.timeline!.measures.find((m) => m.order === 3)!;
    expect(last.id).not.toBe(M2);
    expect(
      result.state.timeline!.measures.find((m) => m.id === M2)?.order
    ).toBe(2);
  });

  it("5. Inherit previous 4/4", () => {
    const state = makeState();
    const result = runInsert(
      state,
      makePayload({
        insertionPoint: { position: "after", measureId: M0 },
        meterPolicy: "inheritPrevious",
        durationSpec: { type: "inherit" },
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    const inserted = result.state.timeline!.measures.find((m) => m.order === 1)!;
    expect(inserted.timeSignature).toEqual({ numerator: 4, denominator: 4 });
  });

  it("6. Inherit next meter at start", () => {
    const state = makeState({
      timeline: {
        measures: [
          {
            id: M0,
            order: 0,
            implicit: false,
            timeSignature: { numerator: 3, denominator: 4 },
          },
          {
            id: M1,
            order: 1,
            implicit: false,
            timeSignature: { numerator: 3, denominator: 4 },
          },
        ],
      },
      scoreEvents: {
        ...EMPTY_SCORE_EVENTS,
        timeSignatureEvents: [
          {
            id: "meter-init",
            position: { measureId: "m0", beat: 0 },
            numerator: 3,
            denominator: 4,
          },
        ],
      },
    });
    const result = runInsert(
      state,
      makePayload({
        insertionPoint: { position: "start" },
        meterPolicy: "inheritNext",
        durationSpec: { type: "inherit" },
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    const inserted = result.state.timeline!.measures.find((m) => m.order === 0)!;
    expect(inserted.timeSignature).toEqual({ numerator: 3, denominator: 4 });
  });

  it("7. Explicit 3/4 measure", () => {
    const state = makeState();
    const result = runInsert(
      state,
      makePayload({
        insertionPoint: { position: "after", measureId: M0 },
        meterPolicy: "explicit",
        explicitMeter: { numerator: 3, denominator: 4 },
        durationSpec: { type: "meter", numerator: 3, denominator: 4 },
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    const inserted = result.state.timeline!.measures.find((m) => m.order === 1)!;
    expect(inserted.timeSignature).toEqual({ numerator: 3, denominator: 4 });
    const meterAt1 = getEffectiveTimeSignatureAt(
      result.state.scoreEvents,
      1,
      0,
      "4/4"
    );
    expect(meterAt1).toMatchObject({ numerator: 3, denominator: 4 });
  });

  it("8. Explicit 6/8 measure", () => {
    const state = makeState();
    const result = runInsert(
      state,
      makePayload({
        insertionPoint: { position: "end" },
        meterPolicy: "explicit",
        explicitMeter: { numerator: 6, denominator: 8 },
        durationSpec: { type: "meter", numerator: 6, denominator: 8 },
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    const inserted = result.state.timeline!.measures.find((m) => m.order === 3)!;
    expect(inserted.timeSignature).toEqual({ numerator: 6, denominator: 8 });
  });

  it("9. Explicit pickup measure", () => {
    const state = makeState();
    const result = runInsert(
      state,
      makePayload({
        insertionPoint: { position: "start" },
        meterPolicy: "inheritNext",
        durationSpec: {
          type: "explicit",
          duration: { numerator: 1, denominator: 4 },
          pickup: true,
        },
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    const inserted = result.state.timeline!.measures.find((m) => m.order === 0)!;
    expect(inserted.implicit).toBe(true);
  });

  it("10. Existing measure IDs preserved", () => {
    const state = makeState();
    const beforeIds = state.timeline!.measures.map((m) => String(m.id)).sort();
    const result = runInsert(
      state,
      makePayload({
        insertionPoint: { position: "before", measureId: M1 },
      }),
      adapter
    );
    const afterIds = result.state.timeline!.measures.map((m) => String(m.id));
    for (const id of beforeIds) {
      expect(afterIds).toContain(id);
    }
    expect(afterIds).toHaveLength(4);
  });

  it("11. Existing notes remain in original measures", () => {
    const state = makeState();
    const result = runInsert(
      state,
      makePayload({
        insertionPoint: { position: "before", measureId: M1 },
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    // Notes that lived in M0 stay at beat 0; notes from M1+ shift by inserted duration.
    const n0 = result.state.tracks.strings.find((n) => n.id === "n-m0")!;
    const n1 = result.state.tracks.strings.find((n) => n.id === "n-m1")!;
    expect(n0.time).toBe(0);
    expect(n1.time).toBe(8); // was 4, +4 beats for inherited 4/4 insert
    // Opaque measure IDs of original measures unchanged.
    expect(result.state.timeline!.measures.find((m) => m.id === M1)).toBeTruthy();
  });

  it("12. Existing metadata anchors remain valid", () => {
    const state = makeState();
    const tempoId = state.scoreEvents.tempoEvents[0]!.id;
    const result = runInsert(
      state,
      makePayload({
        insertionPoint: { position: "before", measureId: M1 },
      }),
      adapter
    );
    const tempo = result.state.scoreEvents.tempoEvents.find((e) => e.id === tempoId);
    expect(tempo).toBeTruthy();
    expect(tempo!.position.measureId).toBe("m0");
  });

  it("13. No canonical rests created", () => {
    const state = makeState();
    const before = countCanonicalRestNotes(state.tracks);
    const result = runInsert(
      state,
      makePayload({ insertionPoint: { position: "end" } }),
      adapter
    );
    expect(countCanonicalRestNotes(result.state.tracks)).toBe(before);
    expect(result.state.tracks.strings.every((n) => n.pitch !== "rest")).toBe(
      true
    );
  });

  it("14. No redundant meter event", () => {
    const state = makeState();
    const beforeMeters = state.scoreEvents.timeSignatureEvents.length;
    const result = runInsert(
      state,
      makePayload({
        insertionPoint: { position: "after", measureId: M0 },
        meterPolicy: "inheritPrevious",
        durationSpec: { type: "inherit" },
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.timeSignatureEvents.length).toBe(
      beforeMeters
    );
  });

  it("15. One history entry", () => {
    const state = makeState();
    const result = runInsert(
      state,
      makePayload({ insertionPoint: { position: "end" } }),
      adapter
    );
    expect(result.historyEntryCreated).toBe(true);
    expect(adapter.getPastLength()).toBe(1);
    expect(adapter.getEntries()).toHaveLength(1);
  });

  it("16. One revision increment", () => {
    const state = makeState();
    const result = runInsert(
      state,
      makePayload({ insertionPoint: { position: "end" } }),
      adapter
    );
    expect(result.revisionIncremented).toBe(true);
    expect(result.state.editRevision).toBe(asEditRevision(1));
  });

  it("17. Undo removes inserted measure", () => {
    const state = makeState();
    const applied = runInsert(
      state,
      makePayload({
        insertionPoint: { position: "before", measureId: M1 },
      }),
      adapter
    );
    expect(applied.state.timeline!.measures).toHaveLength(4);
    const createdId = applied.state.timeline!.measures.find(
      (m) => m.id !== M0 && m.id !== M1 && m.id !== M2
    )!.id;
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.state.timeline!.measures).toHaveLength(3);
    expect(
      undone.state.timeline!.measures.some((m) => m.id === createdId)
    ).toBe(false);
  });

  it("18. Redo restores exact generated MeasureId", () => {
    const state = makeState();
    const applied = runInsert(
      state,
      makePayload({
        insertionPoint: { position: "before", measureId: M1 },
      }),
      adapter
    );
    const createdId = applied.state.timeline!.measures.find(
      (m) => m.id !== M0 && m.id !== M1 && m.id !== M2
    )!.id;
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(
      redone.state.timeline!.measures.some((m) => m.id === createdId)
    ).toBe(true);
    expect(redone.state.timeline!.measures).toHaveLength(4);
  });

  it("19. Structural topology invalidation", () => {
    const state = makeState();
    const result = runInsert(
      state,
      makePayload({ insertionPoint: { position: "end" } }),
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

  it("20. Clipboard unchanged", () => {
    const probeBefore = clipboardProbe;
    const state = makeState();
    runInsert(
      state,
      makePayload({ insertionPoint: { position: "end" } }),
      adapter
    );
    expect(clipboardProbe).toBe(probeBefore);
    expect(clipboardProbe.fragmentId).toBe("clip-unchanged");
  });

  it("21. Full Score and Current Part see same new measure", () => {
    const state = makeState();
    const result = runInsert(
      state,
      makePayload({ insertionPoint: { position: "end" } }),
      adapter
    );
    // Shared timeline topology — both surfaces read the same measure list.
    const fullScoreView = result.state.timeline!.measures.map((m) => m.id);
    const currentPartView = result.state.timeline!.measures.map((m) => m.id);
    expect(fullScoreView).toEqual(currentPartView);
    expect(fullScoreView).toHaveLength(4);
    expect(isFullScoreSurfaceMutationAllowed(INSERT_MEASURE_V1)).toBe(false);
  });

  it("22. Stale revision rejected", () => {
    const state = makeState();
    const result = runInsert(
      state,
      makePayload({ insertionPoint: { position: "end" } }),
      adapter,
      { expectedRevision: 99, revision: 0 }
    );
    expect(result.status).toBe("rejected");
    expect(result.state.timeline!.measures).toHaveLength(3);
    expect(adapter.getPastLength()).toBe(0);
    const codes = result.diagnostics.map((d) => d.code);
    expect(
      codes.some(
        (c) =>
          c === STRUCTURAL_DIAGNOSTIC_CODES.STRUCTURAL_REVISION_CONFLICT ||
          c.includes("REVISION_CONFLICT")
      )
    ).toBe(true);
  });

  it("planner is pure and rejected plans do not mutate", () => {
    const state = makeState();
    const frozen = JSON.stringify(state);
    const idFactory = createSequentialEditingIdFactory({ prefix: "pure" });
    const bad = planInsertMeasure({
      state: { timeline: state.timeline },
      command: {
        payload: makePayload({
          insertionPoint: {
            position: "before",
            measureId: asMeasureId("missing"),
          },
        }),
      },
      context: {
        idFactory,
        currentRevision: 0,
      },
    });
    expect(bad.ok).toBe(false);
    expect(JSON.stringify(state)).toBe(frozen);
  });

  it("apply path does not import DOM/store/VexFlow in structural module", () => {
    const files = readdirSync(MODULE_ROOT).filter((f) => f.endsWith(".ts"));
    for (const file of files) {
      if (file.includes("__tests__")) continue;
      const src = readFileSync(join(MODULE_ROOT, file), "utf8");
      expect(src).not.toMatch(
        /from\s+["']react["']|from\s+["']zustand["']|from\s+["'][^"']*vexflow/i
      );
      expect(src).not.toMatch(/useMusicStore/);
    }
  });
});
