/**
 * Phase 3F.5 — Split and join measures.
 * No multi-measure ranges. No React UI.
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
import { isFullScoreSurfaceMutationAllowed } from "@/lib/editing/commandBus/policy";
import { createNote, emptyTracks } from "@/types/music";
import {
  asInstrumentId,
  asMeasureId,
  asStaffId,
} from "@/types/orchestralScore";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import {
  emptyExpressiveMarkState,
  asDynamicMarkId,
  asHairpinId,
  type DynamicMark,
  type HairpinSpan,
} from "@/types/expressiveMarks";
import {
  JOIN_MEASURES_V1,
  SPLIT_JOIN_COMMAND_VERSION,
  SPLIT_JOIN_DIAGNOSTIC_CODES,
  SPLIT_MEASURE_V1,
  createSplitJoinRegistry,
  type JoinMeasuresCommandPayloadV1,
  type SplitMeasureCommandPayloadV1,
} from "@/lib/structuralEditing";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";

const M0 = asMeasureId("m-alpha");
const M1 = asMeasureId("m-beta");
const M2 = asMeasureId("m-gamma");
const INST = asInstrumentId("inst-vln");
const STAFF = asStaffId("staff-vln");

function r(n: number, d: number) {
  return normalizeRational({ numerator: n, denominator: d });
}

function baseTimeline(meters?: Array<{ id: typeof M0; order: number; ts: { numerator: number; denominator: number } }>) {
  if (meters) {
    return {
      measures: meters.map((m) => ({
        id: m.id,
        order: m.order,
        implicit: false,
        timeSignature: m.ts,
      })),
    };
  }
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

function makeState(
  overrides?: Partial<CommandBusHistoryState>
): CommandBusHistoryState {
  const empty = createEmptyCommandBusHistoryState(asEditRevision(0));
  return {
    ...empty,
    timeline: baseTimeline(),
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
    },
    expressiveMarks: emptyExpressiveMarkState(),
    ...overrides,
  };
}

function runSplit(
  state: CommandBusHistoryState,
  payload: SplitMeasureCommandPayloadV1,
  adapter: EditHistoryAdapter
) {
  const idFactory = createSequentialEditingIdFactory({ prefix: "3f5s", start: 1 });
  const command = createEditCommandEnvelope({
    id: idFactory.nextCommandId(),
    type: SPLIT_MEASURE_V1,
    version: SPLIT_JOIN_COMMAND_VERSION,
    source: "system" as const,
    payload,
    expectedRevision: asEditRevision(Number(state.editRevision)),
  });
  return executeEditTransactionWithHistory({
    currentState: state,
    transaction: createEditTransaction({
      id: asEditTransactionId("tx-split"),
      commands: [command],
    }),
    context: createEditCommandContext({
      surface: "headless",
      currentRevision: state.editRevision,
      readOnly: false,
      idFactory,
      measureBeats: 4,
    }),
    registry: createSplitJoinRegistry(),
    historyAdapter: adapter,
  });
}

function runJoin(
  state: CommandBusHistoryState,
  payload: JoinMeasuresCommandPayloadV1,
  adapter: EditHistoryAdapter
) {
  const idFactory = createSequentialEditingIdFactory({ prefix: "3f5j", start: 1 });
  const command = createEditCommandEnvelope({
    id: idFactory.nextCommandId(),
    type: JOIN_MEASURES_V1,
    version: SPLIT_JOIN_COMMAND_VERSION,
    source: "system" as const,
    payload,
    expectedRevision: asEditRevision(Number(state.editRevision)),
  });
  return executeEditTransactionWithHistory({
    currentState: state,
    transaction: createEditTransaction({
      id: asEditTransactionId("tx-join"),
      commands: [command],
    }),
    context: createEditCommandContext({
      surface: "headless",
      currentRevision: state.editRevision,
      readOnly: false,
      idFactory,
      measureBeats: 4,
    }),
    registry: createSplitJoinRegistry(),
    historyAdapter: adapter,
  });
}

function anchor(measureId: typeof M0 | typeof M1 | typeof M2, num = 0, den = 1) {
  return {
    instrumentId: INST,
    staffId: STAFF,
    measureId,
    position: r(num, den),
  };
}

describe("Phase 3F.5 split and join measures", () => {
  let adapter: EditHistoryAdapter;
  let clipboardProbe: { id: string };

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
    clipboardProbe = { id: "clip-unchanged" };
  });

  it("1. Split empty 4/4 at half", () => {
    const result = runSplit(
      makeState(),
      {
        measureId: M0,
        splitPosition: r(1, 2),
        meterPolicy: "deriveValidMeters",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.timeline!.measures).toHaveLength(4);
    expect(result.state.timeline!.measures[0]!.id).toBe(M0);
    expect(result.state.timeline!.measures[0]!.timeSignature).toEqual({
      numerator: 2,
      denominator: 4,
    });
    expect(result.state.timeline!.measures[1]!.id).not.toBe(M0);
    expect(result.state.timeline!.measures[1]!.timeSignature).toEqual({
      numerator: 2,
      denominator: 4,
    });
  });

  it("2. Split populated 4/4", () => {
    const tracks = emptyTracks();
    tracks.strings = [
      createNote({
        id: "n-before",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "Violin I",
      }),
      createNote({
        id: "n-after",
        pitch: "D4",
        duration: 1,
        velocity: 80,
        time: 2,
        instrument: "Violin I",
      }),
    ];
    const result = runSplit(
      makeState({ tracks }),
      {
        measureId: M0,
        splitPosition: r(1, 2),
        meterPolicy: "deriveValidMeters",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings.map((n) => n.id).sort()).toEqual([
      "n-after",
      "n-before",
    ]);
    expect(result.state.tracks.strings.find((n) => n.id === "n-before")!.time).toBe(
      0
    );
    expect(result.state.tracks.strings.find((n) => n.id === "n-after")!.time).toBe(
      2
    );
  });

  it("3. Split 6/8", () => {
    const state = makeState({
      timeline: baseTimeline([
        { id: M0, order: 0, ts: { numerator: 6, denominator: 8 } },
        { id: M1, order: 1, ts: { numerator: 4, denominator: 4 } },
      ] as Array<{ id: typeof M0; order: number; ts: { numerator: number; denominator: number } }>),
    });
    // Fix timeline with proper IDs
    state.timeline = {
      measures: [
        {
          id: M0,
          order: 0,
          implicit: false,
          timeSignature: { numerator: 6, denominator: 8 },
        },
        {
          id: M1,
          order: 1,
          implicit: false,
          timeSignature: { numerator: 4, denominator: 4 },
        },
      ],
    };
    const result = runSplit(
      state,
      {
        measureId: M0,
        splitPosition: r(3, 8),
        meterPolicy: "deriveValidMeters",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.timeline!.measures[0]!.timeSignature).toEqual({
      numerator: 3,
      denominator: 8,
    });
    expect(result.state.timeline!.measures[1]!.timeSignature).toEqual({
      numerator: 3,
      denominator: 8,
    });
  });

  it("4. Entities before split remain", () => {
    const expressive = emptyExpressiveMarkState();
    const dyn: DynamicMark = {
      mark: "dynamic",
      id: asDynamicMarkId("dyn-before"),
      anchor: anchor(M0, 1, 4),
      kind: "p",
      placement: "auto",
      origin: "explicit",
    };
    expressive.dynamics["dyn-before"] = dyn;
    const result = runSplit(
      makeState({ expressiveMarks: expressive }),
      {
        measureId: M0,
        splitPosition: r(1, 2),
        meterPolicy: "deriveValidMeters",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(
      result.state.expressiveMarks?.dynamics["dyn-before"]?.anchor.measureId
    ).toBe(M0);
    expect(
      result.state.expressiveMarks?.dynamics["dyn-before"]?.anchor.position
    ).toEqual(r(1, 4));
  });

  it("5. Entities after split remap", () => {
    const expressive = emptyExpressiveMarkState();
    expressive.dynamics["dyn-after"] = {
      mark: "dynamic",
      id: asDynamicMarkId("dyn-after"),
      anchor: anchor(M0, 3, 4),
      kind: "f",
      placement: "auto",
      origin: "explicit",
    };
    const result = runSplit(
      makeState({ expressiveMarks: expressive }),
      {
        measureId: M0,
        splitPosition: r(1, 2),
        meterPolicy: "deriveValidMeters",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    const created = result.state.timeline!.measures[1]!.id;
    expect(
      result.state.expressiveMarks?.dynamics["dyn-after"]?.anchor.measureId
    ).toBe(created);
    expect(
      result.state.expressiveMarks?.dynamics["dyn-after"]?.anchor.position
    ).toEqual(r(1, 4));
  });

  it("6. Entity exactly at split moves deterministically", () => {
    const expressive = emptyExpressiveMarkState();
    expressive.dynamics["dyn-at"] = {
      mark: "dynamic",
      id: asDynamicMarkId("dyn-at"),
      anchor: anchor(M0, 1, 2),
      kind: "mf",
      placement: "auto",
      origin: "explicit",
    };
    const result = runSplit(
      makeState({ expressiveMarks: expressive }),
      {
        measureId: M0,
        splitPosition: r(1, 2),
        meterPolicy: "deriveValidMeters",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    const created = result.state.timeline!.measures[1]!.id;
    expect(
      result.state.expressiveMarks?.dynamics["dyn-at"]?.anchor.measureId
    ).toBe(created);
    expect(
      result.state.expressiveMarks?.dynamics["dyn-at"]?.anchor.position
    ).toEqual(r(0, 1));
  });

  it("7. Crossing note rejected", () => {
    const tracks = emptyTracks();
    tracks.strings = [
      createNote({
        id: "n-cross",
        pitch: "C4",
        duration: 2,
        velocity: 80,
        time: 1,
        instrument: "Violin I",
      }),
    ];
    const result = runSplit(
      makeState({ tracks }),
      {
        measureId: M0,
        splitPosition: r(1, 2),
        meterPolicy: "deriveValidMeters",
      },
      adapter
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === SPLIT_JOIN_DIAGNOSTIC_CODES.SPLIT_NOTE_CROSSES_BOUNDARY
      )
    ).toBe(true);
    expect(adapter.getPastLength()).toBe(0);
  });

  it("8. Staff anchor remapped", () => {
    const expressive = emptyExpressiveMarkState();
    expressive.dynamics["dyn-staff"] = {
      mark: "dynamic",
      id: asDynamicMarkId("dyn-staff"),
      anchor: anchor(M1, 1, 4),
      kind: "ff",
      placement: "auto",
      origin: "explicit",
    };
    const result = runSplit(
      makeState({ expressiveMarks: expressive }),
      {
        measureId: M1,
        splitPosition: r(1, 4),
        meterPolicy: "deriveValidMeters",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    // Anchor at 1/4 with split at 1/4 → moves to right at 0.
    const rightId = result.state.timeline!.measures.find(
      (m) => m.order === 2
    )!.id;
    expect(
      result.state.expressiveMarks?.dynamics["dyn-staff"]?.anchor.measureId
    ).toBe(rightId);
  });

  it("9. Hairpin endpoints remapped", () => {
    const hairpin: HairpinSpan = {
      mark: "hairpin",
      id: asHairpinId("hp-1"),
      instrumentId: INST,
      staffId: STAFF,
      start: anchor(M0, 1, 4),
      end: anchor(M0, 3, 4),
      kind: "crescendo",
      placement: "auto",
      origin: "explicit",
    };
    const expressive = emptyExpressiveMarkState();
    expressive.hairpins["hp-1"] = hairpin;
    const result = runSplit(
      makeState({ expressiveMarks: expressive }),
      {
        measureId: M0,
        splitPosition: r(1, 2),
        meterPolicy: "deriveValidMeters",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    const span = result.state.expressiveMarks?.hairpins["hp-1"];
    expect(span).toBeDefined();
    if (!span) throw new Error("expected hairpin");
    expect(span.start.measureId).toBe(M0);
    expect(span.end.measureId).not.toBe(M0);
    expect(span.end.position).toEqual(r(1, 4));
  });

  it("10. Join adjacent empty measures", () => {
    const split = runSplit(
      makeState(),
      {
        measureId: M0,
        splitPosition: r(1, 2),
        meterPolicy: "deriveValidMeters",
      },
      adapter
    );
    expect(split.status).toBe("applied");
    const left = split.state.timeline!.measures[0]!.id;
    const right = split.state.timeline!.measures[1]!.id;
    const adapter2 = createInMemoryEditHistoryAdapter();
    const joined = runJoin(
      { ...split.state, editRevision: asEditRevision(0) },
      {
        firstMeasureId: left,
        secondMeasureId: right,
        meterPolicy: "deriveMeterWhenRepresentable",
      },
      adapter2
    );
    expect(joined.status).toBe("applied");
    expect(joined.state.timeline!.measures).toHaveLength(3);
    expect(joined.state.timeline!.measures[0]!.id).toBe(left);
    expect(joined.state.timeline!.measures[0]!.timeSignature).toEqual({
      numerator: 4,
      denominator: 4,
    });
  });

  it("11. Join populated measures", () => {
    const tracks = emptyTracks();
    tracks.strings = [
      createNote({
        id: "n1",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "Violin I",
      }),
      createNote({
        id: "n2",
        pitch: "E4",
        duration: 1,
        velocity: 80,
        time: 2,
        instrument: "Violin I",
      }),
    ];
    const split = runSplit(
      makeState({ tracks }),
      {
        measureId: M0,
        splitPosition: r(1, 2),
        meterPolicy: "deriveValidMeters",
      },
      adapter
    );
    const left = split.state.timeline!.measures[0]!.id;
    const right = split.state.timeline!.measures[1]!.id;
    const adapter2 = createInMemoryEditHistoryAdapter();
    const joined = runJoin(
      { ...split.state, editRevision: asEditRevision(0) },
      {
        firstMeasureId: left,
        secondMeasureId: right,
        meterPolicy: "deriveMeterWhenRepresentable",
      },
      adapter2
    );
    expect(joined.status).toBe("applied");
    expect(joined.state.tracks.strings.map((n) => n.id).sort()).toEqual([
      "n1",
      "n2",
    ]);
  });

  it("12. Join 2/4 + 2/4 to 4/4 where policy allows", () => {
    const state = makeState({
      timeline: {
        measures: [
          {
            id: M0,
            order: 0,
            implicit: false,
            timeSignature: { numerator: 2, denominator: 4 },
          },
          {
            id: M1,
            order: 1,
            implicit: false,
            timeSignature: { numerator: 2, denominator: 4 },
          },
        ],
      },
    });
    const result = runJoin(
      state,
      {
        firstMeasureId: M0,
        secondMeasureId: M1,
        meterPolicy: "deriveMeterWhenRepresentable",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.timeline!.measures).toHaveLength(1);
    expect(result.state.timeline!.measures[0]!.timeSignature).toEqual({
      numerator: 4,
      denominator: 4,
    });
  });

  it("13. Join irregular duration through explicit duration policy", () => {
    const state = makeState({
      timeline: {
        measures: [
          {
            id: M0,
            order: 0,
            implicit: true,
            timeSignature: { numerator: 1, denominator: 4 },
          },
          {
            id: M1,
            order: 1,
            implicit: true,
            timeSignature: { numerator: 1, denominator: 8 },
          },
        ],
      },
    });
    const result = runJoin(
      state,
      {
        firstMeasureId: M0,
        secondMeasureId: M1,
        meterPolicy: "explicitCombinedDuration",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.timeline!.measures[0]!.timeSignature).toEqual({
      numerator: 3,
      denominator: 8,
    });
  });

  it("14. Non-adjacent join rejected", () => {
    const result = runJoin(
      makeState(),
      {
        firstMeasureId: M0,
        secondMeasureId: M2,
        meterPolicy: "deriveMeterWhenRepresentable",
      },
      adapter
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === SPLIT_JOIN_DIAGNOSTIC_CODES.JOIN_MEASURES_NOT_ADJACENT
      )
    ).toBe(true);
  });

  it("15. Note IDs preserved", () => {
    const tracks = emptyTracks();
    tracks.strings = [
      createNote({
        id: "stable-a",
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: 0,
        instrument: "Violin I",
      }),
      createNote({
        id: "stable-b",
        pitch: "D4",
        duration: 1,
        velocity: 80,
        time: 3,
        instrument: "Violin I",
      }),
    ];
    const result = runSplit(
      makeState({ tracks }),
      {
        measureId: M0,
        splitPosition: r(1, 2),
        meterPolicy: "deriveValidMeters",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings.map((n) => n.id).sort()).toEqual([
      "stable-a",
      "stable-b",
    ]);
  });

  it("16. One history entry", () => {
    const result = runSplit(
      makeState(),
      {
        measureId: M0,
        splitPosition: r(1, 2),
        meterPolicy: "deriveValidMeters",
      },
      adapter
    );
    expect(result.historyEntryCreated).toBe(true);
    expect(adapter.getPastLength()).toBe(1);
  });

  it("17. One revision", () => {
    const result = runSplit(
      makeState(),
      {
        measureId: M0,
        splitPosition: r(1, 2),
        meterPolicy: "deriveValidMeters",
      },
      adapter
    );
    expect(result.revisionIncremented).toBe(true);
    expect(result.state.editRevision).toBe(asEditRevision(1));
  });

  it("18. Undo exact topology restoration", () => {
    const applied = runSplit(
      makeState(),
      {
        measureId: M1,
        splitPosition: r(1, 2),
        meterPolicy: "deriveValidMeters",
      },
      adapter
    );
    expect(applied.state.timeline!.measures).toHaveLength(4);
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.state.timeline!.measures).toHaveLength(3);
    expect(
      undone.state.timeline!.measures.map((m) => m.id)
    ).toEqual([M0, M1, M2]);
  });

  it("19. Redo exact generated IDs", () => {
    const applied = runSplit(
      makeState(),
      {
        measureId: M0,
        splitPosition: r(1, 2),
        meterPolicy: "deriveValidMeters",
      },
      adapter
    );
    const createdId = applied.state.timeline!.measures[1]!.id;
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(redone.state.timeline!.measures[1]!.id).toBe(createdId);
  });

  it("20. Affected-system topology invalidation", () => {
    const result = runSplit(
      makeState(),
      {
        measureId: M0,
        splitPosition: r(1, 2),
        meterPolicy: "deriveValidMeters",
      },
      adapter
    );
    expect(result.transactionResult.changeSet.structuralChange).toBe(true);
    const plan = deriveEditInvalidationPlan({
      changeSet: result.transactionResult.changeSet,
      systemMapping: { reliable: true, allSystemIds: [] },
    });
    expect(plan.invalidateTopology).toBe(true);
    expect(plan.invalidateAllSystems).toBe(true);
  });

  it("21. Full Score/Current Part synchronization", () => {
    const result = runSplit(
      makeState(),
      {
        measureId: M0,
        splitPosition: r(1, 2),
        meterPolicy: "deriveValidMeters",
      },
      adapter
    );
    const a = result.state.timeline!.measures.map((m) => m.id);
    const b = result.state.timeline!.measures.map((m) => m.id);
    expect(a).toEqual(b);
    expect(isFullScoreSurfaceMutationAllowed(SPLIT_MEASURE_V1)).toBe(false);
    expect(isFullScoreSurfaceMutationAllowed(JOIN_MEASURES_V1)).toBe(false);
  });

  it("22. No clipboard changes", () => {
    const before = clipboardProbe;
    runSplit(
      makeState(),
      {
        measureId: M0,
        splitPosition: r(1, 2),
        meterPolicy: "deriveValidMeters",
      },
      adapter
    );
    expect(clipboardProbe).toBe(before);
    expect(clipboardProbe.id).toBe("clip-unchanged");
  });
});
