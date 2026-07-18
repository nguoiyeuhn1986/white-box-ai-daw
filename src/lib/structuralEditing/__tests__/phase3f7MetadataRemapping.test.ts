/**
 * Phase 3F.7 — Relation and span structural remapping.
 * Remaps existing metadata only — no relation editing UI.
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
  asDynamicMarkId,
  asExpressionTextId,
  asHairpinId,
  emptyExpressiveMarkState,
  type DynamicMark,
  type ExpressionTextMark,
  type HairpinSpan,
} from "@/types/expressiveMarks";
import {
  asOttavaSpanId,
  asPedalSpanId,
  emptyPerformanceMarkState,
  type OttavaSpan,
  type PedalSpan,
} from "@/types/performanceMarks";
import { asTieRelationId, emptyTieRelationState } from "@/types/notationTie";
import { asSlurRelationId, emptySlurRelationState } from "@/types/notationSlur";
import {
  asTupletGroupId,
  emptyTupletGroupState,
} from "@/types/notationTuplet";
import {
  asBeamOverrideId,
  emptyBeamOverrideState,
} from "@/types/beamOverride";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import { getEffectiveTimeSignatureAt } from "@/lib/scoreEvents";
import {
  DELETE_MEASURE_V1,
  DELETE_MEASURE_COMMAND_VERSION,
  INSERT_MEASURE_V1,
  INSERT_MEASURE_COMMAND_VERSION,
  JOIN_MEASURES_V1,
  METADATA_REMAP_DIAGNOSTIC_CODES,
  SPLIT_JOIN_COMMAND_VERSION,
  SPLIT_MEASURE_V1,
  assertInsertMetadataIdentityPreserved,
  assertNoPersistedRenderFragments,
  createStructuralMeasureRegistry,
  validateNoDanglingStructuralMetadata,
  type DeleteMeasureCommandPayloadV1,
  type InsertMeasureCommandPayloadV1,
  type JoinMeasuresCommandPayloadV1,
  type SplitMeasureCommandPayloadV1,
} from "@/lib/structuralEditing";

const M0 = asMeasureId("m-alpha");
const M1 = asMeasureId("m-beta");
const M2 = asMeasureId("m-gamma");
const INST = asInstrumentId("inst-vln");
const STAFF = asStaffId("staff-vln");
const VOICE = asVoiceId("voice-1");

function r(n: number, d: number) {
  return normalizeRational({ numerator: n, denominator: d });
}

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

function anchor(measureId: typeof M0 | typeof M1 | typeof M2, num = 0, den = 1) {
  return {
    instrumentId: INST,
    staffId: STAFF,
    measureId,
    position: r(num, den),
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
    expressiveMarks: emptyExpressiveMarkState(),
    performanceMarks: emptyPerformanceMarkState(),
    ties: emptyTieRelationState(),
    slurs: emptySlurRelationState(),
    tuplets: emptyTupletGroupState(),
    beamOverrides: emptyBeamOverrideState(),
    ...overrides,
  };
}

function runCommand(
  state: CommandBusHistoryState,
  type: string,
  version: number,
  payload: unknown,
  adapter: EditHistoryAdapter
) {
  const idFactory = createSequentialEditingIdFactory({
    prefix: "3f7",
    start: 1,
  });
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
      id: asEditTransactionId("tx-3f7"),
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

function runInsert(
  state: CommandBusHistoryState,
  payload: InsertMeasureCommandPayloadV1,
  adapter: EditHistoryAdapter
) {
  return runCommand(
    state,
    INSERT_MEASURE_V1,
    INSERT_MEASURE_COMMAND_VERSION,
    payload,
    adapter
  );
}

function runDelete(
  state: CommandBusHistoryState,
  payload: DeleteMeasureCommandPayloadV1,
  adapter: EditHistoryAdapter
) {
  return runCommand(
    state,
    DELETE_MEASURE_V1,
    DELETE_MEASURE_COMMAND_VERSION,
    payload,
    adapter
  );
}

function runSplit(
  state: CommandBusHistoryState,
  payload: SplitMeasureCommandPayloadV1,
  adapter: EditHistoryAdapter
) {
  return runCommand(
    state,
    SPLIT_MEASURE_V1,
    SPLIT_JOIN_COMMAND_VERSION,
    payload,
    adapter
  );
}

function runJoin(
  state: CommandBusHistoryState,
  payload: JoinMeasuresCommandPayloadV1,
  adapter: EditHistoryAdapter
) {
  return runCommand(
    state,
    JOIN_MEASURES_V1,
    SPLIT_JOIN_COMMAND_VERSION,
    payload,
    adapter
  );
}

describe("Phase 3F.7 relation and span structural remapping", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
  });

  it("1. Tie survives measure insertion", () => {
    const ties = emptyTieRelationState();
    ties.ties["tie-1"] = {
      relation: "tie",
      id: asTieRelationId("tie-1"),
      instrumentId: INST,
      voiceId: VOICE,
      fromNoteId: asNoteId("n-a"),
      toNoteId: asNoteId("n-b"),
      placement: "auto",
      origin: "explicit",
    };
    const tracks = emptyTracks();
    tracks.strings = [noteAt(0, "n-a"), noteAt(1, "n-b"), noteAt(4, "n-c")];
    const before = makeState({ tracks, ties });
    const result = runInsert(
      before,
      {
        insertionPoint: { position: "after", measureId: M0 },
        durationSpec: { type: "inherit" },
        meterPolicy: "inheritPrevious",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.ties?.ties["tie-1"]).toBeTruthy();
    expect(result.state.ties?.ties["tie-1"]!.fromNoteId).toBe(asNoteId("n-a"));
    expect(assertInsertMetadataIdentityPreserved({ before, after: result.state }).ok).toBe(
      true
    );
  });

  it("2. Slur survives insertion", () => {
    const slurs = emptySlurRelationState();
    slurs.slurs["slur-1"] = {
      relation: "slur",
      id: asSlurRelationId("slur-1"),
      instrumentId: INST,
      voiceId: VOICE,
      startNoteId: asNoteId("n-a"),
      endNoteId: asNoteId("n-b"),
      placement: "auto",
      origin: "explicit",
    };
    const tracks = emptyTracks();
    tracks.strings = [noteAt(0, "n-a"), noteAt(1, "n-b")];
    const before = makeState({ tracks, slurs });
    const result = runInsert(
      before,
      {
        insertionPoint: { position: "start" },
        durationSpec: { type: "inherit" },
        meterPolicy: "inheritNext",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.slurs?.slurs["slur-1"]!.startNoteId).toBe(
      asNoteId("n-a")
    );
  });

  it("3. Tuplet follows note IDs", () => {
    const tuplets = emptyTupletGroupState();
    tuplets.tuplets["tup-1"] = {
      relation: "tuplet",
      id: asTupletGroupId("tup-1"),
      instrumentId: INST,
      voiceId: VOICE,
      noteIds: [asNoteId("n-a"), asNoteId("n-b"), asNoteId("n-c")],
      actualNotes: 3,
      normalNotes: 2,
      bracket: "auto",
      numberDisplay: "number",
      origin: "explicit",
    };
    const tracks = emptyTracks();
    tracks.strings = [
      noteAt(0, "n-a"),
      noteAt(0.5, "n-b"),
      noteAt(1, "n-c"),
    ];
    const before = makeState({ tracks, tuplets });
    const result = runInsert(
      before,
      {
        insertionPoint: { position: "end" },
        durationSpec: { type: "inherit" },
        meterPolicy: "inheritPrevious",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.tuplets?.tuplets["tup-1"]!.noteIds.map(String)).toEqual([
      "n-a",
      "n-b",
      "n-c",
    ]);
  });

  it("4. Beam group follows note IDs", () => {
    const beamOverrides = emptyBeamOverrideState();
    beamOverrides.overrides["beam-1"] = {
      relation: "beamOverride",
      id: asBeamOverrideId("beam-1"),
      instrumentId: INST,
      voiceId: VOICE,
      mode: "beam",
      noteIds: [asNoteId("n-a"), asNoteId("n-b")],
      origin: "explicit",
    };
    const tracks = emptyTracks();
    tracks.strings = [noteAt(0, "n-a"), noteAt(0.5, "n-b")];
    const before = makeState({ tracks, beamOverrides });
    const result = runInsert(
      before,
      {
        insertionPoint: { position: "after", measureId: M1 },
        durationSpec: { type: "inherit" },
        meterPolicy: "inheritPrevious",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.beamOverrides?.overrides["beam-1"]!.noteIds.map(String)).toEqual([
      "n-a",
      "n-b",
    ]);
  });

  it("5. Dynamic anchor survives insertion", () => {
    const dynamic: DynamicMark = {
      mark: "dynamic",
      id: asDynamicMarkId("dyn-1"),
      anchor: anchor(M1, 1, 4),
      kind: "f",
      placement: "auto",
      origin: "explicit",
    };
    const expressive = emptyExpressiveMarkState();
    expressive.dynamics["dyn-1"] = dynamic;
    const before = makeState({ expressiveMarks: expressive });
    const result = runInsert(
      before,
      {
        insertionPoint: { position: "before", measureId: M1 },
        durationSpec: { type: "inherit" },
        meterPolicy: "inheritPrevious",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.expressiveMarks?.dynamics["dyn-1"]!.anchor.measureId).toBe(
      M1
    );
  });

  it("6. Hairpin survives insertion", () => {
    const hairpin: HairpinSpan = {
      mark: "hairpin",
      id: asHairpinId("hp-1"),
      instrumentId: INST,
      staffId: STAFF,
      start: anchor(M0, 0, 1),
      end: anchor(M1, 1, 2),
      kind: "crescendo",
      placement: "auto",
      origin: "explicit",
    };
    const expressive = emptyExpressiveMarkState();
    expressive.hairpins["hp-1"] = hairpin;
    const before = makeState({ expressiveMarks: expressive });
    const result = runInsert(
      before,
      {
        insertionPoint: { position: "end" },
        durationSpec: { type: "inherit" },
        meterPolicy: "inheritPrevious",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    const span = result.state.expressiveMarks?.hairpins["hp-1"];
    expect(span).toBeDefined();
    if (!span) throw new Error("expected hairpin");
    expect(span.start.measureId).toBe(M0);
    expect(span.end.measureId).toBe(M1);
  });

  it("7. Pedal survives insertion", () => {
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
    const before = makeState({ performanceMarks: performance });
    const result = runInsert(
      before,
      {
        insertionPoint: { position: "after", measureId: M0 },
        durationSpec: { type: "inherit" },
        meterPolicy: "inheritPrevious",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.performanceMarks?.pedals["ped-1"]!.start.measureId).toBe(
      M0
    );
    expect(result.state.performanceMarks?.pedals["ped-1"]!.end.measureId).toBe(
      M2
    );
  });

  it("8. Ottava survives insertion without pitch mutation", () => {
    const ottava: OttavaSpan = {
      mark: "ottava",
      id: asOttavaSpanId("ott-1"),
      instrumentId: INST,
      staffId: STAFF,
      start: anchor(M0),
      end: anchor(M1),
      kind: "8va",
      placement: "auto",
      origin: "explicit",
    };
    const performance = emptyPerformanceMarkState();
    performance.ottavas["ott-1"] = ottava;
    const tracks = emptyTracks();
    tracks.strings = [noteAt(0, "n-pitch")];
    const before = makeState({ tracks, performanceMarks: performance });
    const result = runInsert(
      before,
      {
        insertionPoint: { position: "end" },
        durationSpec: { type: "inherit" },
        meterPolicy: "inheritPrevious",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.performanceMarks?.ottavas["ott-1"]).toBeTruthy();
    expect(result.state.tracks.strings.find((n) => n.id === "n-pitch")!.pitch).toBe(
      "C4"
    );
  });

  it("9. Point mark in deleted measure handled by policy", () => {
    const dynamic: DynamicMark = {
      mark: "dynamic",
      id: asDynamicMarkId("dyn-del"),
      anchor: anchor(M1),
      kind: "p",
      placement: "auto",
      origin: "explicit",
    };
    const expressive = emptyExpressiveMarkState();
    expressive.dynamics["dyn-del"] = dynamic;
    const state = makeState({ expressiveMarks: expressive });

    const rejected = runDelete(
      state,
      {
        measureId: M1,
        contentPolicy: "requireEmpty",
        spanPolicy: "rejectCrossing",
      },
      adapter
    );
    expect(rejected.status).toBe("rejected");
    expect(
      rejected.diagnostics.some(
        (d) =>
          d.code ===
          METADATA_REMAP_DIAGNOSTIC_CODES.STRUCTURAL_POINT_ANCHOR_DELETED
      )
    ).toBe(true);

    const deleted = runDelete(
      state,
      {
        measureId: M1,
        contentPolicy: "deleteContents",
        spanPolicy: "rejectCrossing",
      },
      adapter
    );
    expect(deleted.status).toBe("applied");
    expect(deleted.state.expressiveMarks?.dynamics["dyn-del"]).toBeUndefined();
  });

  it("10. Relation endpoint deletion cleanup", () => {
    const ties = emptyTieRelationState();
    ties.ties["tie-del"] = {
      relation: "tie",
      id: asTieRelationId("tie-del"),
      instrumentId: INST,
      voiceId: VOICE,
      fromNoteId: asNoteId("n-keep"),
      toNoteId: asNoteId("n-gone"),
      placement: "auto",
      origin: "explicit",
    };
    const tracks = emptyTracks();
    tracks.strings = [noteAt(0, "n-keep"), noteAt(4, "n-gone")];
    const result = runDelete(
      makeState({ tracks, ties }),
      {
        measureId: M1,
        contentPolicy: "deleteContents",
        spanPolicy: "remapSafely",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.ties?.ties["tie-del"]).toBeUndefined();
    expect(result.state.tracks.strings.map((n) => n.id)).toEqual(["n-keep"]);
  });

  it("11. Crossing tie deletion rejection", () => {
    const ties = emptyTieRelationState();
    ties.ties["tie-x"] = {
      relation: "tie",
      id: asTieRelationId("tie-x"),
      instrumentId: INST,
      voiceId: VOICE,
      fromNoteId: asNoteId("n0"),
      toNoteId: asNoteId("n2"),
      placement: "auto",
      origin: "explicit",
    };
    const tracks = emptyTracks();
    tracks.strings = [noteAt(0, "n0"), noteAt(8, "n2")];
    const result = runDelete(
      makeState({ tracks, ties }),
      {
        measureId: M1,
        contentPolicy: "requireEmpty",
        spanPolicy: "rejectCrossing",
      },
      adapter
    );
    expect(result.status).toBe("rejected");
  });

  it("12. Hairpin crossing deletion range", () => {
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
    const expressive = emptyExpressiveMarkState();
    expressive.hairpins["hp-x"] = hairpin;
    const result = runDelete(
      makeState({ expressiveMarks: expressive }),
      {
        measureId: M1,
        contentPolicy: "requireEmpty",
        spanPolicy: "rejectCrossing",
      },
      adapter
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          METADATA_REMAP_DIAGNOSTIC_CODES.STRUCTURAL_SPAN_ENDPOINT_DELETED
      )
    ).toBe(true);
  });

  it("13. Pedal crossing deletion range", () => {
    const pedal: PedalSpan = {
      mark: "pedal",
      id: asPedalSpanId("ped-x"),
      instrumentId: INST,
      staffId: STAFF,
      start: anchor(M0),
      end: anchor(M2),
      kind: "sustain",
      style: "line",
      origin: "explicit",
    };
    const performance = emptyPerformanceMarkState();
    performance.pedals["ped-x"] = pedal;
    const result = runDelete(
      makeState({ performanceMarks: performance }),
      {
        measureId: M1,
        contentPolicy: "requireEmpty",
        spanPolicy: "rejectCrossing",
      },
      adapter
    );
    expect(result.status).toBe("rejected");
  });

  it("14. Ottava crossing deletion range", () => {
    const ottava: OttavaSpan = {
      mark: "ottava",
      id: asOttavaSpanId("ott-x"),
      instrumentId: INST,
      staffId: STAFF,
      start: anchor(M0),
      end: anchor(M2),
      kind: "8vb",
      placement: "auto",
      origin: "explicit",
    };
    const performance = emptyPerformanceMarkState();
    performance.ottavas["ott-x"] = ottava;
    const result = runDelete(
      makeState({ performanceMarks: performance }),
      {
        measureId: M1,
        contentPolicy: "requireEmpty",
        spanPolicy: "rejectCrossing",
      },
      adapter
    );
    expect(result.status).toBe("rejected");
  });

  it("15. Split remaps point anchor", () => {
    const dynamic: DynamicMark = {
      mark: "dynamic",
      id: asDynamicMarkId("dyn-split"),
      anchor: anchor(M0, 3, 4),
      kind: "mf",
      placement: "auto",
      origin: "explicit",
    };
    const expressive = emptyExpressiveMarkState();
    expressive.dynamics["dyn-split"] = dynamic;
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
    const mark = result.state.expressiveMarks?.dynamics["dyn-split"];
    expect(mark).toBeDefined();
    if (!mark) throw new Error("expected dynamic");
    expect(mark.anchor.measureId).not.toBe(M0);
    expect(mark.anchor.position).toEqual(r(1, 4));
  });

  it("16. Split remaps span endpoints", () => {
    const hairpin: HairpinSpan = {
      mark: "hairpin",
      id: asHairpinId("hp-split"),
      instrumentId: INST,
      staffId: STAFF,
      start: anchor(M0, 1, 4),
      end: anchor(M0, 3, 4),
      kind: "diminuendo",
      placement: "auto",
      origin: "explicit",
    };
    const expressive = emptyExpressiveMarkState();
    expressive.hairpins["hp-split"] = hairpin;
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
    const span = result.state.expressiveMarks?.hairpins["hp-split"];
    expect(span).toBeDefined();
    if (!span) throw new Error("expected hairpin");
    expect(span.id).toBe(asHairpinId("hp-split"));
    expect(span.start.measureId).toBe(M0);
    expect(span.end.measureId).not.toBe(M0);
  });

  it("17. Join shifts second-measure dynamic", () => {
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
    const rightId = split.state.timeline!.measures.find(
      (m) => m.order === 1
    )!.id;
    const dynamic: DynamicMark = {
      mark: "dynamic",
      id: asDynamicMarkId("dyn-join"),
      anchor: {
        instrumentId: INST,
        staffId: STAFF,
        measureId: rightId,
        position: r(1, 4),
      },
      kind: "f",
      placement: "auto",
      origin: "explicit",
    };
    const expressive = emptyExpressiveMarkState();
    expressive.dynamics["dyn-join"] = dynamic;
    const joined = runJoin(
      { ...split.state, expressiveMarks: expressive },
      {
        firstMeasureId: M0,
        secondMeasureId: rightId,
        meterPolicy: "deriveMeterWhenRepresentable",
      },
      createInMemoryEditHistoryAdapter()
    );
    expect(joined.status).toBe("applied");
    const mark = joined.state.expressiveMarks?.dynamics["dyn-join"];
    expect(mark).toBeDefined();
    if (!mark) throw new Error("expected dynamic");
    expect(mark.anchor.measureId).toBe(M0);
    expect(mark.anchor.position).toEqual(r(3, 4));
  });

  it("18. Join shifts expression text", () => {
    const split = runSplit(
      makeState(),
      {
        measureId: M0,
        splitPosition: r(1, 2),
        meterPolicy: "deriveValidMeters",
      },
      adapter
    );
    const rightId = split.state.timeline!.measures.find(
      (m) => m.order === 1
    )!.id;
    const text: ExpressionTextMark = {
      mark: "expressionText",
      id: asExpressionTextId("expr-1"),
      anchor: {
        instrumentId: INST,
        staffId: STAFF,
        measureId: rightId,
        position: r(0, 1),
      },
      category: "expression",
      text: "dolce",
      placement: "auto",
      textStyle: "italic",
      origin: "explicit",
    };
    const expressive = emptyExpressiveMarkState();
    expressive.expressionTexts["expr-1"] = text;
    const joined = runJoin(
      { ...split.state, expressiveMarks: expressive },
      {
        firstMeasureId: M0,
        secondMeasureId: rightId,
        meterPolicy: "deriveMeterWhenRepresentable",
      },
      createInMemoryEditHistoryAdapter()
    );
    expect(joined.status).toBe("applied");
    expect(
      joined.state.expressiveMarks?.expressionTexts["expr-1"]!.anchor.position
    ).toEqual(r(1, 2));
  });

  it("19. Duplicate mark conflict after join", () => {
    const split = runSplit(
      makeState(),
      {
        measureId: M0,
        splitPosition: r(1, 2),
        meterPolicy: "deriveValidMeters",
      },
      adapter
    );
    const rightId = split.state.timeline!.measures.find(
      (m) => m.order === 1
    )!.id;
    const expressive = emptyExpressiveMarkState();
    expressive.dynamics["dyn-a"] = {
      mark: "dynamic",
      id: asDynamicMarkId("dyn-a"),
      anchor: anchor(M0, 3, 4),
      kind: "p",
      placement: "auto",
      origin: "explicit",
    };
    expressive.dynamics["dyn-b"] = {
      mark: "dynamic",
      id: asDynamicMarkId("dyn-b"),
      anchor: {
        instrumentId: INST,
        staffId: STAFF,
        measureId: rightId,
        position: r(1, 4),
      },
      kind: "f",
      placement: "auto",
      origin: "explicit",
    };
    const joined = runJoin(
      { ...split.state, expressiveMarks: expressive },
      {
        firstMeasureId: M0,
        secondMeasureId: rightId,
        meterPolicy: "deriveMeterWhenRepresentable",
      },
      createInMemoryEditHistoryAdapter()
    );
    expect(joined.status).toBe("rejected");
    expect(
      joined.diagnostics.some(
        (d) =>
          d.code ===
          METADATA_REMAP_DIAGNOSTIC_CODES.STRUCTURAL_MARK_DUPLICATE_AFTER_JOIN
      )
    ).toBe(true);
  });

  it("20. Meter event repair", () => {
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
            position: { measureId: "m1", beat: 0 },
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
        keySignatureEvents: [
          {
            id: "key-init",
            position: { measureId: "m0", beat: 0 },
            key: "C",
            mode: "major",
          },
        ],
      },
    });
    const result = runDelete(
      state,
      {
        measureId: M0,
        contentPolicy: "requireEmpty",
        spanPolicy: "rejectCrossing",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    const ts = getEffectiveTimeSignatureAt(result.state.scoreEvents, 0, 0, "4/4");
    expect(ts.numerator).toBe(3);
    expect(ts.denominator).toBe(8);
  });

  it("21. Key event repair", () => {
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
        measureId: M0,
        contentPolicy: "requireEmpty",
        spanPolicy: "rejectCrossing",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    let best = "C";
    for (const e of result.state.scoreEvents.keySignatureEvents) {
      const idx = Number(String(e.position.measureId).replace(/^m/, "") || "0");
      if (idx <= 0) best = e.key;
    }
    expect(best).toBe("G");
  });

  it("22. Tempo event repair", () => {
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
        keySignatureEvents: [
          {
            id: "key-init",
            position: { measureId: "m0", beat: 0 },
            key: "C",
            mode: "major",
          },
        ],
      },
    });
    const result = runDelete(
      state,
      {
        measureId: M0,
        contentPolicy: "requireEmpty",
        spanPolicy: "rejectCrossing",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    let best = 120;
    for (const e of result.state.scoreEvents.tempoEvents) {
      const idx = Number(String(e.position.measureId).replace(/^m/, "") || "0");
      if (idx <= 0) best = e.bpm ?? best;
    }
    expect(best).toBe(144);
  });

  it("23. No dangling IDs", () => {
    const ties = emptyTieRelationState();
    ties.ties["tie-ok"] = {
      relation: "tie",
      id: asTieRelationId("tie-ok"),
      instrumentId: INST,
      voiceId: VOICE,
      fromNoteId: asNoteId("n-a"),
      toNoteId: asNoteId("n-b"),
      placement: "auto",
      origin: "explicit",
    };
    const tracks = emptyTracks();
    tracks.strings = [noteAt(0, "n-a"), noteAt(1, "n-b")];
    const result = runInsert(
      makeState({ tracks, ties }),
      {
        insertionPoint: { position: "end" },
        durationSpec: { type: "inherit" },
        meterPolicy: "inheritPrevious",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(validateNoDanglingStructuralMetadata(result.state).ok).toBe(true);
  });

  it("24. No render fragments persisted", () => {
    const result = runInsert(
      makeState(),
      {
        insertionPoint: { position: "end" },
        durationSpec: { type: "inherit" },
        meterPolicy: "inheritPrevious",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(assertNoPersistedRenderFragments(result.state).ok).toBe(true);
    expect(JSON.stringify(result.state)).not.toMatch(/hitbox|svgFragment/i);
  });

  it("25. Input immutability", () => {
    const ties = emptyTieRelationState();
    ties.ties["tie-imm"] = {
      relation: "tie",
      id: asTieRelationId("tie-imm"),
      instrumentId: INST,
      voiceId: VOICE,
      fromNoteId: asNoteId("n-a"),
      toNoteId: asNoteId("n-b"),
      placement: "auto",
      origin: "explicit",
    };
    const tracks = emptyTracks();
    tracks.strings = [noteAt(0, "n-a"), noteAt(1, "n-b")];
    const before = makeState({ tracks, ties });
    const snapshot = JSON.stringify(before);
    const result = runInsert(
      before,
      {
        insertionPoint: { position: "after", measureId: M0 },
        durationSpec: { type: "inherit" },
        meterPolicy: "inheritPrevious",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(JSON.stringify(before)).toBe(snapshot);
  });
});
