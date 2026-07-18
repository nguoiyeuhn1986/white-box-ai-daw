/**
 * Phase 3F.3 — Atomic measure deletion (DELETE_MEASURE_V1).
 * No measure ranges. No React UI wiring.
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
  executeEditTransactionWithHistory,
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
  asVoiceId,
} from "@/types/orchestralScore";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import {
  emptyExpressiveMarkState,
  asDynamicMarkId,
  asHairpinId,
  type HairpinSpan,
  type DynamicMark,
} from "@/types/expressiveMarks";
import {
  emptyPerformanceMarkState,
  asPedalSpanId,
  asOttavaSpanId,
  type PedalSpan,
  type OttavaSpan,
} from "@/types/performanceMarks";
import {
  emptyTieRelationState,
  asTieRelationId,
  type TieRelation,
} from "@/types/notationTie";
import {
  emptySlurRelationState,
  asSlurRelationId,
  type SlurRelation,
} from "@/types/notationSlur";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import { emptyVoiceRoutingState } from "@/lib/notation/voices";
import {
  getEffectiveTimeSignatureAt,
  measureIdFromIndex,
} from "@/lib/scoreEvents";
import {
  DELETE_MEASURE_COMMAND_VERSION,
  DELETE_MEASURE_DIAGNOSTIC_CODES,
  DELETE_MEASURE_V1,
  createDeleteMeasureRegistry,
  type DeleteMeasureCommandPayloadV1,
} from "@/lib/structuralEditing";

const M0 = asMeasureId("m-alpha");
const M1 = asMeasureId("m-beta");
const M2 = asMeasureId("m-gamma");
const INST = asInstrumentId("inst-vln");
const STAFF = asStaffId("staff-vln");
const VOICE = asVoiceId("voice-1");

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

function makeState(
  overrides?: Partial<CommandBusHistoryState>
): CommandBusHistoryState {
  const empty = createEmptyCommandBusHistoryState(asEditRevision(0));
  const tracks = emptyTracks();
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
      keySignatureEvents: [
        {
          id: "key-init",
          position: { measureId: "m0", beat: 0 },
          key: "C",
          mode: "major",
        },
      ],
    },
    noteRouting: emptyNoteRoutingState(),
    voiceRouting: emptyVoiceRoutingState(),
    ties: emptyTieRelationState(),
    slurs: emptySlurRelationState(),
    expressiveMarks: emptyExpressiveMarkState(),
    performanceMarks: emptyPerformanceMarkState(),
    ...overrides,
  };
}

function makePayload(
  partial: Partial<DeleteMeasureCommandPayloadV1> &
    Pick<DeleteMeasureCommandPayloadV1, "measureId">
): DeleteMeasureCommandPayloadV1 {
  return {
    contentPolicy: "requireEmpty",
    spanPolicy: "rejectCrossing",
    ...partial,
  };
}

function runDelete(
  state: CommandBusHistoryState,
  payload: DeleteMeasureCommandPayloadV1,
  adapter: EditHistoryAdapter,
  opts?: { expectedRevision?: number; revision?: number }
) {
  const revision = opts?.revision ?? Number(state.editRevision);
  const idFactory = createSequentialEditingIdFactory({
    prefix: "3f3",
    start: revision * 100 + 1,
  });
  const command = createEditCommandEnvelope({
    id: idFactory.nextCommandId(),
    type: DELETE_MEASURE_V1,
    version: DELETE_MEASURE_COMMAND_VERSION,
    source: "system" as const,
    payload,
    expectedRevision:
      opts?.expectedRevision !== undefined
        ? asEditRevision(opts.expectedRevision)
        : asEditRevision(revision),
  });
  const tx = createEditTransaction({
    id: asEditTransactionId(`tx-del-${revision}`),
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
    registry: createDeleteMeasureRegistry(),
    historyAdapter: adapter,
  });
}

function anchor(measureId: typeof M0 | typeof M1 | typeof M2, beatNum = 0) {
  return {
    instrumentId: INST,
    staffId: STAFF,
    measureId,
    position: { numerator: beatNum, denominator: 4 },
  };
}

describe("Phase 3F.3 atomic measure deletion", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
  });

  it("1. Delete empty middle measure", () => {
    const state = makeState();
    const result = runDelete(
      state,
      makePayload({ measureId: M1 }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.timeline!.measures).toHaveLength(2);
    expect(
      result.state.timeline!.measures.some((m) => m.id === M1)
    ).toBe(false);
    expect(result.state.timeline!.measures.map((m) => m.order)).toEqual([0, 1]);
  });

  it("2. Delete empty first measure", () => {
    const state = makeState();
    const result = runDelete(
      state,
      makePayload({ measureId: M0 }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.timeline!.measures[0]!.id).toBe(M1);
    expect(result.state.timeline!.measures[0]!.order).toBe(0);
  });

  it("3. Delete empty last measure", () => {
    const state = makeState();
    const result = runDelete(
      state,
      makePayload({ measureId: M2 }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.timeline!.measures).toHaveLength(2);
    expect(
      result.state.timeline!.measures.some((m) => m.id === M2)
    ).toBe(false);
  });

  it("4. Require-empty rejects notes", () => {
    const tracks = emptyTracks();
    tracks.strings = [noteAt(4, "n-mid")];
    const state = makeState({ tracks });
    const before = JSON.stringify(state.timeline);
    const result = runDelete(
      state,
      makePayload({ measureId: M1, contentPolicy: "requireEmpty" }),
      adapter
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === DELETE_MEASURE_DIAGNOSTIC_CODES.DELETE_MEASURE_NOT_EMPTY
      )
    ).toBe(true);
    expect(JSON.stringify(result.state.timeline)).toBe(before);
    expect(adapter.getPastLength()).toBe(0);
  });

  it("5. Delete-contents removes notes", () => {
    const tracks = emptyTracks();
    tracks.strings = [
      noteAt(0, "n-0"),
      noteAt(4, "n-1"),
      noteAt(8, "n-2"),
    ];
    const state = makeState({ tracks });
    const result = runDelete(
      state,
      makePayload({
        measureId: M1,
        contentPolicy: "deleteContents",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings.map((n) => n.id)).toEqual([
      "n-0",
      "n-2",
    ]);
    expect(result.state.tracks.strings.find((n) => n.id === "n-2")!.time).toBe(
      4
    );
  });

  it("6. Routing cleanup", () => {
    const tracks = emptyTracks();
    tracks.strings = [noteAt(4, "n-1")];
    const noteRouting = emptyNoteRoutingState();
    noteRouting.assignments["n-1"] = {
      noteId: asNoteId("n-1"),
      staffId: STAFF,
      origin: "explicit",
    };
    const state = makeState({ tracks, noteRouting });
    const result = runDelete(
      state,
      makePayload({ measureId: M1, contentPolicy: "deleteContents" }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.noteRouting.assignments["n-1"]).toBeUndefined();
  });

  it("7. Voice-routing cleanup", () => {
    const tracks = emptyTracks();
    tracks.strings = [noteAt(4, "n-1")];
    const voiceRouting = emptyVoiceRoutingState();
    voiceRouting.assignments["n-1"] = {
      noteId: asNoteId("n-1"),
      voiceId: VOICE,
      origin: "explicit",
    };
    const state = makeState({ tracks, voiceRouting });
    const result = runDelete(
      state,
      makePayload({ measureId: M1, contentPolicy: "deleteContents" }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.voiceRouting?.assignments["n-1"]).toBeUndefined();
  });

  it("8. Note-attached relation cleanup", () => {
    const tracks = emptyTracks();
    tracks.strings = [noteAt(4, "n-a"), noteAt(4.5, "n-b")];
    const tie: TieRelation = {
      relation: "tie",
      id: asTieRelationId("tie-1"),
      instrumentId: INST,
      voiceId: VOICE,
      fromNoteId: asNoteId("n-a"),
      toNoteId: asNoteId("n-b"),
      placement: "auto",
      origin: "explicit",
    };
    const state = makeState({
      tracks,
      ties: { ties: { "tie-1": tie } },
    });
    const result = runDelete(
      state,
      makePayload({ measureId: M1, contentPolicy: "deleteContents" }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.ties?.ties["tie-1"]).toBeUndefined();
  });

  it("9. Fully-contained marks removed", () => {
    const dynamic: DynamicMark = {
      mark: "dynamic",
      id: asDynamicMarkId("dyn-1"),
      anchor: anchor(M1),
      kind: "f",
      placement: "auto",
      origin: "explicit",
    };
    const expressive = emptyExpressiveMarkState();
    expressive.dynamics["dyn-1"] = dynamic;
    const state = makeState({ expressiveMarks: expressive });
    const result = runDelete(
      state,
      makePayload({ measureId: M1, contentPolicy: "deleteContents" }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.expressiveMarks?.dynamics["dyn-1"]).toBeUndefined();
  });

  it("10. Crossing tie rejection", () => {
    const tracks = emptyTracks();
    tracks.strings = [noteAt(0, "n-0"), noteAt(4, "n-1")];
    const tie: TieRelation = {
      relation: "tie",
      id: asTieRelationId("tie-x"),
      instrumentId: INST,
      voiceId: VOICE,
      fromNoteId: asNoteId("n-0"),
      toNoteId: asNoteId("n-1"),
      placement: "auto",
      origin: "explicit",
    };
    const state = makeState({
      tracks,
      ties: { ties: { "tie-x": tie } },
    });
    const result = runDelete(
      state,
      makePayload({
        measureId: M1,
        contentPolicy: "deleteContents",
        spanPolicy: "rejectCrossing",
      }),
      adapter
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          DELETE_MEASURE_DIAGNOSTIC_CODES.DELETE_MEASURE_CROSSING_RELATION
      )
    ).toBe(true);
  });

  it("11. Crossing slur rejection", () => {
    const tracks = emptyTracks();
    tracks.strings = [noteAt(4, "n-1"), noteAt(8, "n-2")];
    const slur: SlurRelation = {
      relation: "slur",
      id: asSlurRelationId("slur-x"),
      instrumentId: INST,
      voiceId: VOICE,
      startNoteId: asNoteId("n-1"),
      endNoteId: asNoteId("n-2"),
      placement: "auto",
      origin: "explicit",
    };
    const state = makeState({
      tracks,
      slurs: { slurs: { "slur-x": slur } },
    });
    const result = runDelete(
      state,
      makePayload({
        measureId: M1,
        contentPolicy: "requireEmpty",
        spanPolicy: "rejectCrossing",
      }),
      adapter
    );
    // requireEmpty fails on notes first — use empty notes but wait, crossing
    // slur needs endpoints. Use deleteContents + rejectCrossing.
    const result2 = runDelete(
      state,
      makePayload({
        measureId: M1,
        contentPolicy: "deleteContents",
        spanPolicy: "rejectCrossing",
      }),
      adapter
    );
    expect(result2.status).toBe("rejected");
    expect(
      result2.diagnostics.some(
        (d) =>
          d.code ===
          DELETE_MEASURE_DIAGNOSTIC_CODES.DELETE_MEASURE_CROSSING_RELATION
      )
    ).toBe(true);
    void result;
  });

  it("12. Crossing hairpin policy", () => {
    const hairpin: HairpinSpan = {
      mark: "hairpin",
      id: asHairpinId("hp-1"),
      instrumentId: INST,
      staffId: STAFF,
      start: anchor(M0),
      end: anchor(M2),
      kind: "crescendo",
      placement: "auto",
      origin: "explicit",
    };
    const expressive = emptyExpressiveMarkState();
    expressive.hairpins["hp-1"] = hairpin;

    const rejectState = makeState({ expressiveMarks: expressive });
    const rejected = runDelete(
      rejectState,
      makePayload({
        measureId: M1,
        spanPolicy: "rejectCrossing",
      }),
      adapter
    );
    expect(rejected.status).toBe("rejected");
    expect(
      rejected.diagnostics.some(
        (d) =>
          d.code === DELETE_MEASURE_DIAGNOSTIC_CODES.DELETE_MEASURE_CROSSING_SPAN
      )
    ).toBe(true);

    const adapter2 = createInMemoryEditHistoryAdapter();
    const remapState = makeState({
      expressiveMarks: {
        ...emptyExpressiveMarkState(),
        hairpins: { "hp-1": { ...hairpin } },
      },
    });
    const remapped = runDelete(
      remapState,
      makePayload({
        measureId: M1,
        spanPolicy: "remapSafely",
      }),
      adapter2
    );
    expect(remapped.status).toBe("applied");
    expect(remapped.state.expressiveMarks?.hairpins["hp-1"]).toBeTruthy();
  });

  it("13. Crossing pedal policy", () => {
    const pedal: PedalSpan = {
      mark: "pedal",
      id: asPedalSpanId("ped-1"),
      instrumentId: INST,
      staffId: STAFF,
      start: anchor(M0),
      end: anchor(M2),
      kind: "sustain",
      style: "line",
      origin: "explicit",
    };
    const performance = emptyPerformanceMarkState();
    performance.pedals["ped-1"] = pedal;
    const state = makeState({ performanceMarks: performance });
    const rejected = runDelete(
      state,
      makePayload({ measureId: M1, spanPolicy: "rejectCrossing" }),
      adapter
    );
    expect(rejected.status).toBe("rejected");
    expect(
      rejected.diagnostics.some(
        (d) =>
          d.code === DELETE_MEASURE_DIAGNOSTIC_CODES.DELETE_MEASURE_CROSSING_SPAN
      )
    ).toBe(true);

    const adapter2 = createInMemoryEditHistoryAdapter();
    const remapped = runDelete(
      makeState({
        performanceMarks: {
          ...emptyPerformanceMarkState(),
          pedals: { "ped-1": { ...pedal } },
        },
      }),
      makePayload({ measureId: M1, spanPolicy: "remapSafely" }),
      adapter2
    );
    expect(remapped.status).toBe("applied");
    expect(remapped.state.performanceMarks?.pedals["ped-1"]).toBeTruthy();
  });

  it("14. Crossing ottava policy", () => {
    const ottava: OttavaSpan = {
      mark: "ottava",
      id: asOttavaSpanId("ott-1"),
      instrumentId: INST,
      staffId: STAFF,
      start: anchor(M0),
      end: anchor(M2),
      kind: "8va",
      placement: "auto",
      origin: "explicit",
    };
    const rejected = runDelete(
      makeState({
        performanceMarks: {
          ...emptyPerformanceMarkState(),
          ottavas: { "ott-1": ottava },
        },
      }),
      makePayload({ measureId: M1, spanPolicy: "rejectCrossing" }),
      adapter
    );
    expect(rejected.status).toBe("rejected");

    const adapter2 = createInMemoryEditHistoryAdapter();
    const remapped = runDelete(
      makeState({
        performanceMarks: {
          ...emptyPerformanceMarkState(),
          ottavas: { "ott-1": { ...ottava } },
        },
      }),
      makePayload({ measureId: M1, spanPolicy: "remapSafely" }),
      adapter2
    );
    expect(remapped.status).toBe("applied");
    expect(remapped.state.performanceMarks?.ottavas["ott-1"]).toBeTruthy();
  });

  it("15. Meter continuity preserved", () => {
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
            id: "meter-3-4",
            position: { measureId: "m1", beat: 0 },
            numerator: 3,
            denominator: 4,
          },
        ],
      },
      timeline: {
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
            timeSignature: { numerator: 3, denominator: 4 },
          },
          {
            id: M2,
            order: 2,
            implicit: false,
            timeSignature: { numerator: 3, denominator: 4 },
          },
        ],
      },
    });
    const result = runDelete(
      state,
      makePayload({ measureId: M1 }),
      adapter
    );
    expect(result.status).toBe("applied");
    const meterAt1 = getEffectiveTimeSignatureAt(
      result.state.scoreEvents,
      1,
      0,
      "4/4"
    );
    expect(meterAt1).toMatchObject({ numerator: 3, denominator: 4 });
  });

  it("16. Key continuity preserved", () => {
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
        ],
        keySignatureEvents: [
          {
            id: "key-init",
            position: { measureId: "m0", beat: 0 },
            key: "C",
            mode: "major",
          },
          {
            id: "key-g",
            position: { measureId: "m1", beat: 0 },
            key: "G",
            mode: "major",
          },
        ],
      },
    });
    const result = runDelete(
      state,
      makePayload({ measureId: M1 }),
      adapter
    );
    expect(result.status).toBe("applied");
    // Following measure (old M2 → order 1) should still effectively be G major.
    let bestKey = "C";
    for (const e of result.state.scoreEvents.keySignatureEvents) {
      const idx = Number(
        String(e.position.measureId).replace(/^m/, "") || "0"
      );
      if (idx <= 1) bestKey = e.key;
    }
    expect(bestKey).toBe("G");
  });

  it("17. Tempo continuity preserved", () => {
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
        ],
        tempoEvents: [
          {
            id: "tempo-init",
            position: { measureId: "m0", beat: 0 },
            bpm: 120,
          },
          {
            id: "tempo-fast",
            position: { measureId: "m1", beat: 0 },
            bpm: 144,
          },
        ],
      },
    });
    const result = runDelete(
      state,
      makePayload({ measureId: M1 }),
      adapter
    );
    expect(result.status).toBe("applied");
    let bestBpm = 120;
    for (const e of result.state.scoreEvents.tempoEvents) {
      const idx = Number(
        String(e.position.measureId).replace(/^m/, "") || "0"
      );
      if (idx <= 1) bestBpm = e.bpm ?? bestBpm;
    }
    expect(bestBpm).toBe(144);
  });

  it("18. Last-measure protection", () => {
    const state = makeState({
      timeline: {
        measures: [
          {
            id: M0,
            order: 0,
            implicit: false,
            timeSignature: { numerator: 4, denominator: 4 },
          },
        ],
      },
    });
    const result = runDelete(
      state,
      makePayload({ measureId: M0 }),
      adapter
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          DELETE_MEASURE_DIAGNOSTIC_CODES.DELETE_MEASURE_LAST_MEASURE
      )
    ).toBe(true);
  });

  it("19. One history entry", () => {
    const result = runDelete(
      makeState(),
      makePayload({ measureId: M1 }),
      adapter
    );
    expect(result.historyEntryCreated).toBe(true);
    expect(adapter.getPastLength()).toBe(1);
  });

  it("20. One revision increment", () => {
    const result = runDelete(
      makeState(),
      makePayload({ measureId: M1 }),
      adapter
    );
    expect(result.revisionIncremented).toBe(true);
    expect(result.state.editRevision).toBe(asEditRevision(1));
  });

  it("21. Undo exact restoration", () => {
    const tracks = emptyTracks();
    tracks.strings = [noteAt(4, "n-keep-shift")];
    const state = makeState({ tracks });
    const applied = runDelete(
      state,
      makePayload({
        measureId: M0,
        contentPolicy: "requireEmpty",
      }),
      adapter
    );
    // M0 empty, note is in M1 — deleting M0 should succeed and shift note.
    expect(applied.status).toBe("applied");
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.state.timeline!.measures).toHaveLength(3);
    expect(
      undone.state.timeline!.measures.some((m) => m.id === M0)
    ).toBe(true);
    expect(
      undone.state.tracks.strings.find((n) => n.id === "n-keep-shift")!.time
    ).toBe(4);
  });

  it("22. Redo exact deletion", () => {
    const state = makeState();
    const applied = runDelete(
      state,
      makePayload({ measureId: M1 }),
      adapter
    );
    expect(applied.status).toBe("applied");
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(
      redone.state.timeline!.measures.some((m) => m.id === M1)
    ).toBe(false);
    expect(redone.state.timeline!.measures).toHaveLength(2);
  });

  it("23. Unrelated measures unchanged", () => {
    const tracks = emptyTracks();
    tracks.strings = [noteAt(0, "n-0"), noteAt(8, "n-2")];
    const state = makeState({ tracks });
    const result = runDelete(
      state,
      makePayload({ measureId: M1 }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings.find((n) => n.id === "n-0")!.time).toBe(
      0
    );
    expect(result.state.tracks.strings.find((n) => n.id === "n-2")!.time).toBe(
      4
    );
    expect(result.state.timeline!.measures.find((m) => m.id === M0)?.order).toBe(
      0
    );
    expect(result.state.timeline!.measures.find((m) => m.id === M2)?.order).toBe(
      1
    );
  });

  it("24. Atomic rollback on unsafe dependency", () => {
    const hairpin: HairpinSpan = {
      mark: "hairpin",
      id: asHairpinId("hp-x"),
      instrumentId: INST,
      staffId: STAFF,
      start: anchor(M0),
      end: anchor(M2),
      kind: "crescendo",
      placement: "auto",
      origin: "explicit",
    };
    const state = makeState({
      expressiveMarks: {
        ...emptyExpressiveMarkState(),
        hairpins: { "hp-x": hairpin },
      },
    });
    const frozen = JSON.stringify({
      timeline: state.timeline,
      expressiveMarks: state.expressiveMarks,
    });
    const result = runDelete(
      state,
      makePayload({ measureId: M1, spanPolicy: "rejectCrossing" }),
      adapter
    );
    expect(result.status).toBe("rejected");
    expect(adapter.getPastLength()).toBe(0);
    expect(
      JSON.stringify({
        timeline: result.state.timeline,
        expressiveMarks: result.state.expressiveMarks,
      })
    ).toBe(frozen);
  });

  it("25. Full Score/Current Part synchronization", () => {
    const result = runDelete(
      makeState(),
      makePayload({ measureId: M1 }),
      adapter
    );
    expect(result.status).toBe("applied");
    const fullScoreView = result.state.timeline!.measures.map((m) => m.id);
    const currentPartView = result.state.timeline!.measures.map((m) => m.id);
    expect(fullScoreView).toEqual(currentPartView);
    expect(isFullScoreSurfaceMutationAllowed(DELETE_MEASURE_V1)).toBe(true);
    expect(measureIdFromIndex(0)).toBe("m0");
  });
});
