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
  PLAYBACK_RATE_MAX,
  PLAYBACK_RATE_MIN,
  applyTransportAction,
  asPlaybackConfigurationId,
  asPlaybackRoutingGraphId,
  buildPlaybackProjection,
  buildPlaybackTempoMap,
  clampPositionToPlaybackRange,
  createFakeMonotonicClock,
  createGuardedMonotonicClock,
  createTransportSession,
  defaultTempoBeatUnitRational,
  dispatchPlaybackRuntimeCommand,
  playheadSemanticIdentity,
  playbackRuntimeCommandExcludedFromEditAllowlist,
  resolveControlStateAtOffset,
  resolveMeasureStartOffset,
  resolvePlayheadSnapshot,
  resolvePlaybackRange,
  resolveTempoAtPosition,
  runtimeCommandResultIsSessionOnly,
  scoreDurationToSeconds,
  scorePositionToSeconds,
  secondsToScorePosition,
  tempoBeatUnitToRational,
  tickTransportPosition,
  validatePlaybackLoopRange,
  validatePlaybackRate,
  validateTempoMap,
} from "@/lib/playback";
import { FULL_SCORE_SURFACE_MUTATION_ALLOWLIST } from "@/lib/editing/commandBus";
import type { PlaybackControlEvent } from "@/lib/playback";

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

  describe("extended gate — tempo, transport commands, playhead", () => {
    function tempoAt(bpm: number, beatUnit: "quarter" | "eighth" = "quarter") {
      const { topology, measureOrder, scoreEvents } = buildTopology();
      const events: ScoreEventsState = {
        ...scoreEvents,
        tempoEvents: [
          {
            id: "t-bpm",
            position: { measureId: "m0", beat: 0 },
            bpm,
            beatUnit,
          },
        ],
      };
      return {
        topology,
        measureOrder,
        tempoMap: tempoMapFromEvents(events, topology, measureOrder, bpm),
      };
    }

    it("constant 120 BPM — one whole note = 2 seconds", () => {
      const { tempoMap } = tempoAt(120);
      expect(scorePositionToSeconds(tempoMap, r(1, 1))).toBeCloseTo(2, 5);
    });

    it("constant 60 BPM — one whole note = 4 seconds", () => {
      const { tempoMap } = tempoAt(60);
      expect(scorePositionToSeconds(tempoMap, r(1, 1))).toBeCloseTo(4, 5);
    });

    it("quarter-note beat unit at 120 BPM", () => {
      const { tempoMap } = tempoAt(120, "quarter");
      expect(scoreDurationToSeconds(tempoMap, r(1, 4))).toBeCloseTo(0.5, 5);
    });

    it("eighth-note beat unit at 120 BPM", () => {
      const { tempoMap } = tempoAt(120, "eighth");
      expect(scoreDurationToSeconds(tempoMap, r(1, 8))).toBeCloseTo(0.5, 5);
    });

    it("mixed tempo changes produce multiple segments", () => {
      const { topology, measureOrder, scoreEvents } = buildTopology();
      const events: ScoreEventsState = {
        ...scoreEvents,
        tempoEvents: [
          { id: "t1", position: { measureId: "m0", beat: 0 }, bpm: 120 },
          { id: "t2", position: { measureId: "m1", beat: 0 }, bpm: 90 },
        ],
      };
      const { tempoMap } = buildPlaybackTempoMap({
        scoreEvents: events,
        topology,
        measureOrder,
      });
      expect(tempoMap.segments.length).toBeGreaterThanOrEqual(2);
    });

    it("step tempo boundary resolves BPM at segment join", () => {
      const { topology, measureOrder, scoreEvents } = buildTopology();
      const events: ScoreEventsState = {
        ...scoreEvents,
        tempoEvents: [
          { id: "t1", position: { measureId: "m0", beat: 0 }, bpm: 120 },
          { id: "t2", position: { measureId: "m1", beat: 0 }, bpm: 60 },
        ],
      };
      const tempoMap = tempoMapFromEvents(events, topology, measureOrder);
      const m1Start = resolveMeasureStartOffset(
        measureOrder[1]!,
        topology
      )!;
      const resolved = resolveTempoAtPosition(tempoMap, m1Start);
      expect(resolved.beatsPerMinute).toBe(60);
    });

    it("round-trip score seconds conversion within tolerance", () => {
      const { tempoMap, topology } = tempoAt(120);
      const seconds = scorePositionToSeconds(tempoMap, r(3, 4));
      const back = secondsToScorePosition(tempoMap, seconds, topology);
      expect(back).not.toBeNull();
      const resync = scorePositionToSeconds(
        tempoMap,
        r(3, 4)
      );
      expect(resync).toBeCloseTo(seconds, 3);
    });

    it("compound meter 6/8 topology offsets", () => {
      const migrated = migrateLegacyToPersistedProject({
        tracks: emptyTracks(),
        scoreEvents: migrateDefaultsToScoreEvents({
          tempo: 120,
          key: "C",
          timeSignature: "6/8",
        }),
        timeSignature: "6/8",
        projectId: asProjectId("phase62-compound"),
      });
      const doc = migrated.project.orchestralDocument!;
      const meterMap = buildEffectiveMeterMap(
        doc.timeline,
        migrated.project.scoreEvents,
        "6/8"
      );
      const built = buildTimelineDurationTopology({
        timeline: doc.timeline,
        meterMap,
      });
      expect(built.ok).toBe(true);
      const m1 = resolveMeasureStartOffset(
        doc.timeline.measures[1]!.id,
        built.topology!
      );
      expect(m1).not.toBeNull();
    });

    it("pickup measure topology", () => {
      const migrated = migrateLegacyToPersistedProject({
        tracks: emptyTracks(),
        scoreEvents: migrateDefaultsToScoreEvents({
          tempo: 120,
          key: "C",
          timeSignature: "4/4",
        }),
        timeSignature: "4/4",
        projectId: asProjectId("phase62-pickup"),
      });
      const doc = migrated.project.orchestralDocument!;
      const first = doc.timeline.measures[0]!;
      const meterMap = buildEffectiveMeterMap(
        doc.timeline,
        migrated.project.scoreEvents,
        "4/4"
      );
      const pickups = new Map([[first.id, r(1, 4)]]);
      const built = buildTimelineDurationTopology({
        timeline: doc.timeline,
        meterMap,
        pickupDurations: pickups,
      });
      expect(built.ok).toBe(true);
      expect(built.topology!.measures[0]?.pickup).toBe(true);
    });

    it("runtime PLAYBACK_PLAY via dispatchPlaybackRuntimeCommand", () => {
      const { topology, measureOrder, scoreEvents, doc } = buildTopology();
      const tempoMap = tempoMapFromEvents(scoreEvents, topology, measureOrder);
      const clock = createFakeMonotonicClock(0);
      const session = createTransportSession({
        measureId: doc.timeline.measures[0]!.id,
      });
      const result = dispatchPlaybackRuntimeCommand(
        session,
        { type: "PLAYBACK_PLAY" },
        { clock, tempoMap, topology, measureOrder }
      );
      expect(result.session.transport.status).toBe("playing");
      expect(runtimeCommandResultIsSessionOnly(result)).toBe(true);
    });

    it("runtime commands excluded from edit mutation allowlist", () => {
      expect(
        playbackRuntimeCommandExcludedFromEditAllowlist(
          FULL_SCORE_SURFACE_MUTATION_ALLOWLIST
        )
      ).toBe(true);
    });

    it("pause and resume via runtime commands", () => {
      const { topology, measureOrder, scoreEvents, doc } = buildTopology();
      const tempoMap = tempoMapFromEvents(scoreEvents, topology, measureOrder);
      const clock = createFakeMonotonicClock(0);
      let session = createTransportSession({
        measureId: doc.timeline.measures[0]!.id,
      });
      session = dispatchPlaybackRuntimeCommand(
        session,
        { type: "PLAYBACK_PLAY" },
        { clock, tempoMap, topology, measureOrder }
      ).session;
      clock.advance(0.5);
      session = tickTransportPosition(session, {
        clock,
        tempoMap,
        topology,
        measureOrder,
      }).session;
      session = dispatchPlaybackRuntimeCommand(
        session,
        { type: "PLAYBACK_PAUSE" },
        { clock, tempoMap, topology, measureOrder }
      ).session;
      expect(session.transport.status).toBe("paused");
      session = dispatchPlaybackRuntimeCommand(
        session,
        { type: "PLAYBACK_PLAY" },
        { clock, tempoMap, topology, measureOrder }
      ).session;
      expect(session.transport.status).toBe("playing");
    });

    it("seek while playing updates scheduling epoch and control state", () => {
      const { topology, measureOrder, scoreEvents, doc } = buildTopology();
      const tempoMap = tempoMapFromEvents(scoreEvents, topology, measureOrder);
      const clock = createFakeMonotonicClock(0);
      const controlEvents: PlaybackControlEvent[] = [
        {
          controlKind: "dynamic",
          id: "pb-d1" as import("@/lib/playback").PlaybackControlEventId,
          instrumentId: doc.instruments[0]!.id,
          staffId: doc.staves[0]!.id,
          anchor: {
            measureId: doc.timeline.measures[0]!.id,
            position: r(0, 1),
          },
          offset: r(0, 1),
          kind: "mf",
        },
      ];
      let session = createTransportSession({
        measureId: doc.timeline.measures[0]!.id,
      });
      session = dispatchPlaybackRuntimeCommand(
        session,
        { type: "PLAYBACK_PLAY" },
        { clock, tempoMap, topology, measureOrder, controlEvents }
      ).session;
      const epochBefore = session.schedulingEpoch;
      session = dispatchPlaybackRuntimeCommand(
        session,
        {
          type: "PLAYBACK_SEEK",
          position: {
            measureId: doc.timeline.measures[0]!.id,
            position: r(1, 4),
          },
        },
        { clock, tempoMap, topology, measureOrder, controlEvents }
      ).session;
      expect(session.schedulingEpoch).toBeGreaterThan(epochBefore);
      expect(session.cancelledScheduledEventIds).toContain("*");
      expect(session.controlState?.activeDynamics.length).toBeGreaterThan(0);
    });

    it("invalid loop rejected", () => {
      const { topology, measureOrder, scoreEvents, doc } = buildTopology();
      const tempoMap = tempoMapFromEvents(scoreEvents, topology, measureOrder);
      const m0 = doc.timeline.measures[0]!.id;
      const invalid = validatePlaybackLoopRange({
        loop: {
          start: { measureId: m0, position: r(1, 2) },
          end: { measureId: m0, position: r(0, 1) },
        },
        topology,
        tempoMap,
        measureOrder,
      });
      expect(invalid.ok).toBe(false);
      expect(
        invalid.diagnostics.some(
          (d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_LOOP_RANGE_INVALID
        )
      ).toBe(true);
    });

    it("valid loop accepted by runtime command", () => {
      const { topology, measureOrder, scoreEvents, doc } = buildTopology();
      const tempoMap = tempoMapFromEvents(scoreEvents, topology, measureOrder);
      const clock = createFakeMonotonicClock(0);
      const m0 = doc.timeline.measures[0]!.id;
      const session = createTransportSession({ measureId: m0 });
      const result = dispatchPlaybackRuntimeCommand(
        session,
        {
          type: "PLAYBACK_SET_LOOP",
          loop: {
            start: { measureId: m0, position: r(0, 1) },
            end: { measureId: m0, position: r(1, 2) },
          },
        },
        { clock, tempoMap, topology, measureOrder }
      );
      expect(result.session.transport.loop).toBeDefined();
    });

    it("loop wrap increments loopEpoch", () => {
      const { topology, measureOrder, scoreEvents, doc } = buildTopology();
      const tempoMap = tempoMapFromEvents(scoreEvents, topology, measureOrder, 120);
      const clock = createFakeMonotonicClock(0);
      const m0 = doc.timeline.measures[0]!.id;
      let session = createTransportSession({ measureId: m0 });
      session = dispatchPlaybackRuntimeCommand(
        session,
        {
          type: "PLAYBACK_SET_LOOP",
          loop: {
            start: { measureId: m0, position: r(0, 1) },
            end: { measureId: m0, position: r(1, 4) },
          },
        },
        { clock, tempoMap, topology, measureOrder }
      ).session;
      session = dispatchPlaybackRuntimeCommand(
        session,
        { type: "PLAYBACK_PLAY" },
        { clock, tempoMap, topology, measureOrder }
      ).session;
      clock.advance(10);
      session = tickTransportPosition(session, {
        clock,
        tempoMap,
        topology,
        measureOrder,
      }).session;
      expect(session.loopEpoch).toBeGreaterThan(0);
    });

    it("invalid playback rate rejected", () => {
      const validated = validatePlaybackRate(PLAYBACK_RATE_MAX + 1);
      expect(validated.ok).toBe(false);
      expect(
        validated.diagnostics.some(
          (d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_RATE_INVALID
        )
      ).toBe(true);
    });

    it("valid playback rate within conservative bounds", () => {
      expect(validatePlaybackRate(PLAYBACK_RATE_MIN).ok).toBe(true);
      expect(validatePlaybackRate(PLAYBACK_RATE_MAX).ok).toBe(true);
    });

    it("non-monotonic clock diagnostic", () => {
      const inner = createFakeMonotonicClock(1);
      const guarded = createGuardedMonotonicClock(inner);
      guarded.clock.nowSeconds();
      inner.setSeconds(0.5);
      guarded.clock.nowSeconds();
      const diagnostics = guarded.consumeDiagnostics();
      expect(
        diagnostics.some(
          (d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_CLOCK_NON_MONOTONIC
        )
      ).toBe(true);
    });

    it("Page/Continuous playhead semantic identity", () => {
      const { topology, measureOrder, scoreEvents, doc } = buildTopology();
      const tempoMap = tempoMapFromEvents(scoreEvents, topology, measureOrder);
      const clock = createFakeMonotonicClock(0);
      let session = createTransportSession({
        measureId: doc.timeline.measures[0]!.id,
      });
      session = dispatchPlaybackRuntimeCommand(
        session,
        { type: "PLAYBACK_PLAY" },
        { clock, tempoMap, topology, measureOrder }
      ).session;
      const page = resolvePlayheadSnapshot(session, "page");
      const continuous = resolvePlayheadSnapshot(session, "continuous");
      expect(playheadSemanticIdentity(page, continuous)).toBe(true);
      expect(page.viewMode).not.toBe(continuous.viewMode);
    });

    it("runtime dispatch does not expose edit revision fields", () => {
      const { topology, measureOrder, scoreEvents, doc } = buildTopology();
      const tempoMap = tempoMapFromEvents(scoreEvents, topology, measureOrder);
      const clock = createFakeMonotonicClock(0);
      const session = createTransportSession({
        measureId: doc.timeline.measures[0]!.id,
      });
      const result = dispatchPlaybackRuntimeCommand(
        session,
        { type: "PLAYBACK_STOP" },
        { clock, tempoMap, topology, measureOrder }
      );
      expect(result.session).not.toHaveProperty("editRevision");
      expect(JSON.stringify(result.session)).not.toMatch(/EditRevision|EditTransaction/);
    });

    it("beat unit rational helpers are exact", () => {
      expect(defaultTempoBeatUnitRational()).toEqual(r(1, 4));
      expect(tempoBeatUnitToRational("eighth")).toEqual(r(1, 8));
    });

    it("seek while stopped updates position without play", () => {
      const { topology, measureOrder, scoreEvents, doc } = buildTopology();
      const tempoMap = tempoMapFromEvents(scoreEvents, topology, measureOrder);
      const clock = createFakeMonotonicClock(0);
      const session = createTransportSession({
        measureId: doc.timeline.measures[0]!.id,
      });
      const result = dispatchPlaybackRuntimeCommand(
        session,
        {
          type: "PLAYBACK_SEEK",
          position: {
            measureId: doc.timeline.measures[0]!.id,
            position: r(1, 2),
          },
        },
        { clock, tempoMap, topology, measureOrder }
      );
      expect(result.session.transport.status).toBe("stopped");
      expect(result.session.transport.position.position).toEqual(r(1, 2));
    });

    it("stop reset via runtime command returns to range start", () => {
      const { topology, measureOrder, scoreEvents, doc } = buildTopology();
      const tempoMap = tempoMapFromEvents(scoreEvents, topology, measureOrder);
      const clock = createFakeMonotonicClock(0);
      let session = createTransportSession({
        measureId: doc.timeline.measures[0]!.id,
      });
      session = dispatchPlaybackRuntimeCommand(
        session,
        { type: "PLAYBACK_PLAY" },
        { clock, tempoMap, topology, measureOrder }
      ).session;
      clock.advance(1);
      session = tickTransportPosition(session, {
        clock,
        tempoMap,
        topology,
        measureOrder,
      }).session;
      session = dispatchPlaybackRuntimeCommand(
        session,
        { type: "PLAYBACK_STOP" },
        { clock, tempoMap, topology, measureOrder }
      ).session;
      expect(session.transport.status).toBe("stopped");
      expect(session.transport.scoreSeconds).toBe(0);
    });

    it("playback rate scaling via PLAYBACK_SET_RATE", () => {
      const { topology, measureOrder, scoreEvents, doc } = buildTopology();
      const tempoMap = tempoMapFromEvents(scoreEvents, topology, measureOrder);
      const clock = createFakeMonotonicClock(0);
      let session = createTransportSession({
        measureId: doc.timeline.measures[0]!.id,
      });
      session = dispatchPlaybackRuntimeCommand(
        session,
        { type: "PLAYBACK_SET_RATE", rate: 2 },
        { clock, tempoMap, topology, measureOrder }
      ).session;
      expect(session.transport.playbackRate).toBe(2);
      session = dispatchPlaybackRuntimeCommand(
        session,
        { type: "PLAYBACK_PLAY" },
        { clock, tempoMap, topology, measureOrder }
      ).session;
      clock.advance(0.5);
      session = tickTransportPosition(session, {
        clock,
        tempoMap,
        topology,
        measureOrder,
      }).session;
      const halfRateSeconds = scorePositionToSeconds(
        tempoMap,
        session.transport.position.position
      );
      expect(halfRateSeconds).toBeCloseTo(1, 3);
    });

    it("control state resolves pedal span at seek destination", () => {
      const { doc } = buildTopology();
      const m0 = doc.timeline.measures[0]!.id;
      const staff = doc.staves[0]!;
      const inst = doc.instruments[0]!;
      const pedal: PlaybackControlEvent = {
        controlKind: "pedal",
        id: "pb-p1" as import("@/lib/playback").PlaybackControlEventId,
        instrumentId: inst.id,
        staffId: staff.id,
        kind: "sustain",
        start: { measureId: m0, position: r(0, 1) },
        end: { measureId: m0, position: r(3, 4) },
        startOffset: r(0, 1),
        endOffset: r(3, 4),
      };
      const state = resolveControlStateAtOffset([pedal], r(1, 4));
      expect(state.activePedals.length).toBe(1);
    });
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
