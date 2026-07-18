/**
 * Phase 3I.2 — Canonical time-signature editing.
 * No key/tempo editing. No Phase 3I.3.
 */
import { describe, expect, it, beforeEach, afterEach } from "vitest";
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
  isFullScoreSurfaceMutationAllowed,
  type CommandBusHistoryState,
  type EditHistoryAdapter,
} from "@/lib/editing/commandBus";
import { createNote, emptyTracks, type Note } from "@/types/music";
import {
  asInstrumentId,
  asMeasureId,
  asScoreEventId,
  asStaffId,
} from "@/types/orchestralScore";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import {
  asDynamicMarkId,
  emptyExpressiveMarkState,
} from "@/types/expressiveMarks";
import { emptyTupletGroupState } from "@/types/notationTuplet";
import { emptyBeamOverrideState } from "@/types/beamOverride";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import {
  REMOVE_TIME_SIGNATURE_V1,
  SCORE_EVENT_COMMAND_VERSION,
  SCORE_EVENT_DIAGNOSTIC_CODES,
  SET_TIME_SIGNATURE_V1,
  createTimeSignatureRegistry,
  planTimeSignatureChange,
  scoreEventChangeSetToEditChangeSet,
  setTimeSignaturePickupOverridesForTests,
  validateCanonicalMeter,
  type SetTimeSignaturePayloadV1,
} from "@/lib/scoreEventEditing";

const MODULE_ROOT = join(process.cwd(), "src/lib/scoreEventEditing");

const M0 = asMeasureId("m-alpha");
const M1 = asMeasureId("m-beta");
const M2 = asMeasureId("m-gamma");

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function readModuleSources(): string[] {
  return readdirSync(MODULE_ROOT)
    .filter((f) => f.endsWith(".ts") && !f.startsWith("__"))
    .map((f) => join(MODULE_ROOT, f));
}

function baseTimeline(opts?: { pickupOnM0?: boolean }) {
  return {
    measures: [
      {
        id: M0,
        order: 0,
        implicit: opts?.pickupOnM0 === true,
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

function noteAt(time: number, id: string, duration = 1): Note {
  return createNote({
    id,
    pitch: "C4",
    duration,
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
    tuplets: emptyTupletGroupState(),
    beamOverrides: emptyBeamOverrideState(),
    ...overrides,
  };
}

function setPayload(
  partial: Partial<SetTimeSignaturePayloadV1> &
    Pick<SetTimeSignaturePayloadV1, "measureId" | "meter">
): SetTimeSignaturePayloadV1 {
  return {
    position: { numerator: 0, denominator: 1 },
    contentPolicy: "requireFit",
    followingContextPolicy: "untilNextEvent",
    scope: { type: "global" },
    ...partial,
  };
}

function runSet(
  state: CommandBusHistoryState,
  payload: SetTimeSignaturePayloadV1,
  adapter: EditHistoryAdapter,
  opts?: { expectedRevision?: number; revision?: number }
) {
  const revision = opts?.revision ?? Number(state.editRevision);
  const idFactory = createSequentialEditingIdFactory({
    prefix: "3i2",
    start: revision * 100 + 1,
  });
  const command = createEditCommandEnvelope({
    id: idFactory.nextCommandId(),
    type: SET_TIME_SIGNATURE_V1,
    version: SCORE_EVENT_COMMAND_VERSION,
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
  });
  return executeEditTransactionWithHistory({
    currentState: state,
    transaction: tx,
    context,
    registry: createTimeSignatureRegistry(),
    historyAdapter: adapter,
  });
}

function runRemove(
  state: CommandBusHistoryState,
  eventId: string,
  adapter: EditHistoryAdapter
) {
  const revision = Number(state.editRevision);
  const idFactory = createSequentialEditingIdFactory({
    prefix: "3i2r",
    start: revision * 100 + 1,
  });
  const command = createEditCommandEnvelope({
    id: idFactory.nextCommandId(),
    type: REMOVE_TIME_SIGNATURE_V1,
    version: SCORE_EVENT_COMMAND_VERSION,
    source: "system" as const,
    payload: { eventId: asScoreEventId(eventId) },
    expectedRevision: asEditRevision(revision),
  });
  const tx = createEditTransaction({
    id: asEditTransactionId(`tx-rm-${revision}`),
    commands: [command],
  });
  const context = createEditCommandContext({
    surface: "headless",
    currentRevision: asEditRevision(revision),
    readOnly: false,
    idFactory,
  });
  return executeEditTransactionWithHistory({
    currentState: state,
    transaction: tx,
    context,
    registry: createTimeSignatureRegistry(),
    historyAdapter: adapter,
  });
}

describe("Phase 3I.2 canonical time-signature editing", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
    setTimeSignaturePickupOverridesForTests(undefined);
  });

  afterEach(() => {
    setTimeSignaturePickupOverridesForTests(undefined);
  });

  it("1. Set 4/4", () => {
    const state = makeState({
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
    const result = runSet(
      state,
      setPayload({
        measureId: M0,
        meter: { numerator: 4, denominator: 4 },
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.timeSignatureEvents[0]?.numerator).toBe(4);
    expect(result.state.scoreEvents.timeSignatureEvents[0]?.denominator).toBe(4);
  });

  it("2. Change to 3/4", () => {
    const state = makeState();
    const result = runSet(
      state,
      setPayload({
        measureId: M0,
        meter: { numerator: 3, denominator: 4 },
        contentPolicy: "reflowWithinExistingMeasures",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.timeSignatureEvents[0]?.numerator).toBe(3);
  });

  it("3. Set 6/8", () => {
    const state = makeState();
    const result = runSet(
      state,
      setPayload({
        measureId: M0,
        meter: { numerator: 6, denominator: 8 },
        contentPolicy: "reflowWithinExistingMeasures",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.timeSignatureEvents[0]?.denominator).toBe(8);
    expect(result.state.scoreEvents.timeSignatureEvents[0]?.numerator).toBe(6);
  });

  it("4. Set 7/8", () => {
    const state = makeState();
    const result = runSet(
      state,
      setPayload({
        measureId: M1,
        meter: { numerator: 7, denominator: 8 },
        followingContextPolicy: "singleMeasureOverride",
        contentPolicy: "reflowWithinExistingMeasures",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    const meters = result.state.scoreEvents.timeSignatureEvents;
    expect(meters.some((e) => e.numerator === 7 && e.denominator === 8)).toBe(
      true
    );
  });

  it("5. Additive 3+2/8", () => {
    const state = makeState();
    const tracks = emptyTracks();
    tracks.strings = [noteAt(0, "n0", 1)];
    const result = runSet(
      { ...state, tracks },
      setPayload({
        measureId: M0,
        meter: {
          numerator: 5,
          denominator: 8,
          additiveGrouping: [3, 2],
        },
        contentPolicy: "reflowWithinExistingMeasures",
        followingContextPolicy: "singleMeasureOverride",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    const event = result.state.scoreEvents.timeSignatureEvents.find(
      (e) => e.numerator === 5
    )!;
    expect(event.denominator).toBe(8);
    expect(event.additiveGrouping).toEqual([3, 2]);
  });

  it("6. Additive grouping validation", () => {
    const bad = validateCanonicalMeter({
      numerator: 5,
      denominator: 8,
      additiveGrouping: [3, 3],
    });
    expect(bad.ok).toBe(false);
    expect(
      bad.diagnostics.some(
        (d) => d.code === SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_METER_INVALID
      )
    ).toBe(true);

    const good = validateCanonicalMeter({
      numerator: 7,
      denominator: 8,
      additiveGrouping: [2, 2, 3],
    });
    expect(good.ok).toBe(true);
  });

  it("7. 2/2", () => {
    const state = makeState();
    const result = runSet(
      state,
      setPayload({
        measureId: M0,
        meter: { numerator: 2, denominator: 2 },
        contentPolicy: "reflowWithinExistingMeasures",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.timeSignatureEvents[0]?.denominator).toBe(2);
  });

  it("8. Invalid denominator rejection", () => {
    const state = makeState();
    const result = runSet(
      state,
      setPayload({
        measureId: M0,
        meter: { numerator: 4, denominator: 5 },
      }),
      adapter
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_METER_INVALID
      )
    ).toBe(true);
  });

  it("9. Invalid numerator rejection", () => {
    const state = makeState();
    const result = runSet(
      state,
      setPayload({
        measureId: M0,
        meter: { numerator: 0, denominator: 4 },
      }),
      adapter
    );
    expect(result.status).toBe("rejected");
  });

  it("10. Mid-measure event rejection under default policy", () => {
    const state = makeState();
    const result = runSet(
      state,
      setPayload({
        measureId: M0,
        position: { numerator: 1, denominator: 4 },
        meter: { numerator: 3, denominator: 4 },
      }),
      adapter
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code ===
          SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_MID_MEASURE_UNSUPPORTED
      )
    ).toBe(true);
  });

  it("11. requireFit success", () => {
    const state = makeState();
    // Shorten only m0 via singleMeasureOverride; notes at beat 0 fit in 3/4.
    const tracks = emptyTracks();
    tracks.strings = [noteAt(0, "n0", 1), noteAt(4, "n1", 1)];
    const result = runSet(
      {
        ...state,
        tracks,
      },
      setPayload({
        measureId: M0,
        meter: { numerator: 3, denominator: 4 },
        contentPolicy: "requireFit",
        followingContextPolicy: "singleMeasureOverride",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
  });

  it("12. requireFit rejects overflowing note", () => {
    const state = makeState();
    const tracks = emptyTracks();
    tracks.strings = [noteAt(3, "late", 1)]; // beat 3 in 4/4 — overflows 3/4
    const result = runSet(
      { ...state, tracks },
      setPayload({
        measureId: M0,
        meter: { numerator: 3, denominator: 4 },
        contentPolicy: "requireFit",
        followingContextPolicy: "singleMeasureOverride",
      }),
      adapter
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_CONTENT_OVERFLOW
      )
    ).toBe(true);
  });

  it("13. requireFit rejects overflowing staff mark", () => {
    const state = makeState();
    const expressive = emptyExpressiveMarkState();
    expressive.dynamics["dyn-1"] = {
      mark: "dynamic",
      id: asDynamicMarkId("dyn-1"),
      kind: "f",
      origin: "explicit",
      placement: "auto",
      anchor: {
        instrumentId: asInstrumentId("inst-vln"),
        staffId: asStaffId("staff-vln"),
        measureId: M0,
        position: normalizeRational({ numerator: 3, denominator: 4 }),
      },
    };
    const result = runSet(
      { ...state, expressiveMarks: expressive },
      setPayload({
        measureId: M0,
        meter: { numerator: 3, denominator: 4 },
        contentPolicy: "requireFit",
        followingContextPolicy: "singleMeasureOverride",
      }),
      adapter
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_CONTENT_OVERFLOW
      )
    ).toBe(true);
  });

  it("14. Reflow into following existing measure", () => {
    const state = makeState();
    const tracks = emptyTracks();
    tracks.strings = [noteAt(3, "cross", 1)];
    const result = runSet(
      { ...state, tracks },
      setPayload({
        measureId: M0,
        meter: { numerator: 3, denominator: 4 },
        contentPolicy: "reflowWithinExistingMeasures",
        followingContextPolicy: "singleMeasureOverride",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    const note = result.state.tracks.strings.find((n) => n.id === "cross")!;
    // Absolute time preserved at beat 3 → still beat 3 overall, now in m1.
    expect(note.time).toBe(3);
  });

  it("15. Reflow preserves Rational duration", () => {
    const state = makeState();
    const planned = planTimeSignatureChange({
      state,
      payload: setPayload({
        measureId: M0,
        meter: { numerator: 3, denominator: 4 },
        contentPolicy: "reflowWithinExistingMeasures",
        followingContextPolicy: "untilNextEvent",
      }),
      expectedRevision: 0,
      currentRevision: 0,
      idFactory: createSequentialEditingIdFactory({ prefix: "p", start: 1 }),
    });
    expect(planned.ok).toBe(true);
    expect(planned.details!.oldDuration).toEqual(
      normalizeRational({ numerator: 4, denominator: 4 })
    );
    expect(planned.details!.newDuration).toEqual(
      normalizeRational({ numerator: 3, denominator: 4 })
    );
  });

  it("16. Reflow preserves note IDs", () => {
    const state = makeState();
    const tracks = emptyTracks();
    tracks.strings = [noteAt(3, "keep-id", 1), noteAt(4, "keep-id-2", 1)];
    const beforeIds = tracks.strings.map((n) => n.id);
    const result = runSet(
      { ...state, tracks },
      setPayload({
        measureId: M0,
        meter: { numerator: 3, denominator: 4 },
        contentPolicy: "reflowWithinExistingMeasures",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings.map((n) => n.id).sort()).toEqual(
      [...beforeIds].sort()
    );
  });

  it("17. End-of-score overflow rejection", () => {
    // Single measure score: reflow that would need a following measure rejects.
    const empty = createEmptyCommandBusHistoryState(asEditRevision(0));
    const tracks = emptyTracks();
    tracks.strings = [noteAt(3, "overflow", 1)];
    const state: CommandBusHistoryState = {
      ...empty,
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
      },
    };
    const result = runSet(
      state,
      setPayload({
        measureId: M0,
        meter: { numerator: 2, denominator: 4 },
        contentPolicy: "reflowWithinExistingMeasures",
      }),
      adapter
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_REFLOW_OVERFLOW
      )
    ).toBe(true);
  });

  it("18. Pickup explicit duration preserved", () => {
    const pickup = normalizeRational({ numerator: 1, denominator: 4 });
    setTimeSignaturePickupOverridesForTests(new Map([[M0, pickup]]));
    const state = makeState({
      timeline: baseTimeline({ pickupOnM0: true }),
    });
    const planned = planTimeSignatureChange({
      state,
      payload: setPayload({
        measureId: M0,
        meter: { numerator: 3, denominator: 4 },
        contentPolicy: "requireFit",
        followingContextPolicy: "singleMeasureOverride",
      }),
      expectedRevision: 0,
      currentRevision: 0,
      idFactory: createSequentialEditingIdFactory({ prefix: "pk", start: 1 }),
      pickupDurations: new Map([[M0, pickup]]),
    });
    expect(planned.ok).toBe(true);
    expect(planned.details!.pickupPreserved).toBe(true);
    expect(planned.details!.newDuration).toEqual(pickup);
  });

  it("19. Meter removal restores previous context", () => {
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
            id: "meter-m1",
            position: { measureId: "m1", beat: 0 },
            numerator: 3,
            denominator: 4,
          },
        ],
      },
    });
    const setResult = runSet(
      state,
      setPayload({
        measureId: M1,
        meter: { numerator: 3, denominator: 4 },
        eventId: asScoreEventId("meter-m1"),
        followingContextPolicy: "singleMeasureOverride",
      }),
      adapter
    );
    expect(setResult.status).toBe("applied");
    const removed = runRemove(setResult.state, "meter-m1", adapter);
    expect(removed.status).toBe("applied");
    expect(
      removed.state.scoreEvents.timeSignatureEvents.some(
        (e) => e.id === "meter-m1"
      )
    ).toBe(false);
    // Effective at m1 falls back to preceding 4/4
    expect(
      removed.state.timeline?.measures.find((m) => String(m.id) === String(M1))
        ?.timeSignature
    ).toEqual({ numerator: 4, denominator: 4 });
  });

  it("20. Redundant-event normalization", () => {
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
            id: "meter-dup",
            position: { measureId: "m1", beat: 0 },
            numerator: 3,
            denominator: 4,
          },
        ],
      },
    });
    const result = runSet(
      state,
      setPayload({
        measureId: M0,
        meter: { numerator: 3, denominator: 4 },
        contentPolicy: "reflowWithinExistingMeasures",
        followingContextPolicy: "untilNextEvent",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(
      result.state.scoreEvents.timeSignatureEvents.some(
        (e) => e.id === "meter-dup"
      )
    ).toBe(false);
  });

  it("21. Tuplet remains valid", () => {
    const state = makeState();
    // Tuplet metadata untouched; notes that fit after reflow keep IDs.
    const tracks = emptyTracks();
    tracks.strings = [noteAt(0, "tup-anchor", 1)];
    const result = runSet(
      {
        ...state,
        tracks,
        tuplets: emptyTupletGroupState(),
      },
      setPayload({
        measureId: M0,
        meter: { numerator: 3, denominator: 4 },
        contentPolicy: "reflowWithinExistingMeasures",
        followingContextPolicy: "singleMeasureOverride",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.tuplets).toEqual(emptyTupletGroupState());
    expect(result.state.tracks.strings[0]?.id).toBe("tup-anchor");
  });

  it("22. Beam context recalculates without rewriting explicit beam metadata", () => {
    const beams = emptyBeamOverrideState();
    const state = makeState({ beamOverrides: beams });
    const before = JSON.stringify(state.beamOverrides);
    const result = runSet(
      state,
      setPayload({
        measureId: M0,
        meter: { numerator: 6, denominator: 8 },
        contentPolicy: "reflowWithinExistingMeasures",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(JSON.stringify(result.state.beamOverrides)).toBe(before);
  });

  it("23. One transaction/history/revision", () => {
    const state = makeState();
    const tracks = emptyTracks();
    tracks.strings = [noteAt(0, "n0", 1)];
    const result = runSet(
      { ...state, tracks },
      setPayload({
        measureId: M0,
        meter: { numerator: 2, denominator: 4 },
        contentPolicy: "reflowWithinExistingMeasures",
        followingContextPolicy: "singleMeasureOverride",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(Number(result.state.editRevision)).toBe(1);
    expect(adapter.getEntries().length).toBe(1);
  });

  it("24. Undo/Redo exact event IDs and note positions", () => {
    const state = makeState();
    const tracks = emptyTracks();
    tracks.strings = [noteAt(3, "u1", 1)];
    const applied = runSet(
      { ...state, tracks },
      setPayload({
        measureId: M0,
        meter: { numerator: 3, denominator: 4 },
        contentPolicy: "reflowWithinExistingMeasures",
        followingContextPolicy: "singleMeasureOverride",
      }),
      adapter
    );
    expect(applied.status).toBe("applied");
    const eventId = applied.state.scoreEvents.timeSignatureEvents.find(
      (e) => e.numerator === 3
    )!.id;
    const noteTime = applied.state.tracks.strings[0]!.time;

    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(
      undone.state.scoreEvents.timeSignatureEvents.find((e) => e.id === eventId)
        ?.numerator ?? 4
    ).toBe(4);
    expect(undone.state.tracks.strings[0]!.time).toBe(3);

    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    expect(
      redone.state.scoreEvents.timeSignatureEvents.find((e) => e.id === eventId)
        ?.numerator
    ).toBe(3);
    expect(redone.state.tracks.strings[0]!.time).toBe(noteTime);
    expect(redone.state.tracks.strings[0]!.id).toBe("u1");
  });

  it("25. Full Score/Current Part synchronization", () => {
    // Shared history scoreEvents — no part-local meter copy.
    const state = makeState();
    const result = runSet(
      state,
      setPayload({
        measureId: M0,
        meter: { numerator: 5, denominator: 4 },
        contentPolicy: "reflowWithinExistingMeasures",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.timeSignatureEvents[0]?.numerator).toBe(5);
    // Full Score surface still does not allowlist meter commands (headless only).
    expect(
      isFullScoreSurfaceMutationAllowed(SET_TIME_SIGNATURE_V1)
    ).toBe(false);
  });

  it("26. System-start invalidation", () => {
    const state = makeState();
    const tracks = emptyTracks();
    tracks.strings = [noteAt(0, "n0", 1)];
    const result = runSet(
      { ...state, tracks },
      setPayload({
        measureId: M0,
        meter: { numerator: 3, denominator: 4 },
        contentPolicy: "reflowWithinExistingMeasures",
        followingContextPolicy: "singleMeasureOverride",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    const planned = planTimeSignatureChange({
      state: { ...state, tracks },
      payload: setPayload({
        measureId: M0,
        meter: { numerator: 3, denominator: 4 },
        contentPolicy: "reflowWithinExistingMeasures",
        followingContextPolicy: "singleMeasureOverride",
      }),
      expectedRevision: 0,
      currentRevision: 0,
      idFactory: createSequentialEditingIdFactory({ prefix: "inv", start: 1 }),
    });
    expect(planned.ok).toBe(true);
    const editCs = scoreEventChangeSetToEditChangeSet(planned.changeSet!);
    const plan = deriveEditInvalidationPlan({ changeSet: editCs });
    expect(plan.invalidateTopology || plan.invalidateAllSystems).toBe(true);
    expect(planned.details!.systemStartSignatureChanged).toBe(true);
  });

  it("27. No canonical rests", () => {
    for (const file of readModuleSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/createCanonicalRest|generateRest|autoRest/);
    }
    const state = makeState();
    const beforeCount = state.tracks.strings.length;
    const result = runSet(
      state,
      setPayload({
        measureId: M0,
        meter: { numerator: 3, denominator: 4 },
        contentPolicy: "reflowWithinExistingMeasures",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.tracks.strings.length).toBe(beforeCount);
  });

  it("28. No measure creation/deletion", () => {
    const state = makeState();
    const before = state.timeline!.measures.length;
    const result = runSet(
      state,
      setPayload({
        measureId: M0,
        meter: { numerator: 6, denominator: 8 },
        contentPolicy: "reflowWithinExistingMeasures",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.timeline!.measures.length).toBe(before);
    expect(result.state.timeline!.measures.map((m) => String(m.id))).toEqual(
      state.timeline!.measures.map((m) => String(m.id))
    );
  });

  it("29. No playback/MIDI changes", () => {
    for (const file of readModuleSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/midi|Tone\.|AudioContext|playbackEngine/i);
      expect(src).not.toMatch(/from\s+["']react["']/);
      expect(src).not.toMatch(/zustand|useMusicStore/);
      expect(src).not.toMatch(/vexflow|VexFlow/i);
    }
  });
});
