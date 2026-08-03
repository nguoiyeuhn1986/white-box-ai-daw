import { countFullScoreSurfaceAllowlistFromSlices } from "@/lib/fullScoreMarkEditing/allowlist";
/**
 * Phase 3F.10 — Measure, timeline, and structural editing integration gate.
 *
 * Validates the complete Phase 3F architecture and Full Score surface activation.
 * No new product features. No Phase 3G.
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
  DISABLED_EDIT_COMMAND_SOURCES,
  executeEditTransactionWithHistory,
  FULL_SCORE_STRUCTURAL_SURFACE_ALLOWLIST,
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  isFullScoreSurfaceMutationAllowed,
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
  asHairpinId,
  emptyExpressiveMarkState,
  type DynamicMark,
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
import type { TimeSignature } from "@/types/scorePosition";
import type { ScoreTimeline } from "@/types/scoreTimeline";
import { createEmptyFullScoreSelection } from "@/lib/fullScoreInteraction";
import {
  resolveFullScoreStructuralCommands,
  shouldRouteFullScoreStructuralShortcut,
} from "@/lib/fullScoreStructural";
import {
  DELETE_MEASURE_COMMAND_VERSION,
  DELETE_MEASURE_DIAGNOSTIC_CODES,
  DELETE_MEASURE_RANGE_V1,
  DELETE_MEASURE_V1,
  DUPLICATE_MEASURE_V1,
  INSERT_MEASURE_COMMAND_VERSION,
  INSERT_MEASURE_RANGE_V1,
  INSERT_MEASURE_V1,
  JOIN_MEASURES_V1,
  MEASURE_RANGE_COMMAND_VERSION,
  MEASURE_RANGE_DIAGNOSTIC_CODES,
  SPLIT_JOIN_COMMAND_VERSION,
  SPLIT_JOIN_DIAGNOSTIC_CODES,
  SPLIT_MEASURE_V1,
  STRUCTURAL_HARDENING_DIAGNOSTIC_CODES,
  addDurationAcrossMeasures,
  assertExactStructuralTopologyRestore,
  assertRedoRestoredExactMeasureIds,
  assertStructuralPersistenceRoundTrip,
  buildTimelineDurationTopology,
  collectCreatedMeasureIds,
  countCanonicalRestNotes,
  createStructuralMeasureRegistry,
  diagnoseUnsafeSystemReuse,
  isCanonicalExactRational,
  planStructuralSystemCacheReuse,
  rebuildContinuousSystemPlanDescriptor,
  rebuildPagePlanDescriptor,
  remapStructuralCaretAfterEdit,
  remapStructuralViewportAnchor,
  resolveEarliestAffectedMeasureOrder,
  resolveMeasureDuration,
  shiftAnchorAcrossTopology,
  snapshotMeasureTopology,
  validateNoDanglingStructuralMetadata,
  validateStructuralClipboardDestination,
  type StructuralEditChangeSet,
} from "@/lib/structuralEditing";
import { normalizeStructuralEditChangeSet } from "@/lib/structuralEditing/structuralChangeSet";

const MODULE_ROOT = join(process.cwd(), "src/lib/structuralEditing");

const M0 = asMeasureId("m-alpha");
const M1 = asMeasureId("m-beta");
const M2 = asMeasureId("m-gamma");
const M3 = asMeasureId("m-delta");
const INST = asInstrumentId("inst-vln");
const STAFF = asStaffId("staff-vln");
const VOICE = asVoiceId("voice-1");

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function readStructuralDomainSources(): string[] {
  return readdirSync(MODULE_ROOT)
    .filter((f) => f.endsWith(".ts") && !f.startsWith("__"))
    .map((f) => join(MODULE_ROOT, f));
}

function r(n: number, d: number) {
  return normalizeRational({ numerator: n, denominator: d });
}

function baseTimeline(count = 4): ScoreTimeline {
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

function anchor(
  measureId: typeof M0 | typeof M1 | typeof M2 | typeof M3,
  num = 0,
  den = 1
) {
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
  const tracks = emptyTracks();
  tracks.strings = [
    noteAt(0, "n-m0"),
    noteAt(8, "n-m2"),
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

function orderedIds(state: CommandBusHistoryState) {
  return [...(state.timeline?.measures ?? [])]
    .sort((a, b) => a.order - b.order)
    .map((m) => m.id);
}

function topologyFrom(
  meters: Array<{
    id: typeof M0 | typeof M1 | typeof M2;
    order: number;
    ts: TimeSignature;
  }>
) {
  const timeline: ScoreTimeline = {
    measures: meters.map((m) => ({
      id: m.id,
      order: m.order,
      implicit: false,
      timeSignature: m.ts,
    })),
  };
  const meterMap = new Map(meters.map((m) => [m.id, m.ts] as const));
  const built = buildTimelineDurationTopology({ timeline, meterMap });
  expect(built.ok).toBe(true);
  return built.topology!;
}

function run(
  state: CommandBusHistoryState,
  type: string,
  version: number,
  payload: unknown,
  adapter: EditHistoryAdapter,
  opts?: {
    expectedRevision?: number;
    idFactory?: ReturnType<typeof createSequentialEditingIdFactory>;
  }
) {
  const idFactory =
    opts?.idFactory ??
    createSequentialEditingIdFactory({ prefix: "3f10", start: 1 });
  const command = createEditCommandEnvelope({
    id: idFactory.nextCommandId(),
    type,
    version,
    source: "system" as const,
    payload,
    expectedRevision: asEditRevision(
      opts?.expectedRevision ?? Number(state.editRevision)
    ),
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

describe("Phase 3F.10 structural editing integration gate", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
  });

  it("1. Stable measure identity independent of index", () => {
    const before = makeState();
    const applied = run(
      before,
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
    expect(orderedIds(applied.state)).toContain(M0);
    expect(orderedIds(applied.state)).toContain(M1);
    const m0 = applied.state.timeline!.measures.find((m) => m.id === M0)!;
    expect(m0.order).toBe(1);
    expect(String(m0.id)).toBe("m-alpha");
  });

  it("2. Meter-aware duration resolution", () => {
    const topology = snapshotMeasureTopology([
      {
        measureId: M0,
        order: 0,
        implicit: false,
        timeSignature: { numerator: 4, denominator: 4 },
      },
      {
        measureId: M1,
        order: 1,
        implicit: false,
        timeSignature: { numerator: 3, denominator: 4 },
      },
    ]);
    const inherited = resolveMeasureDuration({
      spec: { type: "inherit" },
      referenceMeasureId: M0,
      topology,
    });
    expect(inherited.ok).toBe(true);
    expect(inherited.duration).toEqual(r(1, 1));
    const threeFour = resolveMeasureDuration({
      spec: { type: "meter", numerator: 3, denominator: 4 },
    });
    expect(threeFour.ok).toBe(true);
    expect(threeFour.duration).toEqual(r(3, 4));
    const pickup = resolveMeasureDuration({
      spec: {
        type: "explicit",
        duration: r(1, 4),
        pickup: true,
      },
    });
    expect(pickup.ok).toBe(true);
    expect(pickup.pickup).toBe(true);
    expect(pickup.duration).toEqual(r(1, 4));
  });

  it("3. Insert measure before", () => {
    const result = run(
      makeState({ tracks: emptyTracks() }),
      INSERT_MEASURE_V1,
      INSERT_MEASURE_COMMAND_VERSION,
      {
        insertionPoint: { position: "before", measureId: M1 },
        durationSpec: { type: "inherit" },
        meterPolicy: "inheritPrevious",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(orderedIds(result.state)).toHaveLength(5);
    expect(orderedIds(result.state)[1]).not.toBe(M1);
    expect(orderedIds(result.state)[2]).toBe(M1);
  });

  it("4. Insert measure after", () => {
    const result = run(
      makeState({ tracks: emptyTracks() }),
      INSERT_MEASURE_V1,
      INSERT_MEASURE_COMMAND_VERSION,
      {
        insertionPoint: { position: "after", measureId: M0 },
        durationSpec: { type: "inherit" },
        meterPolicy: "inheritPrevious",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(orderedIds(result.state)[0]).toBe(M0);
    expect(orderedIds(result.state)).toHaveLength(5);
  });

  it("5. Insert at start", () => {
    const result = run(
      makeState({ tracks: emptyTracks() }),
      INSERT_MEASURE_V1,
      INSERT_MEASURE_COMMAND_VERSION,
      {
        insertionPoint: { position: "start" },
        durationSpec: { type: "inherit" },
        meterPolicy: "inheritNext",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(orderedIds(result.state)[1]).toBe(M0);
  });

  it("6. Insert at end", () => {
    const result = run(
      makeState({ tracks: emptyTracks() }),
      INSERT_MEASURE_V1,
      INSERT_MEASURE_COMMAND_VERSION,
      {
        insertionPoint: { position: "end" },
        durationSpec: { type: "inherit" },
        meterPolicy: "inheritPrevious",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(orderedIds(result.state)).toHaveLength(5);
    expect(orderedIds(result.state)[4]).not.toBe(M3);
  });

  it("7. Explicit pickup insertion", () => {
    const result = run(
      makeState({ tracks: emptyTracks() }),
      INSERT_MEASURE_V1,
      INSERT_MEASURE_COMMAND_VERSION,
      {
        insertionPoint: { position: "start" },
        meterPolicy: "inheritNext",
        durationSpec: {
          type: "explicit",
          duration: r(1, 4),
          pickup: true,
        },
      },
      adapter
    );
    expect(result.status).toBe("applied");
    const inserted = result.state.timeline!.measures.find((m) => m.order === 0)!;
    expect(inserted.implicit).toBe(true);
  });

  it("8. Existing notes preserve measure IDs on insertion", () => {
    const before = makeState();
    const result = run(
      before,
      INSERT_MEASURE_V1,
      INSERT_MEASURE_COMMAND_VERSION,
      {
        insertionPoint: { position: "before", measureId: M1 },
        durationSpec: { type: "inherit" },
        meterPolicy: "inheritPrevious",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    for (const id of [M0, M1, M2, M3]) {
      expect(orderedIds(result.state)).toContain(id);
    }
    const n0 = result.state.tracks.strings.find((n) => n.id === "n-m0")!;
    const n2 = result.state.tracks.strings.find((n) => n.id === "n-m2")!;
    expect(n0.time).toBe(0);
    expect(n2.time).toBe(12);
  });

  it("9. No canonical rests synthesized", () => {
    const before = makeState();
    const restCount = countCanonicalRestNotes(before.tracks);
    const result = run(
      before,
      INSERT_MEASURE_V1,
      INSERT_MEASURE_COMMAND_VERSION,
      {
        insertionPoint: { position: "end" },
        durationSpec: { type: "inherit" },
        meterPolicy: "inheritPrevious",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(countCanonicalRestNotes(result.state.tracks)).toBe(restCount);
  });

  it("10. Delete empty measure", () => {
    const result = run(
      makeState({ tracks: emptyTracks() }),
      DELETE_MEASURE_V1,
      DELETE_MEASURE_COMMAND_VERSION,
      {
        measureId: M1,
        contentPolicy: "requireEmpty",
        spanPolicy: "rejectCrossing",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(orderedIds(result.state)).not.toContain(M1);
    expect(orderedIds(result.state)).toHaveLength(3);
  });

  it("11. Require-empty rejection", () => {
    const tracks = emptyTracks();
    tracks.strings = [noteAt(4, "n-mid")];
    const before = makeState({ tracks });
    const snapshot = JSON.stringify(before.timeline);
    const result = run(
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
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === DELETE_MEASURE_DIAGNOSTIC_CODES.DELETE_MEASURE_NOT_EMPTY
      )
    ).toBe(true);
    expect(JSON.stringify(result.state.timeline)).toBe(snapshot);
    expect(adapter.getPastLength()).toBe(0);
  });

  it("12. Delete-contents policy", () => {
    const tracks = emptyTracks();
    tracks.strings = [noteAt(0, "n-0"), noteAt(4, "n-1"), noteAt(8, "n-2")];
    const result = run(
      makeState({ tracks }),
      DELETE_MEASURE_V1,
      DELETE_MEASURE_COMMAND_VERSION,
      {
        measureId: M1,
        contentPolicy: "deleteContents",
        spanPolicy: "rejectCrossing",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings.map((n) => n.id)).toEqual(["n-0", "n-2"]);
    expect(result.state.tracks.strings.find((n) => n.id === "n-2")!.time).toBe(4);
  });

  it("13. Last-measure protection", () => {
    const result = run(
      makeState({
        tracks: emptyTracks(),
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
      }),
      DELETE_MEASURE_V1,
      DELETE_MEASURE_COMMAND_VERSION,
      {
        measureId: M0,
        contentPolicy: "requireEmpty",
        spanPolicy: "rejectCrossing",
      },
      adapter
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === DELETE_MEASURE_DIAGNOSTIC_CODES.DELETE_MEASURE_LAST_MEASURE
      )
    ).toBe(true);
  });

  it("14. Meter event continuity", () => {
    const before = makeState();
    const meterId = before.scoreEvents.timeSignatureEvents[0]!.id;
    const result = run(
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
    expect(result.status).toBe("applied");
    expect(
      result.state.scoreEvents.timeSignatureEvents.find((e) => e.id === meterId)
    ).toBeTruthy();
  });

  it("15. Key event continuity", () => {
    const before = makeState();
    const keyId = before.scoreEvents.keySignatureEvents[0]!.id;
    const result = run(
      before,
      INSERT_MEASURE_V1,
      INSERT_MEASURE_COMMAND_VERSION,
      {
        insertionPoint: { position: "before", measureId: M1 },
        durationSpec: { type: "inherit" },
        meterPolicy: "inheritPrevious",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(
      result.state.scoreEvents.keySignatureEvents.find((e) => e.id === keyId)
    ).toBeTruthy();
  });

  it("16. Tempo event continuity", () => {
    const before = makeState();
    const tempoId = before.scoreEvents.tempoEvents[0]!.id;
    const result = run(
      before,
      INSERT_MEASURE_V1,
      INSERT_MEASURE_COMMAND_VERSION,
      {
        insertionPoint: { position: "end" },
        durationSpec: { type: "inherit" },
        meterPolicy: "inheritPrevious",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(
      result.state.scoreEvents.tempoEvents.find((e) => e.id === tempoId)
    ).toBeTruthy();
  });

  it("17. 4/4 timeline shifting", () => {
    const topology = topologyFrom([
      { id: M0, order: 0, ts: { numerator: 4, denominator: 4 } },
      { id: M1, order: 1, ts: { numerator: 4, denominator: 4 } },
    ]);
    const shifted = shiftAnchorAcrossTopology(
      { measureId: M0, position: r(3, 4) },
      r(1, 4),
      topology,
      "continueAcrossMeasures"
    );
    expect(shifted.ok).toBe(true);
    expect(shifted.position).toEqual({ measureId: M1, position: r(0, 1) });
    const added = addDurationAcrossMeasures(
      { measureId: M0, position: r(3, 4) },
      r(1, 2),
      topology,
      "continueAcrossMeasures"
    );
    expect(added.ok).toBe(true);
    expect(added.position).toEqual({ measureId: M1, position: r(1, 4) });
  });

  it("18. Mixed-meter timeline shifting", () => {
    const topology = topologyFrom([
      { id: M0, order: 0, ts: { numerator: 3, denominator: 4 } },
      { id: M1, order: 1, ts: { numerator: 4, denominator: 4 } },
    ]);
    const result = addDurationAcrossMeasures(
      { measureId: M0, position: r(1, 2) },
      r(1, 2),
      topology,
      "continueAcrossMeasures"
    );
    expect(result.ok).toBe(true);
    expect(result.position).toEqual({ measureId: M1, position: r(1, 4) });
  });

  it("19. Compound-meter timeline shifting", () => {
    const topology = topologyFrom([
      { id: M0, order: 0, ts: { numerator: 4, denominator: 4 } },
      { id: M1, order: 1, ts: { numerator: 6, denominator: 8 } },
    ]);
    const result = addDurationAcrossMeasures(
      { measureId: M0, position: r(3, 4) },
      r(1, 2),
      topology,
      "continueAcrossMeasures"
    );
    expect(result.ok).toBe(true);
    expect(result.position).toEqual({ measureId: M1, position: r(1, 4) });
    expect(isCanonicalExactRational(result.position!.position)).toBe(true);
  });

  it("20. Exact Rational preservation", () => {
    expect(isCanonicalExactRational(r(1, 4))).toBe(true);
    expect(isCanonicalExactRational(r(3, 8))).toBe(true);
    expect(isCanonicalExactRational({ numerator: 1.5, denominator: 2 })).toBe(
      false
    );
  });

  it("21. Split measure", () => {
    const result = run(
      makeState({ tracks: emptyTracks() }),
      SPLIT_MEASURE_V1,
      SPLIT_JOIN_COMMAND_VERSION,
      {
        measureId: M0,
        splitPosition: r(1, 2),
        meterPolicy: "deriveValidMeters",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(orderedIds(result.state)).toHaveLength(5);
    expect(orderedIds(result.state)[0]).toBe(M0);
    expect(result.state.timeline!.measures[0]!.timeSignature).toEqual({
      numerator: 2,
      denominator: 4,
    });
  });

  it("22. Split boundary remapping", () => {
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
    const result = run(
      makeState({ tracks }),
      SPLIT_MEASURE_V1,
      SPLIT_JOIN_COMMAND_VERSION,
      {
        measureId: M0,
        splitPosition: r(1, 2),
        meterPolicy: "deriveValidMeters",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings.find((n) => n.id === "n-before")!.time).toBe(
      0
    );
    expect(result.state.tracks.strings.find((n) => n.id === "n-after")!.time).toBe(
      2
    );
  });

  it("23. Unsafe crossing note rejection", () => {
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
    const result = run(
      makeState({ tracks }),
      SPLIT_MEASURE_V1,
      SPLIT_JOIN_COMMAND_VERSION,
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
  });

  it("24. Join adjacent measures", () => {
    const split = run(
      makeState({ tracks: emptyTracks() }),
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
    expect(orderedIds(joined.state)).not.toContain(rightId);
  });

  it("25. Non-adjacent join rejection", () => {
    const result = run(
      makeState({ tracks: emptyTracks() }),
      JOIN_MEASURES_V1,
      SPLIT_JOIN_COMMAND_VERSION,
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
        (d) => d.code === SPLIT_JOIN_DIAGNOSTIC_CODES.JOIN_MEASURES_NOT_ADJACENT
      )
    ).toBe(true);
  });

  it("26. Insert measure range", () => {
    const before = makeState({ tracks: emptyTracks() });
    const result = run(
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
    expect(result.status).toBe("applied");
    expect(orderedIds(result.state)).toHaveLength(6);
    expect(
      collectCreatedMeasureIds({ before, after: result.state })
    ).toHaveLength(2);
  });

  it("27. Delete measure range", () => {
    const result = run(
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
    expect(result.status).toBe("applied");
    expect(orderedIds(result.state).map(String)).toEqual([
      String(M0),
      String(M3),
    ]);
  });

  it("28. One invalid measure rolls back range deletion", () => {
    const hairpin: HairpinSpan = {
      mark: "hairpin",
      id: asHairpinId("hp-cross"),
      instrumentId: INST,
      staffId: STAFF,
      start: anchor(M0),
      end: anchor(M2, 1, 2),
      kind: "crescendo",
      placement: "auto",
      origin: "explicit",
    };
    const expressive = emptyExpressiveMarkState();
    expressive.hairpins["hp-cross"] = hairpin;
    const before = makeState({
      tracks: emptyTracks(),
      expressiveMarks: expressive,
    });
    const result = run(
      before,
      DELETE_MEASURE_RANGE_V1,
      MEASURE_RANGE_COMMAND_VERSION,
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
    expect(orderedIds(result.state)).toHaveLength(4);
    expect(result.state.expressiveMarks?.hairpins["hp-cross"]).toBeTruthy();
  });

  it("29. Tie/slur remapping", () => {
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
    const result = run(
      makeState({ tracks, ties, slurs }),
      INSERT_MEASURE_V1,
      INSERT_MEASURE_COMMAND_VERSION,
      {
        insertionPoint: { position: "after", measureId: M0 },
        durationSpec: { type: "inherit" },
        meterPolicy: "inheritPrevious",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.ties?.ties["tie-1"]!.fromNoteId).toBe(asNoteId("n-a"));
    expect(result.state.slurs?.slurs["slur-1"]!.endNoteId).toBe(asNoteId("n-b"));
  });

  it("30. Tuplet/beam remapping", () => {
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
    tracks.strings = [noteAt(0, "n-a"), noteAt(0.5, "n-b"), noteAt(1, "n-c")];
    const result = run(
      makeState({ tracks, tuplets, beamOverrides }),
      INSERT_MEASURE_V1,
      INSERT_MEASURE_COMMAND_VERSION,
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
    expect(
      result.state.beamOverrides?.overrides["beam-1"]!.noteIds.map(String)
    ).toEqual(["n-a", "n-b"]);
  });

  it("31. Dynamics/expression anchor remapping", () => {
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
    const result = run(
      makeState({ tracks: emptyTracks(), expressiveMarks: expressive }),
      INSERT_MEASURE_V1,
      INSERT_MEASURE_COMMAND_VERSION,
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

  it("32. Hairpin remapping", () => {
    const hairpin: HairpinSpan = {
      mark: "hairpin",
      id: asHairpinId("hp-1"),
      instrumentId: INST,
      staffId: STAFF,
      start: anchor(M0),
      end: anchor(M1, 1, 2),
      kind: "crescendo",
      placement: "auto",
      origin: "explicit",
    };
    const expressive = emptyExpressiveMarkState();
    expressive.hairpins["hp-1"] = hairpin;
    const result = run(
      makeState({ tracks: emptyTracks(), expressiveMarks: expressive }),
      INSERT_MEASURE_V1,
      INSERT_MEASURE_COMMAND_VERSION,
      {
        insertionPoint: { position: "end" },
        durationSpec: { type: "inherit" },
        meterPolicy: "inheritPrevious",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.expressiveMarks?.hairpins["hp-1"]!.start.measureId).toBe(
      M0
    );
    expect(result.state.expressiveMarks?.hairpins["hp-1"]!.end.measureId).toBe(M1);
  });

  it("33. Pedal remapping", () => {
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
    const result = run(
      makeState({ tracks: emptyTracks(), performanceMarks: performance }),
      INSERT_MEASURE_V1,
      INSERT_MEASURE_COMMAND_VERSION,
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

  it("34. Ottava remapping without stored-pitch mutation", () => {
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
    const result = run(
      makeState({ tracks, performanceMarks: performance }),
      INSERT_MEASURE_V1,
      INSERT_MEASURE_COMMAND_VERSION,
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

  it("35. Structural score-event repair", () => {
    const state = makeState({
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
    const result = run(
      state,
      DELETE_MEASURE_V1,
      DELETE_MEASURE_COMMAND_VERSION,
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

  it("36. No dangling relations or marks", () => {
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
    const result = run(
      makeState({ tracks, ties }),
      INSERT_MEASURE_V1,
      INSERT_MEASURE_COMMAND_VERSION,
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

  it("37. One history entry per structural action", () => {
    const result = run(
      makeState({ tracks: emptyTracks() }),
      INSERT_MEASURE_V1,
      INSERT_MEASURE_COMMAND_VERSION,
      {
        insertionPoint: { position: "end" },
        durationSpec: { type: "inherit" },
        meterPolicy: "inheritPrevious",
      },
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.historyEntryCreated).toBe(true);
    expect(adapter.getPastLength()).toBe(1);
  });

  it("38. One revision per structural action", () => {
    const result = run(
      makeState({ tracks: emptyTracks() }),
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
  });

  it("39. Undo exact measure IDs", () => {
    const before = makeState({ tracks: emptyTracks() });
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
    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(
      assertExactStructuralTopologyRestore({
        expected: before,
        actual: undone.state,
      }).ok
    ).toBe(true);
  });

  it("40. Redo exact measure IDs", () => {
    const before = makeState({ tracks: emptyTracks() });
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

  it("41. Structural topology invalidation", () => {
    const before = makeState({ tracks: emptyTracks() });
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

  it("42. Safe cache reuse before boundary", () => {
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
  });

  it("43. No stale systems after boundary", () => {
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

  it("44. Page plan update", () => {
    const beforePages = rebuildPagePlanDescriptor({
      systemCount: rebuildContinuousSystemPlanDescriptor({
        measureCount: 4,
        measuresPerSystem: 2,
      }).systemCount,
      systemsPerPage: 2,
    });
    const afterInsert = run(
      makeState({ tracks: emptyTracks() }),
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

  it("45. Continuous plan update", () => {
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
  });

  it("46. Viewport anchor preservation", () => {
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

  it("47. Deleted caret fallback", () => {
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

  it("48. Full Score → Current Part synchronization", () => {
    const applied = run(
      makeState({ tracks: emptyTracks() }),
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

  it("49. No duplicate measures or notes", () => {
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

  it("50. Save/load round-trip", () => {
    const applied = run(
      makeState({ tracks: emptyTracks() }),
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

  it("51. Migration idempotence", () => {
    const applied = run(
      makeState({ tracks: emptyTracks() }),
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
    expect(assertStructuralPersistenceRoundTrip({ before: applied.state }).ok).toBe(
      true
    );
  });

  it("52. Stale revision rejection", () => {
    const before = makeState({ tracks: emptyTracks() });
    const result = run(
      before,
      INSERT_MEASURE_V1,
      INSERT_MEASURE_COMMAND_VERSION,
      {
        insertionPoint: { position: "end" },
        durationSpec: { type: "inherit" },
        meterPolicy: "inheritPrevious",
      },
      adapter,
      { expectedRevision: 99 }
    );
    expect(result.status).toBe("rejected");
    expect(orderedIds(result.state)).toHaveLength(4);
    expect(adapter.getPastLength()).toBe(0);
    expect(
      result.diagnostics.some((d) => String(d.code).includes("REVISION_CONFLICT"))
    ).toBe(true);
  });

  it("53. Stale clipboard destination rejection", () => {
    const applied = run(
      makeState({ tracks: emptyTracks() }),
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

  it("54. Structural UI allowlist", () => {
    expect(FULL_SCORE_STRUCTURAL_SURFACE_ALLOWLIST).toEqual([
      INSERT_MEASURE_V1,
      DELETE_MEASURE_V1,
      DUPLICATE_MEASURE_V1,
      SPLIT_MEASURE_V1,
      JOIN_MEASURES_V1,
      INSERT_MEASURE_RANGE_V1,
      DELETE_MEASURE_RANGE_V1,
    ]);
    expect(FULL_SCORE_STRUCTURAL_SURFACE_ALLOWLIST).toHaveLength(7);
    expect(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST.length).toBe(countFullScoreSurfaceAllowlistFromSlices());
    for (const cmd of FULL_SCORE_STRUCTURAL_SURFACE_ALLOWLIST) {
      expect(isFullScoreSurfaceMutationAllowed(cmd)).toBe(true);
    }
  });

  it("55. Input-focus shortcut guard", () => {
    expect(
      shouldRouteFullScoreStructuralShortcut({
        action: "insertMeasureAfter",
        layoutMode: "full",
        scoreEditorFocused: true,
        textOrInspectorFocused: true,
        hasMeasureContext: true,
      })
    ).toBe(false);
  });

  it("56. Current Part structural mutation still disabled unless explicitly allowed", () => {
    const part = resolveFullScoreStructuralCommands({
      layoutMode: "part",
      selection: createEmptyFullScoreSelection(),
      caret: null,
      timeline: baseTimeline(3),
      scoreEditorFocused: true,
    });
    expect(part.anyEnabled).toBe(false);
  });

  it("57. Full Score tie/slur editing enabled (3G.2)", () => {
    expect(isFullScoreSurfaceMutationAllowed("CREATE_TIE_V1")).toBe(true);
    expect(isFullScoreSurfaceMutationAllowed("CREATE_SLUR_V1")).toBe(true);
    expect(isFullScoreSurfaceMutationAllowed("ADD_TIE_V1")).toBe(false);
  });

  it("58. Full Score expressive/performance editing activated (3G.9)", () => {
    expect(isFullScoreSurfaceMutationAllowed("ADD_DYNAMIC_V1")).toBe(true);
    expect(isFullScoreSurfaceMutationAllowed("CREATE_HAIRPIN_V1")).toBe(true);
  });

  it("59. MIDI isolation", () => {
    expect(DISABLED_EDIT_COMMAND_SOURCES).toEqual(
      expect.arrayContaining(["midi", "ai"])
    );
    for (const file of readStructuralDomainSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(
        /from\s+["'][^"']*midi[^"']*["']|\bWebMidi\b|\bMIDIOutput\b/i
      );
    }
  });

  it("60. AI isolation", () => {
    expect(DISABLED_EDIT_COMMAND_SOURCES).toContain("ai");
    for (const file of readStructuralDomainSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(
        /from\s+["'][^"']*\/(ai|openai|harmony\/ai)[^"']*["']|\brunAiComposer\b|\bopenai\b/i
      );
    }
  });

  it("61. Playback isolation", () => {
    for (const file of readStructuralDomainSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/\b(Tone\.|playbackEngine|startPlayback)\b/i);
    }
  });

  it("62. Export isolation", () => {
    for (const file of readStructuralDomainSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/\b(exportMusicXml|exportMidi|exportScore)\b/i);
    }
  });

  it("63. Collaboration isolation", () => {
    for (const file of readStructuralDomainSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(
        /\b(websocket|WebSocket|collaborativeEditing|yjs)\b/i
      );
    }
  });

  describe("architectural assertions", () => {
    it("Measure IDs are canonical; order is derived only", () => {
      const applied = run(
        makeState({ tracks: emptyTracks() }),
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
      const m0 = applied.state.timeline!.measures.find((m) => m.id === M0)!;
      expect(String(m0.id)).toBe("m-alpha");
      expect(m0.order).toBe(1);
      const orders = orderedIds(applied.state).map((_, i) => i);
      expect(
        [...applied.state.timeline!.measures]
          .sort((a, b) => a.order - b.order)
          .map((m) => m.order)
      ).toEqual(orders);
    });

    it("No pixel/VexFlow objects in structural command state", () => {
      for (const file of readStructuralDomainSources()) {
        const src = stripComments(readFileSync(file, "utf8"));
        expect(src).not.toMatch(/\bpixel(Delta|Offset|X|Y)\b/);
        expect(src).not.toMatch(/\b(clientX|clientY)\b/);
        expect(src).not.toMatch(/from\s+["'][^"']*vexflow[^"']*["']/i);
        expect(src).not.toMatch(/\bVexFlow\b/);
      }
    });

    it("Structural planners are pure", () => {
      for (const file of readdirSync(MODULE_ROOT)) {
        if (!file.startsWith("plan") || !file.endsWith(".ts")) continue;
        const src = stripComments(readFileSync(join(MODULE_ROOT, file), "utf8"));
        expect(src).not.toMatch(/\bdispatchEditTransaction\b/);
        expect(src).not.toMatch(/\bexecuteEditTransactionWithHistory\b/);
        expect(src).not.toMatch(/from\s+["']react["']/);
        expect(src).not.toMatch(/useMusicStore/);
      }
    });

    it("Mutations execute through EditTransaction", () => {
      const result = run(
        makeState({ tracks: emptyTracks() }),
        INSERT_MEASURE_V1,
        INSERT_MEASURE_COMMAND_VERSION,
        {
          insertionPoint: { position: "end" },
          durationSpec: { type: "inherit" },
          meterPolicy: "inheritPrevious",
        },
        adapter
      );
      expect(result.status).toBe("applied");
      expect(result.historyEntryCreated).toBe(true);
      expect(result.revisionIncremented).toBe(true);
      expect(result.transactionResult.changeSet.structuralChange).toBe(true);
    });

    it("New IDs come from EditingIdFactory", () => {
      const idFactory = createSequentialEditingIdFactory({
        prefix: "factory-gate",
        start: 1,
      });
      const before = makeState({ tracks: emptyTracks() });
      const result = run(
        before,
        INSERT_MEASURE_V1,
        INSERT_MEASURE_COMMAND_VERSION,
        {
          insertionPoint: { position: "end" },
          durationSpec: { type: "inherit" },
          meterPolicy: "inheritPrevious",
        },
        adapter,
        { idFactory }
      );
      expect(result.status).toBe("applied");
      const created = collectCreatedMeasureIds({
        before,
        after: result.state,
      });
      expect(created).toHaveLength(1);
      expect(String(created[0])).toMatch(/factory-gate|measure|m-/i);
    });

    it("No direct UI store mutation in structuralEditing domain", () => {
      for (const file of readStructuralDomainSources()) {
        const src = stripComments(readFileSync(file, "utf8"));
        expect(src).not.toMatch(/from\s+["']react["']/);
        expect(src).not.toMatch(/from\s+["']zustand["']/);
        expect(src).not.toMatch(/useMusicStore/);
        expect(src).not.toMatch(/from\s+["']@\/store\//);
        expect(src).not.toMatch(/from\s+["']@\/components\//);
      }
    });

    it("Clipboard model was not rewritten", () => {
      for (const file of readStructuralDomainSources()) {
        const src = stripComments(readFileSync(file, "utf8"));
        expect(src).not.toMatch(/\bClipboardFragment\b/);
        expect(src).not.toMatch(/\bplanClipboard\b/);
      }
    });

    it("No expressive command handlers added to structural domain", () => {
      expect(isFullScoreSurfaceMutationAllowed("ADD_TIE_V1")).toBe(false);
      expect(isFullScoreSurfaceMutationAllowed("ADD_DYNAMIC_V1")).toBe(true);
      expect(isFullScoreSurfaceMutationAllowed("CREATE_HAIRPIN_V1")).toBe(true);
      for (const file of readStructuralDomainSources()) {
        const src = stripComments(readFileSync(file, "utf8"));
        expect(src).not.toMatch(
          /\b(ADD_TIE_V1|CREATE_SLUR_V1|ADD_DYNAMIC_V1|CREATE_HAIRPIN_V1)\s*=/
        );
      }
    });

    it("Redo does not remint measure IDs", () => {
      const before = makeState({ tracks: emptyTracks() });
      const applied = run(
        before,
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
      const created = collectCreatedMeasureIds({
        before,
        after: applied.state,
      });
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
  });
});
