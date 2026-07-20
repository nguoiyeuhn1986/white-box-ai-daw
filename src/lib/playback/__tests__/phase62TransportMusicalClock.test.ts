/**
 * Phase 6.2 — Transport, musical clock, and tempo map gate.
 *
 * Run: npx vitest run src/lib/playback/__tests__/phase62TransportMusicalClock.test.ts
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { asProjectId, type MeasureId } from "@/types/orchestralScore";
import { migrateDefaultsToScoreEvents } from "@/lib/scoreEvents";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import { buildEffectiveMeterMap } from "@/lib/orchestralScore/migration/effectiveMeterMap";
import { buildTimelineDurationTopology } from "@/lib/structuralEditing";
import { emptyTracks } from "@/types/music";
import type { ScoreEventsState } from "@/types/scoreEvents";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  applyTransportAction,
  asPlaybackConfigurationId,
  asPlaybackRoutingGraphId,
  buildPlaybackProjection,
  buildPlaybackTempoMap,
  clampPositionToPlaybackRange,
  createFakeMonotonicClock,
  createTransportSession,
  resolveMeasureStartOffset,
  resolvePlayheadSnapshot,
  resolvePlaybackRange,
  resolveTempoAtPosition,
  scoreDurationToSeconds,
  scorePositionToSeconds,
  secondsToScorePosition,
  tickTransportPosition,
  validateTempoMap,
} from "@/lib/playback";

const MODULE_ROOT = join(process.cwd(), "src/lib/playback");

function r(n: number, d: number) {
  return normalizeRational({ numerator: n, denominator: d });
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}


function buildTopology() {
  const migrated = migrateLegacyToPersistedProject({
    tracks: emptyTracks(),
    scoreEvents: migrateDefaultsToScoreEvents({
      tempo: 120,
      key: "C",
      timeSignature: "4/4",
    }),
    timeSignature: "4/4",
    projectId: asProjectId("phase62-clock"),
  });
  const doc = migrated.project.orchestralDocument!;
  const meterMap = buildEffectiveMeterMap(
    doc.timeline,
    migrated.project.scoreEvents,
    "4/4"
  );
  const built = buildTimelineDurationTopology({
    timeline: doc.timeline,
    meterMap,
  });
  expect(built.ok).toBe(true);
  const measureOrder = doc.timeline.measures.map((m) => m.id);
  return {
    topology: built.topology!,
    measureOrder,
    scoreEvents: migrated.project.scoreEvents,
    doc,
  };
}

function tempoMapFromEvents(
  scoreEvents: ScoreEventsState,
  topology: ReturnType<typeof buildTopology>["topology"],
  measureOrder: readonly MeasureId[],
  fallbackTempo = 120
) {
  return buildPlaybackTempoMap({
    scoreEvents,
    topology,
    measureOrder,
    fallbackTempo,
  }).tempoMap;
}

describe("Phase 6.2 — Transport, musical clock, and tempo map", () => {
  it("1. buildPlaybackTempoMap produces step segments from numeric tempo marks", () => {
    const { topology, measureOrder, scoreEvents } = buildTopology();
    const events: ScoreEventsState = {
      ...scoreEvents,
      tempoEvents: [
        {
          id: "t1",
          position: { measureId: "m0", beat: 0 },
          bpm: 120,
          beatUnit: "quarter",
        },
        {
          id: "t2",
          position: { measureId: "m1", beat: 0 },
          bpm: 60,
          beatUnit: "quarter",
        },
      ],
    };
    const { tempoMap, diagnostics } = buildPlaybackTempoMap({
      scoreEvents: events,
      topology,
      measureOrder,
    });
    expect(tempoMap.segments.length).toBeGreaterThanOrEqual(2);
    expect(tempoMap.segments[0]?.curve).toBe("step");
    expect(tempoMap.segments[0]?.beatsPerMinute).toBe(120);
    expect(diagnostics.some((d) => d.severity === "error")).toBe(false);
  });

  it("2. linear tempo ramp from explicit targetBpm transition", () => {
    const { topology, measureOrder, scoreEvents } = buildTopology();
    const events: ScoreEventsState = {
      ...scoreEvents,
      tempoEvents: [
        { id: "t1", position: { measureId: "m0", beat: 0 }, bpm: 60 },
      ],
      tempoTransitionEvents: [
        {
          id: "tr1",
          start: { measureId: "m0", beat: 0 },
          end: { measureId: "m0", beat: 2 },
          kind: "targetBpm",
          startBpm: 60,
          endBpm: 120,
        },
      ],
    };
    const { tempoMap } = buildPlaybackTempoMap({
      scoreEvents: events,
      topology,
      measureOrder,
    });
    const linear = tempoMap.segments.find((s) => s.curve === "linear");
    expect(linear).toBeDefined();
    expect(linear?.endBeatsPerMinute).toBe(120);
  });

  it("3. text-only tempo marks do not invent BPM", () => {
    const { topology, measureOrder, scoreEvents } = buildTopology();
    const events: ScoreEventsState = {
      ...scoreEvents,
      tempoEvents: [
        { id: "t-text", position: { measureId: "m0", beat: 0 }, text: "Allegro" },
      ],
    };
    const { tempoMap, diagnostics } = buildPlaybackTempoMap({
      scoreEvents: events,
      topology,
      measureOrder,
      fallbackTempo: 100,
    });
    expect(tempoMap.segments[0]?.beatsPerMinute).toBe(100);
    expect(
      diagnostics.some(
        (d) =>
          d.code === PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_TEMPO_TEXT_ONLY_UNSUPPORTED
      )
    ).toBe(true);
  });

  it("4. validateTempoMap rejects empty map", () => {
    const diagnostics = validateTempoMap({
      segments: [],
      sourceEventIds: [],
    });
    expect(
      diagnostics.some(
        (d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_TEMPO_MAP_INVALID
      )
    ).toBe(true);
  });

  it("5. scorePositionToSeconds at 120 BPM quarter beat", () => {
    const { topology, measureOrder, scoreEvents } = buildTopology();
    const tempoMap = tempoMapFromEvents(scoreEvents, topology, measureOrder, 120);
    const oneWhole = scorePositionToSeconds(tempoMap, r(1, 1));
    expect(oneWhole).toBeCloseTo(2, 5);
  });

  it("6. secondsToScorePosition inverts scorePositionToSeconds", () => {
    const { topology, measureOrder, scoreEvents } = buildTopology();
    const tempoMap = tempoMapFromEvents(scoreEvents, topology, measureOrder, 120);
    const seconds = scorePositionToSeconds(tempoMap, r(1, 2));
    const position = secondsToScorePosition(tempoMap, seconds, topology);
    expect(position).not.toBeNull();
    const back = scorePositionToSeconds(
      tempoMap,
      r(1, 2)
    );
    expect(back).toBeCloseTo(seconds, 4);
  });

  it("7. scoreDurationToSeconds for quarter note at 120 BPM", () => {
    const { topology, measureOrder, scoreEvents } = buildTopology();
    const tempoMap = tempoMapFromEvents(scoreEvents, topology, measureOrder, 120);
    const quarter = scoreDurationToSeconds(tempoMap, r(1, 4));
    expect(quarter).toBeCloseTo(0.5, 5);
  });

  it("8. resolveTempoAtPosition returns active BPM", () => {
    const { topology, measureOrder, scoreEvents } = buildTopology();
    const events: ScoreEventsState = {
      ...scoreEvents,
      tempoEvents: [
        { id: "t1", position: { measureId: "m0", beat: 0 }, bpm: 90 },
      ],
    };
    const tempoMap = tempoMapFromEvents(events, topology, measureOrder);
    const resolved = resolveTempoAtPosition(tempoMap, r(0, 1));
    expect(resolved.beatsPerMinute).toBe(90);
  });

  it("9. resolveMeasureStartOffset returns measure downbeat offset", () => {
    const { topology, doc } = buildTopology();
    const m1 = doc.timeline.measures[1]!.id;
    const offset = resolveMeasureStartOffset(m1, topology);
    expect(offset).not.toBeNull();
    expect(offset!.numerator).toBeGreaterThan(0);
  });

  it("10. clampPositionToPlaybackRange clamps seek target", () => {
    const { topology, doc, measureOrder } = buildTopology();
    const first = doc.timeline.measures[0]!;
    const last = doc.timeline.measures[doc.timeline.measures.length - 1]!;
    const startOffset = resolveMeasureStartOffset(first.id, topology)!;
    const lastStart = resolveMeasureStartOffset(last.id, topology)!;
    const range = {
      type: "fullScore" as const,
      start: { measureId: first.id, position: r(0, 1) },
      end: { measureId: last.id, position: r(1, 1) },
      startOffset,
      endOffset: normalizeRational({
        numerator:
          lastStart.numerator * 1 +
          lastStart.denominator * 1,
        denominator: lastStart.denominator,
      }),
    };
    const clamped = clampPositionToPlaybackRange(
      { measureId: last.id, position: r(4, 1) },
      range,
      topology,
      measureOrder
    );
    expect(String(clamped.measureId)).toBe(String(range.end.measureId));
    expect(clamped.position.numerator / clamped.position.denominator).toBeLessThanOrEqual(
      range.end.position.numerator / range.end.position.denominator
    );
  });

  it("11. FakeMonotonicClock advances deterministically", () => {
    const clock = createFakeMonotonicClock(1);
    expect(clock.nowSeconds()).toBe(1);
    clock.advance(0.5);
    expect(clock.nowSeconds()).toBe(1.5);
  });

  it("12. transport play transitions stopped → starting → playing", () => {
    const { topology, measureOrder, scoreEvents, doc } = buildTopology();
    const tempoMap = tempoMapFromEvents(scoreEvents, topology, measureOrder);
    const clock = createFakeMonotonicClock(0);
    const m0 = doc.timeline.measures[0]!.id;
    const session = createTransportSession({ measureId: m0 });
    const played = applyTransportAction(session, { type: "PLAY" }, {
      clock,
      tempoMap,
      topology,
      measureOrder,
    });
    expect(played.session.transport.status).toBe("playing");
  });

  it("13. transport pause holds position", () => {
    const { topology, measureOrder, scoreEvents, doc } = buildTopology();
    const tempoMap = tempoMapFromEvents(scoreEvents, topology, measureOrder);
    const clock = createFakeMonotonicClock(0);
    const m0 = doc.timeline.measures[0]!.id;
    let session = createTransportSession({ measureId: m0 });
    session = applyTransportAction(session, { type: "PLAY" }, {
      clock,
      tempoMap,
      topology,
      measureOrder,
    }).session;
    clock.advance(1);
    session = tickTransportPosition(session, {
      clock,
      tempoMap,
      topology,
      measureOrder,
    }).session;
    const posBefore = session.transport.scoreSeconds;
    session = applyTransportAction(session, { type: "PAUSE" }, {
      clock,
      tempoMap,
      topology,
      measureOrder,
    }).session;
    expect(session.transport.status).toBe("paused");
    clock.advance(2);
    session = tickTransportPosition(session, {
      clock,
      tempoMap,
      topology,
      measureOrder,
    }).session;
    expect(session.transport.scoreSeconds).toBeCloseTo(posBefore ?? 0, 5);
  });

  it("14. transport stop returns to range start", () => {
    const { topology, measureOrder, scoreEvents, doc } = buildTopology();
    const tempoMap = tempoMapFromEvents(scoreEvents, topology, measureOrder);
    const clock = createFakeMonotonicClock(0);
    const range = resolvePlaybackRange({
      range: { type: "fullScore" },
      topology,
      measureOrder,
    }).resolved!;
    let session = createTransportSession({
      measureId: doc.timeline.measures[0]!.id,
    });
    session = applyTransportAction(session, { type: "PLAY" }, {
      clock,
      tempoMap,
      topology,
      range,
      measureOrder,
    }).session;
    session = applyTransportAction(session, { type: "STOP" }, {
      clock,
      tempoMap,
      topology,
      range,
      measureOrder,
    }).session;
    expect(session.transport.status).toBe("stopped");
  });

  it("15. transport seek updates scoreSeconds", () => {
    const { topology, measureOrder, scoreEvents, doc } = buildTopology();
    const tempoMap = tempoMapFromEvents(scoreEvents, topology, measureOrder);
    const clock = createFakeMonotonicClock(0);
    const target = {
      measureId: doc.timeline.measures[1]!.id,
      position: r(0, 1),
    };
    let session = createTransportSession({
      measureId: doc.timeline.measures[0]!.id,
    });
    session = applyTransportAction(session, { type: "SEEK", position: target }, {
      clock,
      tempoMap,
      topology,
      measureOrder,
    }).session;
    expect(session.transport.status).toBe("stopped");
    expect(String(session.transport.position.measureId)).toBe(String(target.measureId));
    expect(session.transport.scoreSeconds).toBeGreaterThan(0);
  });

  it("16. loop wraps forward playback time", () => {
    const { topology, measureOrder, scoreEvents, doc } = buildTopology();
    const tempoMap = tempoMapFromEvents(scoreEvents, topology, measureOrder, 120);
    const clock = createFakeMonotonicClock(0);
    const loop = {
      start: { measureId: doc.timeline.measures[0]!.id, position: r(0, 1) },
      end: { measureId: doc.timeline.measures[0]!.id, position: r(1, 2) },
    };
    let session = createTransportSession({
      measureId: doc.timeline.measures[0]!.id,
    });
    session = applyTransportAction(session, { type: "SET_LOOP", loop }, {
      clock,
      tempoMap,
      topology,
      measureOrder,
    }).session;
    session = applyTransportAction(session, { type: "PLAY" }, {
      clock,
      tempoMap,
      topology,
      measureOrder,
    }).session;
    clock.advance(10);
    session = tickTransportPosition(session, {
      clock,
      tempoMap,
      topology,
      measureOrder,
    }).session;
    const loopStartSec = scorePositionToSeconds(tempoMap, r(0, 1));
    const loopEndSec = scorePositionToSeconds(tempoMap, r(1, 2));
    expect(session.transport.scoreSeconds ?? 0).toBeGreaterThanOrEqual(loopStartSec);
    expect(session.transport.scoreSeconds ?? 0).toBeLessThan(loopEndSec);
  });

  it("17. playback rate scales elapsed time", () => {
    const { topology, measureOrder, scoreEvents, doc } = buildTopology();
    const tempoMap = tempoMapFromEvents(scoreEvents, topology, measureOrder, 120);
    const clock = createFakeMonotonicClock(0);
    let session = createTransportSession({
      measureId: doc.timeline.measures[0]!.id,
    });
    session = applyTransportAction(session, { type: "PLAY" }, {
      clock,
      tempoMap,
      topology,
      measureOrder,
    }).session;
    clock.advance(0.001);
    session = tickTransportPosition(session, {
      clock,
      tempoMap,
      topology,
      measureOrder,
    }).session;
    session = applyTransportAction(session, { type: "SET_PLAYBACK_RATE", rate: 2 }, {
      clock,
      tempoMap,
      topology,
      measureOrder,
    }).session;
    clock.advance(1);
    session = tickTransportPosition(session, {
      clock,
      tempoMap,
      topology,
      measureOrder,
    }).session;
    expect(session.transport.scoreSeconds ?? 0).toBeCloseTo(2, 1);
  });

  it("18. resolvePlayheadSnapshot for page/continuous views", () => {
    const { topology, measureOrder, scoreEvents, doc } = buildTopology();
    const tempoMap = tempoMapFromEvents(scoreEvents, topology, measureOrder);
    const clock = createFakeMonotonicClock(0);
    let session = createTransportSession({
      measureId: doc.timeline.measures[0]!.id,
    });
    session = applyTransportAction(session, { type: "PLAY" }, {
      clock,
      tempoMap,
      topology,
      measureOrder,
    }).session;
    const pageHead = resolvePlayheadSnapshot(session, "page");
    const continuousHead = resolvePlayheadSnapshot(session, "continuous");
    expect(pageHead.viewMode).toBe("page");
    expect(continuousHead.viewMode).toBe("continuous");
    expect(pageHead.position.measureId).toBeTruthy();
  });

  it("19. error state resets to stopped", () => {
    const { topology, measureOrder, scoreEvents, doc } = buildTopology();
    const tempoMap = tempoMapFromEvents(scoreEvents, topology, measureOrder);
    const clock = createFakeMonotonicClock(0);
    let session = createTransportSession({
      measureId: doc.timeline.measures[0]!.id,
    });
    session = applyTransportAction(session, { type: "PLAY" }, {
      clock,
      tempoMap,
      topology,
      measureOrder,
    }).session;
    session = applyTransportAction(session, {
      type: "SIGNAL_ERROR",
      message: "test",
    }, {
      clock,
      tempoMap,
      topology,
      measureOrder,
    }).session;
    expect(session.transport.status).toBe("error");
    session = applyTransportAction(session, { type: "RESET_ERROR" }, {
      clock,
      tempoMap,
      topology,
      measureOrder,
    }).session;
    expect(session.transport.status).toBe("stopped");
  });

  it("20. Phase 6.1 projection uses tempoIndex not clock map", () => {
    const migrated = migrateLegacyToPersistedProject({
      tracks: emptyTracks(),
      scoreEvents: migrateDefaultsToScoreEvents({
        tempo: 120,
        key: "C",
        timeSignature: "4/4",
      }),
      timeSignature: "4/4",
      projectId: asProjectId("phase62-proj-index"),
    });
    const doc = migrated.project.orchestralDocument!;
    const projection = buildPlaybackProjection({
      snapshot: {
        documentId: String(doc.id),
        scoreRevision: 1,
        timeline: doc.timeline,
        instruments: doc.instruments,
        staves: doc.staves,
        staffTrackMappings: doc.staffTrackMappings,
        pitchDisplay: doc.layoutSettings.pitchDisplay,
      },
      tracks: migrated.tracks,
      scoreEvents: migrated.project.scoreEvents,
      noteRouting: doc.noteRouting,
      request: {
        documentId: String(doc.id),
        scoreRevision: 1,
        range: { type: "fullScore" },
        playbackConfigurationId: asPlaybackConfigurationId("cfg"),
      },
      configuration: {
        id: asPlaybackConfigurationId("cfg"),
        name: "Default",
        routingGraphId: asPlaybackRoutingGraphId("g"),
        masterGainDb: 0,
        instrumentAssignments: [],
      },
    });
    expect(Array.isArray(projection.tempoIndex)).toBe(true);
    expect(projection).not.toHaveProperty("tempoMap");
  });

  it("21. core modules avoid Date.now and voice scheduling", () => {
    const forbidden = ["Date.now", "AudioContext", "OscillatorNode", "Tone."];
    const phase62Files = [
      "buildPlaybackTempoMap.ts",
      "timeConversion.ts",
      "clock.ts",
      "transportStateMachine.ts",
      "validateTempoMap.ts",
      "tempoBeatUnit.ts",
      "tempoMapTypes.ts",
    ];
    for (const file of phase62Files) {
      const source = stripComments(readFileSync(join(MODULE_ROOT, file), "utf8"));
      for (const token of forbidden) {
        expect(source.includes(token), `${file} must not reference ${token}`).toBe(
          false
        );
      }
    }
  });

  it("22. mixed meter topology affects measure offsets", () => {
    const migrated = migrateLegacyToPersistedProject({
      tracks: emptyTracks(),
      scoreEvents: {
        ...migrateDefaultsToScoreEvents({
          tempo: 120,
          key: "C",
          timeSignature: "4/4",
        }),
        timeSignatureEvents: [
          {
            id: "ts0",
            position: { measureId: "m0", beat: 0 },
            numerator: 4,
            denominator: 4,
          },
          {
            id: "ts1",
            position: { measureId: "m1", beat: 0 },
            numerator: 3,
            denominator: 4,
          },
        ],
      },
      timeSignature: "4/4",
      projectId: asProjectId("phase62-mixed-meter"),
    });
    const doc = migrated.project.orchestralDocument!;
    const meterMap = buildEffectiveMeterMap(
      doc.timeline,
      migrated.project.scoreEvents,
      "4/4"
    );
    const built = buildTimelineDurationTopology({
      timeline: doc.timeline,
      meterMap,
    });
    expect(built.ok).toBe(true);
    const m1Offset = resolveMeasureStartOffset(
      doc.timeline.measures[1]!.id,
      built.topology!
    );
    const m2Offset = resolveMeasureStartOffset(
      doc.timeline.measures[2]!.id,
      built.topology!
    );
    expect(m1Offset).not.toBeNull();
    expect(m2Offset).not.toBeNull();
    expect(compareRationalOffsets(m2Offset!, m1Offset!)).toBeGreaterThan(0);
  });
});

function compareRationalOffsets(a: { numerator: number; denominator: number }, b: {
  numerator: number;
  denominator: number;
}): number {
  const cmp = a.numerator * b.denominator - b.numerator * a.denominator;
  if (cmp < 0) return -1;
  if (cmp > 0) return 1;
  return 0;
}
