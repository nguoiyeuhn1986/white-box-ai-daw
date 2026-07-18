/**
 * Phase 3I.4 — Canonical tempo mark and tempo change editing.
 * No playback scheduling. No Phase 3I.5.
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
  executeEditTransactionWithHistory,
  isFullScoreSurfaceMutationAllowed,
  type CommandBusHistoryState,
  type EditHistoryAdapter,
} from "@/lib/editing/commandBus";
import { emptyTracks } from "@/types/music";
import { asMeasureId, asScoreEventId } from "@/types/orchestralScore";
import { EMPTY_SCORE_EVENTS } from "@/types/scoreEvents";
import { getEffectiveTempoAt } from "@/lib/scoreEvents";
import {
  CREATE_TEMPO_TRANSITION_V1,
  REMOVE_TEMPO_MARK_V1,
  REMOVE_TEMPO_TRANSITION_V1,
  SCORE_EVENT_COMMAND_VERSION,
  SCORE_EVENT_DIAGNOSTIC_CODES,
  SET_TEMPO_MARK_V1,
  UPDATE_TEMPO_MARK_V1,
  createTempoRegistry,
  effectiveNumericTempoAt,
  planCreateTempoTransition,
  planTempoMarkChange,
  type CreateTempoTransitionPayloadV1,
  type SetTempoMarkPayloadV1,
  type UpdateTempoMarkPayloadV1,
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
      tempoEvents: [
        {
          id: "tempo-init",
          position: { measureId: "m0", beat: 0 },
          bpm: 120,
          beatUnit: "quarter",
          text: "Allegro",
        },
      ],
      timeSignatureEvents: [
        {
          id: "meter-init",
          position: { measureId: "m0", beat: 0 },
          numerator: 4,
          denominator: 4,
        },
      ],
      tempoTransitionEvents: [],
    },
    ...overrides,
  };
}

function tempoPayload(
  partial: Partial<SetTempoMarkPayloadV1> = {}
): SetTempoMarkPayloadV1 {
  return {
    measureId: M0,
    position: { numerator: 0, denominator: 1 },
    scope: { type: "global" },
    bpm: 120,
    beatUnit: "quarter",
    ...partial,
  };
}

function runCommand(
  state: CommandBusHistoryState,
  type: string,
  payload: unknown,
  adapter: EditHistoryAdapter
) {
  const revision = Number(state.editRevision);
  const idFactory = createSequentialEditingIdFactory({
    prefix: "3i4",
    start: revision * 100 + 1,
  });
  const command = createEditCommandEnvelope({
    id: idFactory.nextCommandId(),
    type,
    version: SCORE_EVENT_COMMAND_VERSION,
    source: "system" as const,
    payload,
    expectedRevision: asEditRevision(revision),
  });
  const tx = createEditTransaction({
    id: asEditTransactionId(`tx-${type}-${revision}`),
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
    registry: createTempoRegistry(),
    historyAdapter: adapter,
  });
}

describe("Phase 3I.4 — Canonical tempo mark and tempo change editing", () => {
  let adapter: EditHistoryAdapter;

  beforeEach(() => {
    adapter = createInMemoryEditHistoryAdapter();
  });

  it("1. Quarter-note BPM mark", () => {
    const result = runCommand(
      makeState({ scoreEvents: { ...EMPTY_SCORE_EVENTS, tempoEvents: [] } }),
      SET_TEMPO_MARK_V1,
      tempoPayload({ bpm: 120, beatUnit: "quarter" }),
      adapter
    );
    expect(result.status).toBe("applied");
    const event = result.state.scoreEvents.tempoEvents[0]!;
    expect(event.bpm).toBe(120);
    expect(event.beatUnit).toBe("quarter");
    expect(event.dotted).toBeUndefined();
  });

  it("2. Dotted-quarter BPM mark", () => {
    const result = runCommand(
      makeState({ scoreEvents: { ...EMPTY_SCORE_EVENTS, tempoEvents: [] } }),
      SET_TEMPO_MARK_V1,
      tempoPayload({ bpm: 72, beatUnit: "quarter", dotted: true }),
      adapter
    );
    expect(result.status).toBe("applied");
    const event = result.state.scoreEvents.tempoEvents[0]!;
    expect(event.bpm).toBe(72);
    expect(event.beatUnit).toBe("quarter");
    expect(event.dotted).toBe(true);
  });

  it("3. Text-only Allegro", () => {
    const result = runCommand(
      makeState({ scoreEvents: { ...EMPTY_SCORE_EVENTS, tempoEvents: [] } }),
      SET_TEMPO_MARK_V1,
      tempoPayload({ bpm: undefined, beatUnit: undefined, text: "Allegro" }),
      adapter
    );
    expect(result.status).toBe("applied");
    const event = result.state.scoreEvents.tempoEvents[0]!;
    expect(event.text).toBe("Allegro");
    expect(event.bpm).toBeUndefined();
  });

  it("4. Combined text and BPM", () => {
    const result = runCommand(
      makeState({ scoreEvents: { ...EMPTY_SCORE_EVENTS, tempoEvents: [] } }),
      SET_TEMPO_MARK_V1,
      tempoPayload({ bpm: 132, text: "Allegro", beatUnit: "quarter" }),
      adapter
    );
    expect(result.status).toBe("applied");
    const event = result.state.scoreEvents.tempoEvents[0]!;
    expect(event.text).toBe("Allegro");
    expect(event.bpm).toBe(132);
  });

  it("5. Mid-measure tempo mark", () => {
    const result = runCommand(
      makeState(),
      SET_TEMPO_MARK_V1,
      tempoPayload({
        measureId: M1,
        position: { numerator: 1, denominator: 4 },
        bpm: 96,
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    const event = result.state.scoreEvents.tempoEvents.find(
      (e) => e.bpm === 96
    )!;
    expect(event.position.measureId).toBe("m1");
    expect(event.position.beat).toBe(1);
  });

  it("6. Invalid BPM rejection", () => {
    const result = runCommand(
      makeState(),
      SET_TEMPO_MARK_V1,
      tempoPayload({ bpm: 999 }),
      adapter
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_TEMPO_RANGE_INVALID
      )
    ).toBe(true);
  });

  it("7. Invalid beat unit rejection", () => {
    const result = runCommand(
      makeState(),
      SET_TEMPO_MARK_V1,
      tempoPayload({ beatUnit: "triplet" as never }),
      adapter
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) => d.code === SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_TEMPO_INVALID
      )
    ).toBe(true);
  });

  it("8. Same-anchor conflict handling", () => {
    const reject = runCommand(
      makeState(),
      SET_TEMPO_MARK_V1,
      tempoPayload({ bpm: 100, duplicateAnchorPolicy: "reject" }),
      adapter
    );
    expect(reject.status).toBe("rejected");
    expect(
      reject.diagnostics.some(
        (d) => d.code === SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_CONFLICT
      )
    ).toBe(true);

    const update = runCommand(
      makeState(),
      SET_TEMPO_MARK_V1,
      tempoPayload({ bpm: 100, duplicateAnchorPolicy: "update" }),
      adapter
    );
    expect(update.status).toBe("applied");
    expect(update.state.scoreEvents.tempoEvents).toHaveLength(1);
    expect(update.state.scoreEvents.tempoEvents[0]!.id).toBe("tempo-init");
    expect(update.state.scoreEvents.tempoEvents[0]!.bpm).toBe(100);
  });

  it("9. Update preserves event ID", () => {
    const result = runCommand(
      makeState(),
      UPDATE_TEMPO_MARK_V1,
      {
        eventId: asScoreEventId("tempo-init"),
        bpm: 108,
        text: "Andante",
      } satisfies UpdateTempoMarkPayloadV1,
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.tempoEvents[0]!.id).toBe("tempo-init");
    expect(result.state.scoreEvents.tempoEvents[0]!.bpm).toBe(108);
    expect(result.state.scoreEvents.tempoEvents[0]!.text).toBe("Andante");
  });

  it("10. Remove restores previous effective tempo", () => {
    const withSecond = runCommand(
      makeState(),
      SET_TEMPO_MARK_V1,
      tempoPayload({ measureId: M1, bpm: 90, text: "Moderato" }),
      adapter
    );
    expect(withSecond.status).toBe("applied");
    const secondId = withSecond.state.scoreEvents.tempoEvents.find(
      (e) => e.bpm === 90
    )!.id;
    expect(
      effectiveNumericTempoAt(withSecond.state.scoreEvents.tempoEvents, 1)
    ).toBe(90);

    const removed = runCommand(
      withSecond.state,
      REMOVE_TEMPO_MARK_V1,
      { eventId: asScoreEventId(secondId) },
      adapter
    );
    expect(removed.status).toBe("applied");
    expect(
      effectiveNumericTempoAt(removed.state.scoreEvents.tempoEvents, 1)
    ).toBe(120);
    expect(getEffectiveTempoAt(removed.state.scoreEvents, 1).bpm).toBe(120);
  });

  it("11. Accelerando transition", () => {
    const result = runCommand(
      makeState(),
      CREATE_TEMPO_TRANSITION_V1,
      {
        measureId: M0,
        position: { numerator: 0, denominator: 1 },
        end: { measureId: M1, position: { numerator: 0, denominator: 1 } },
        kind: "accelerando",
        text: "accel.",
      } satisfies CreateTempoTransitionPayloadV1,
      adapter
    );
    expect(result.status).toBe("applied");
    const t = result.state.scoreEvents.tempoTransitionEvents![0]!;
    expect(t.kind).toBe("accelerando");
    expect(t.text).toBe("accel.");
  });

  it("12. Ritardando transition", () => {
    const result = runCommand(
      makeState(),
      CREATE_TEMPO_TRANSITION_V1,
      {
        measureId: M0,
        position: { numerator: 0, denominator: 1 },
        end: { measureId: M1, position: { numerator: 1, denominator: 2 } },
        kind: "ritardando",
      } satisfies CreateTempoTransitionPayloadV1,
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.tempoTransitionEvents![0]!.kind).toBe(
      "ritardando"
    );
  });

  it("13. Cross-measure transition", () => {
    const result = runCommand(
      makeState(),
      CREATE_TEMPO_TRANSITION_V1,
      {
        measureId: M0,
        position: { numerator: 1, denominator: 2 },
        end: { measureId: M2, position: { numerator: 0, denominator: 1 } },
        kind: "rallentando",
      } satisfies CreateTempoTransitionPayloadV1,
      adapter
    );
    expect(result.status).toBe("applied");
    const t = result.state.scoreEvents.tempoTransitionEvents![0]!;
    expect(t.start.measureId).toBe("m0");
    expect(t.end.measureId).toBe("m2");
  });

  it("14. Cross-system transition", () => {
    const planned = planCreateTempoTransition({
      state: makeState(),
      payload: {
        measureId: M0,
        position: { numerator: 0, denominator: 1 },
        end: { measureId: M2, position: { numerator: 0, denominator: 1 } },
        kind: "stringendo",
      },
      expectedRevision: 0,
      currentRevision: 0,
      idFactory: createSequentialEditingIdFactory({ prefix: "x", start: 1 }),
    });
    expect(planned.ok).toBe(true);
    expect(planned.details!.singleCanonicalId).toBe(true);
    expect(planned.details!.affectedMeasureIds.length).toBeGreaterThan(1);
    const result = runCommand(
      makeState(),
      CREATE_TEMPO_TRANSITION_V1,
      {
        measureId: M0,
        position: { numerator: 0, denominator: 1 },
        end: { measureId: M2, position: { numerator: 0, denominator: 1 } },
        kind: "stringendo",
      } satisfies CreateTempoTransitionPayloadV1,
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.tempoTransitionEvents).toHaveLength(1);
  });

  it("15. Invalid reversed range", () => {
    const result = runCommand(
      makeState(),
      CREATE_TEMPO_TRANSITION_V1,
      {
        measureId: M2,
        position: { numerator: 0, denominator: 1 },
        end: { measureId: M0, position: { numerator: 0, denominator: 1 } },
        kind: "accelerando",
      } satisfies CreateTempoTransitionPayloadV1,
      adapter
    );
    expect(result.status).toBe("rejected");
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_TEMPO_RANGE_INVALID
      )
    ).toBe(true);
  });

  it("16. Conflicting transition overlap", () => {
    const first = runCommand(
      makeState(),
      CREATE_TEMPO_TRANSITION_V1,
      {
        measureId: M0,
        position: { numerator: 0, denominator: 1 },
        end: { measureId: M2, position: { numerator: 0, denominator: 1 } },
        kind: "accelerando",
      } satisfies CreateTempoTransitionPayloadV1,
      adapter
    );
    expect(first.status).toBe("applied");
    const second = runCommand(
      first.state,
      CREATE_TEMPO_TRANSITION_V1,
      {
        measureId: M1,
        position: { numerator: 0, denominator: 1 },
        end: { measureId: M2, position: { numerator: 1, denominator: 2 } },
        kind: "ritardando",
      } satisfies CreateTempoTransitionPayloadV1,
      adapter
    );
    expect(second.status).toBe("rejected");
    expect(
      second.diagnostics.some(
        (d) => d.code === SCORE_EVENT_DIAGNOSTIC_CODES.SCORE_EVENT_CONFLICT
      )
    ).toBe(true);
  });

  it("17. Text-only event does not invent BPM", () => {
    const result = runCommand(
      makeState(),
      SET_TEMPO_MARK_V1,
      tempoPayload({
        measureId: M1,
        bpm: undefined,
        beatUnit: undefined,
        text: "Allegro",
      }),
      adapter
    );
    expect(result.status).toBe("applied");
    const textOnly = result.state.scoreEvents.tempoEvents.find(
      (e) => e.text === "Allegro" && e.position.measureId === "m1"
    )!;
    expect(textOnly.bpm).toBeUndefined();
    expect(effectiveNumericTempoAt(result.state.scoreEvents.tempoEvents, 1)).toBe(
      120
    );
    expect(getEffectiveTempoAt(result.state.scoreEvents, 1).bpm).toBe(120);
  });

  it("18. No intermediate events generated", () => {
    const beforeCount = makeState().scoreEvents.tempoEvents.length;
    const result = runCommand(
      makeState(),
      CREATE_TEMPO_TRANSITION_V1,
      {
        measureId: M0,
        position: { numerator: 0, denominator: 1 },
        end: { measureId: M2, position: { numerator: 0, denominator: 1 } },
        kind: "targetBpm",
        endBpm: 160,
      } satisfies CreateTempoTransitionPayloadV1,
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.tempoEvents).toHaveLength(beforeCount);
    expect(result.state.scoreEvents.tempoTransitionEvents).toHaveLength(1);
  });

  it("19. One transaction/history/revision", () => {
    const result = runCommand(
      makeState(),
      SET_TEMPO_MARK_V1,
      tempoPayload({ bpm: 140 }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(Number(result.state.editRevision)).toBe(1);
    expect(adapter.getEntries()).toHaveLength(1);
  });

  it("20. Undo/Redo exact IDs and anchors", () => {
    const applied = runCommand(
      makeState(),
      SET_TEMPO_MARK_V1,
      tempoPayload({
        measureId: M1,
        position: { numerator: 1, denominator: 4 },
        bpm: 88,
      }),
      adapter
    );
    expect(applied.status).toBe("applied");
    const created = applied.state.scoreEvents.tempoEvents.find(
      (e) => e.bpm === 88
    )!;
    const createdId = created.id;
    const createdBeat = created.position.beat;

    const undone = adapter.undo(applied.state);
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(
      undone.state.scoreEvents.tempoEvents.find((e) => e.id === createdId)
    ).toBeUndefined();

    const redone = adapter.redo(undone.state);
    expect(redone.ok).toBe(true);
    if (!redone.ok) return;
    const restored = redone.state.scoreEvents.tempoEvents.find(
      (e) => e.id === createdId
    )!;
    expect(restored.position.measureId).toBe("m1");
    expect(restored.position.beat).toBe(createdBeat);
    expect(restored.bpm).toBe(88);
  });

  it("21. Full Score/Current Part synchronization", () => {
    const result = runCommand(
      makeState(),
      SET_TEMPO_MARK_V1,
      tempoPayload({ bpm: 126 }),
      adapter
    );
    expect(result.status).toBe("applied");
    expect(result.state.scoreEvents.tempoEvents).toHaveLength(1);
    expect(result.state.scoreEvents.tempoEvents[0]!.bpm).toBe(126);
    // Phase 3I.9 Full Score surface activation allowlists tempo commands.
    expect(isFullScoreSurfaceMutationAllowed(SET_TEMPO_MARK_V1)).toBe(true);
    expect(isFullScoreSurfaceMutationAllowed(CREATE_TEMPO_TRANSITION_V1)).toBe(
      true
    );
  });

  it("22. Affected-system invalidation", () => {
    const planned = planCreateTempoTransition({
      state: makeState(),
      payload: {
        measureId: M0,
        position: { numerator: 0, denominator: 1 },
        end: { measureId: M2, position: { numerator: 0, denominator: 1 } },
        kind: "accelerando",
      },
      expectedRevision: 0,
      currentRevision: 0,
      idFactory: createSequentialEditingIdFactory({ prefix: "inv", start: 1 }),
    });
    expect(planned.ok).toBe(true);
    expect(planned.changeSet!.spacingLayoutContextChanged).toBe(true);
    expect(planned.changeSet!.affectedMeasureIds.map(String)).toEqual([
      String(M0),
      String(M1),
      String(M2),
    ]);

    const markPlan = planTempoMarkChange({
      state: makeState(),
      payload: tempoPayload({ bpm: 100 }),
      expectedRevision: 0,
      currentRevision: 0,
    });
    expect(markPlan.ok).toBe(true);
    expect(markPlan.changeSet!.spacingLayoutContextChanged).toBe(true);
    expect(markPlan.changeSet!.affectedMeasureIds.map(String)).toEqual([
      String(M0),
    ]);
  });

  it("23. Save/load", () => {
    const applied = runCommand(
      makeState(),
      SET_TEMPO_MARK_V1,
      tempoPayload({
        bpm: 72,
        beatUnit: "quarter",
        dotted: true,
        text: "Andante",
      }),
      adapter
    );
    expect(applied.status).toBe("applied");
    const withTransition = runCommand(
      applied.state,
      CREATE_TEMPO_TRANSITION_V1,
      {
        measureId: M1,
        position: { numerator: 0, denominator: 1 },
        end: { measureId: M2, position: { numerator: 0, denominator: 1 } },
        kind: "ritardando",
      } satisfies CreateTempoTransitionPayloadV1,
      adapter
    );
    expect(withTransition.status).toBe("applied");
    const serialized = JSON.stringify(withTransition.state.scoreEvents);
    const loaded = JSON.parse(serialized) as typeof withTransition.state.scoreEvents;
    expect(loaded.tempoEvents[0]?.bpm).toBe(72);
    expect(loaded.tempoEvents[0]?.dotted).toBe(true);
    expect(loaded.tempoTransitionEvents?.[0]?.kind).toBe("ritardando");
  });

  it("24. No playback scheduling", () => {
    for (const file of readModuleSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/scheduleTempo|tempoMap|playbackTempo|Tone\.Transport/i);
      expect(src).not.toMatch(/from\s+["']react["']/);
      expect(src).not.toMatch(/zustand|useMusicStore/);
    }
    const planned = planCreateTempoTransition({
      state: makeState(),
      payload: {
        measureId: M0,
        position: { numerator: 0, denominator: 1 },
        end: { measureId: M1, position: { numerator: 0, denominator: 1 } },
        kind: "accelerando",
      },
      expectedRevision: 0,
      currentRevision: 0,
      idFactory: createSequentialEditingIdFactory({ prefix: "pb", start: 1 }),
    });
    expect(planned.details!.noPlaybackScheduling).toBe(true);
  });

  it("25. No MIDI tempo-map or export changes", () => {
    for (const file of readModuleSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/midiTempo|exportTempoMap|MidiWriter|@tonejs\/midi/i);
      expect(src).not.toMatch(/vexflow|VexFlow/i);
    }
    // Remove transition still leaves tempo marks untouched (no MIDI side effects).
    const created = runCommand(
      makeState(),
      CREATE_TEMPO_TRANSITION_V1,
      {
        measureId: M0,
        position: { numerator: 0, denominator: 1 },
        end: { measureId: M1, position: { numerator: 0, denominator: 1 } },
        kind: "accelerando",
      } satisfies CreateTempoTransitionPayloadV1,
      adapter
    );
    const id = created.state.scoreEvents.tempoTransitionEvents![0]!.id;
    const removed = runCommand(
      created.state,
      REMOVE_TEMPO_TRANSITION_V1,
      { eventId: asScoreEventId(id) },
      adapter
    );
    expect(removed.status).toBe("applied");
    expect(removed.state.scoreEvents.tempoEvents[0]!.bpm).toBe(120);
    expect(removed.state.scoreEvents.tempoTransitionEvents).toHaveLength(0);
  });
});
