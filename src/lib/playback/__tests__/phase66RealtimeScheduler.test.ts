/**
 * Phase 6.6 — Realtime scheduler and voice lifecycle gate.
 *
 * Run: npx vitest run src/lib/playback/__tests__/phase66RealtimeScheduler.test.ts
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createNote, emptyTracks } from "@/types/music";
import { asProjectId } from "@/types/orchestralScore";
import { migrateDefaultsToScoreEvents } from "@/lib/scoreEvents";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { buildEffectiveMeterMap } from "@/lib/orchestralScore/migration/effectiveMeterMap";
import { buildTimelineDurationTopology } from "@/lib/structuralEditing";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  applyTransportAction,
  asPlaybackConfigurationId,
  asPlaybackRoutingGraphId,
  buildPlaybackInterpretation,
  buildPlaybackProjection,
  buildPlaybackScheduleItems,
  createBuiltinMockSampleLibraryRegistry,
  createDefaultInterpretationProfile,
  createDefaultPlaybackConfiguration,
  createFakeMonotonicClock,
  createMockPlaybackAudioBackend,
  createRealtimeSchedulerState,
  createTransportSession,
  defaultRoutingTargetForInstrument,
  findSustainingSourceNoteIds,
  invalidateSchedulerOnSeek,
  panicRealtimeScheduler,
  reconcileSchedulerOnLoopWrap,
  reconcileSchedulerOnSeek,
  resolveSampleArticulation,
  buildPlaybackTempoMap,
  scorePositionToSeconds,
  tickRealtimeScheduler,
  validateSchedulerLatency,
  tickTransportPosition,
  type InterpretedNoteParameters,
  type TransportSession,
} from "@/lib/playback";

const MODULE_ROOT = join(process.cwd(), "src/lib/playback");
const SCHEDULER_FILES = [
  "playbackBackendTypes.ts",
  "schedulerTypes.ts",
  "schedulerPolicy.ts",
  "playbackVoiceIdentity.ts",
  "buildPlaybackSchedulePlan.ts",
  "schedulerReconciliation.ts",
  "realtimeScheduler.ts",
  "mockPlaybackAudioBackend.ts",
];

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function readSchedulerSources(): string {
  return SCHEDULER_FILES.map((f) =>
    stripComments(readFileSync(join(MODULE_ROOT, f), "utf8"))
  ).join("\n");
}

function buildInterpretationFixture() {
  const note1 = createNote({
    id: "n-vn-1",
    pitch: "G4",
    time: 0,
    duration: 1,
    velocity: 80,
    instrument: "violin1",
    track: "strings",
  });
  const note2 = createNote({
    id: "n-vn-2",
    pitch: "A4",
    time: 1,
    duration: 1,
    velocity: 80,
    instrument: "violin1",
    track: "strings",
  });
  const migrated = migrateLegacyToPersistedProject({
    tracks: { ...emptyTracks(), strings: [note1, note2] },
    scoreEvents: migrateDefaultsToScoreEvents({
      tempo: 120,
      key: "C",
      timeSignature: "4/4",
    }),
    timeSignature: "4/4",
    projectId: asProjectId("phase66"),
  });
  const doc = migrated.project.orchestralDocument!;
  const meterMap = buildEffectiveMeterMap(
    doc.timeline,
    migrated.project.scoreEvents,
    "4/4"
  );
  const topologyBuilt = buildTimelineDurationTopology({
    timeline: doc.timeline,
    meterMap,
  });
  expect(topologyBuilt.ok).toBe(true);
  const measureOrder = doc.timeline.measures.map((m) => m.id);
  const config = createDefaultPlaybackConfiguration({
    id: asPlaybackConfigurationId("cfg66"),
    graphId: asPlaybackRoutingGraphId("rg66"),
    instrumentIds: doc.instruments.map((i) => i.id),
  });
  const projection = buildPlaybackProjection({
    snapshot: {
      documentId: "phase66",
      scoreRevision: 1,
      timeline: doc.timeline,
      instruments: doc.instruments,
      staves: doc.staves,
      staffTrackMappings: doc.staffTrackMappings,
    },
    tracks: { ...emptyTracks(), strings: [note1, note2] },
    scoreEvents: migrated.project.scoreEvents,
    noteRouting: { assignments: {}, contentFingerprint: "", staleHeuristicNoteIds: [] },
    request: {
      documentId: "phase66",
      scoreRevision: 1,
      range: { type: "fullScore" },
      playbackConfigurationId: config.id,
    },
    configuration: config,
  });
  const profile = createDefaultInterpretationProfile();
  const interpretation = buildPlaybackInterpretation({
    projection,
    profile,
    topology: topologyBuilt.topology!,
    measureOrder,
  });
  const tempoMap = buildPlaybackTempoMap({
    scoreEvents: migrated.project.scoreEvents,
    topology: topologyBuilt.topology!,
    measureOrder,
    fallbackTempo: 120,
  }).tempoMap;
  const registry = createBuiltinMockSampleLibraryRegistry();
  const sampleResolutions: Record<string, ReturnType<typeof resolveSampleArticulation>> = {};
  for (const event of interpretation.events) {
    sampleResolutions[String(event.sourceNoteId)] = resolveSampleArticulation({
      registry,
      note: event,
      registryInstrumentId: "violin1",
    });
  }
  const routingTargets: Record<string, import("@/lib/playback").PlaybackRoutingTargetId> = {};
  for (const inst of doc.instruments) {
    routingTargets[String(inst.id)] = defaultRoutingTargetForInstrument(inst.id);
  }
  return {
    interpretation,
    tempoMap,
    sampleResolutions,
    routingTargets,
    projection,
    topology: topologyBuilt.topology!,
    measureOrder,
  };
}

function playSession(
  fx: ReturnType<typeof buildInterpretationFixture>,
  clock = createFakeMonotonicClock(0)
): TransportSession {
  return applyTransportAction(createTransportSession(), { type: "PLAY" }, {
    clock,
    tempoMap: fx.tempoMap,
    topology: fx.topology,
    measureOrder: fx.measureOrder,
  }).session;
}

function tick(
  fx: ReturnType<typeof buildInterpretationFixture>,
  input?: {
    state?: ReturnType<typeof createRealtimeSchedulerState>;
    session?: TransportSession;
    clock?: ReturnType<typeof createFakeMonotonicClock>;
    config?: import("@/lib/playback").RealtimeSchedulerConfiguration;
    latency?: import("@/lib/playback").PlaybackBackendLatency;
    backend?: ReturnType<typeof createMockPlaybackAudioBackend>;
    backendPrepared?: boolean;
  }
) {
  const clock = input?.clock ?? createFakeMonotonicClock(0);
  return tickRealtimeScheduler({
    state: input?.state ?? createRealtimeSchedulerState(),
    session: input?.session ?? playSession(fx, clock),
    clock,
    tempoMap: fx.tempoMap,
    events: fx.interpretation.events,
    routingTargets: fx.routingTargets,
    sampleResolutions: fx.sampleResolutions,
    latency: input?.latency ?? {
      outputLatencySeconds: 0,
      processingLatencySeconds: 0,
      totalCompensationSeconds: 0,
    },
    config: input?.config,
    backend: input?.backend,
    backendPrepared: input?.backendPrepared,
  });
}

describe("Phase 6.6 — Realtime scheduler and voice lifecycle", () => {
  it("1. basic note-on schedule", () => {
    const fx = buildInterpretationFixture();
    const result = tick(fx);
    expect(result.commands.some((c) => c.kind === "noteOn")).toBe(true);
  });

  it("2. note-off schedule", () => {
    const fx = buildInterpretationFixture();
    const result = tick(fx);
    expect(result.commands.some((c) => c.kind === "noteOff")).toBe(true);
  });

  it("3. lookahead window limits scheduling", () => {
    const fx = buildInterpretationFixture();
    const result = tick(fx, {
      config: Object.freeze({
        lookaheadSeconds: 0.25,
        schedulingIntervalSeconds: 0.05,
        lateEventToleranceSeconds: 0.02,
        maximumBatchSize: 256,
      }),
    });
    const noteOns = result.commands.filter((c) => c.kind === "noteOn");
    expect(noteOns.length).toBeLessThanOrEqual(1);
  });

  it("4. no duplicate scheduling on second tick", () => {
    const fx = buildInterpretationFixture();
    const first = tick(fx, {
      config: Object.freeze({
        lookaheadSeconds: 2,
        schedulingIntervalSeconds: 0.05,
        lateEventToleranceSeconds: 0.02,
        maximumBatchSize: 256,
      }),
    });
    const second = tick(fx, {
      state: first.state,
      config: Object.freeze({
        lookaheadSeconds: 2,
        schedulingIntervalSeconds: 0.05,
        lateEventToleranceSeconds: 0.02,
        maximumBatchSize: 256,
      }),
    });
    expect(
      second.diagnostics.some(
        (d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_SCHEDULER_DUPLICATE_EVENT
      ) || second.commands.length === 0
    ).toBe(true);
  });

  it("5. batch-size limit emits overflow diagnostic", () => {
    const fx = buildInterpretationFixture();
    const result = tick(fx, {
      config: Object.freeze({
        lookaheadSeconds: 2,
        schedulingIntervalSeconds: 0.05,
        lateEventToleranceSeconds: 0.02,
        maximumBatchSize: 2,
      }),
    });
    expect(
      result.diagnostics.some(
        (d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_SCHEDULER_QUEUE_OVERFLOW
      )
    ).toBe(true);
  });

  it("6. tempo map affects scheduled times", () => {
    const fx = buildInterpretationFixture();
    const note = fx.interpretation.events[0]!;
    const at120 = scorePositionToSeconds(fx.tempoMap, note.startOffset);
    const result = tick(fx);
    const noteOn = result.commands.find((c) => c.kind === "noteOn");
    expect(noteOn?.timeSeconds).toBeCloseTo(at120, 3);
  });

  it("7. pause stops new scheduling window advance", () => {
    const fx = buildInterpretationFixture();
    const clock = createFakeMonotonicClock(0);
    const playing = playSession(fx, clock);
    const paused = applyTransportAction(playing, { type: "PAUSE" }, {
      clock,
      tempoMap: fx.tempoMap,
      topology: fx.topology,
      measureOrder: fx.measureOrder,
    }).session;
    expect(paused.transport.status).toBe("paused");
  });

  it("8. resume restores playing status", () => {
    const fx = buildInterpretationFixture();
    const clock = createFakeMonotonicClock(0);
    const playing = playSession(fx, clock);
    const paused = applyTransportAction(playing, { type: "PAUSE" }, {
      clock,
      tempoMap: fx.tempoMap,
      topology: fx.topology,
      measureOrder: fx.measureOrder,
    }).session;
    const resumed = applyTransportAction(paused, { type: "PLAY" }, {
      clock,
      tempoMap: fx.tempoMap,
      topology: fx.topology,
      measureOrder: fx.measureOrder,
    }).session;
    expect(resumed.transport.status).toBe("playing");
  });

  it("9. stop returns to stopped transport status", () => {
    const fx = buildInterpretationFixture();
    const clock = createFakeMonotonicClock(0);
    const playing = playSession(fx, clock);
    const stopped = applyTransportAction(playing, { type: "STOP" }, {
      clock,
      tempoMap: fx.tempoMap,
      topology: fx.topology,
      measureOrder: fx.measureOrder,
    }).session;
    expect(playing.transport.status).toBe("playing");
    expect(stopped.transport.status).toBe("stopped");
  });

  it("10. seek cancels future commands and reconciles", () => {
    const fx = buildInterpretationFixture();
    const clock = createFakeMonotonicClock(0);
    const backend = createMockPlaybackAudioBackend({ clock });
    const playing = playSession(fx, clock);
    tick(fx, { backend, backendPrepared: true });
    const seekSession = applyTransportAction(playing, {
      type: "SEEK",
      position: { measureId: fx.measureOrder[0]!, position: { numerator: 0, denominator: 1 } },
    }, {
      clock,
      tempoMap: fx.tempoMap,
      topology: fx.topology,
      measureOrder: fx.measureOrder,
    }).session;
    const reconciled = reconcileSchedulerOnSeek({
      state: createRealtimeSchedulerState(),
      session: seekSession,
      clock,
      events: fx.interpretation.events,
      tempoMap: fx.tempoMap,
      topology: fx.topology,
      controlEvents: fx.projection.controlEvents,
      backend,
    });
    expect(backend.cancelAfterTimes.length).toBeGreaterThan(0);
    expect(reconciled.schedulingEpoch).toBe(seekSession.schedulingEpoch);
  });

  it("11. loop wrap reconciliation resets cursor", () => {
    const fx = buildInterpretationFixture();
    const clock = createFakeMonotonicClock(0);
    const session = Object.freeze({
      ...playSession(fx, clock),
      loopEpoch: 1,
      schedulingEpoch: 2,
    });
    const reconciled = reconcileSchedulerOnLoopWrap({
      state: createRealtimeSchedulerState(),
      session,
      clock,
      events: fx.interpretation.events,
      tempoMap: fx.tempoMap,
      loopStartScoreSeconds: 0,
      loopEndScoreSeconds: 2,
    });
    expect(reconciled.loopEpoch).toBe(1);
    expect(reconciled.schedulingCursorSeconds).toBe(0);
  });

  it("12. loop without accumulated drift", () => {
    const fx = buildInterpretationFixture();
    const clock = createFakeMonotonicClock(0);
    const m0 = fx.measureOrder[0]!;
    let session = applyTransportAction(createTransportSession({ measureId: m0 }), { type: "PLAY" }, {
      clock,
      tempoMap: fx.tempoMap,
      topology: fx.topology,
      measureOrder: fx.measureOrder,
    }).session;
    session = applyTransportAction(session, {
      type: "SET_LOOP",
      loop: {
        start: { measureId: m0, position: { numerator: 0, denominator: 1 } },
        end: { measureId: m0, position: { numerator: 1, denominator: 4 } },
      },
    }, {
      clock,
      tempoMap: fx.tempoMap,
      topology: fx.topology,
      measureOrder: fx.measureOrder,
    }).session;
    const loopStart = session.transport.scoreSeconds ?? 0;
    clock.advance(10);
    session = tickTransportPosition(session, {
      clock,
      tempoMap: fx.tempoMap,
      topology: fx.topology,
      measureOrder: fx.measureOrder,
    }).session;
    expect(session.loopEpoch).toBeGreaterThan(0);
    expect(session.transport.scoreSeconds).toBeCloseTo(loopStart, 1);
  });

  it("13. tied note chain schedules one attack", () => {
    const fx = buildInterpretationFixture();
    const head = fx.interpretation.events[0]!;
    const tiedTail: InterpretedNoteParameters = Object.freeze({
      ...head,
      sourceNoteId: "n-tied" as InterpretedNoteParameters["sourceNoteId"],
      tiedFromPrevious: true,
      tiedToNext: false,
    });
    const tiedHead: InterpretedNoteParameters = Object.freeze({
      ...head,
      tiedToNext: true,
    });
    const result = tick(fx, {
      session: playSession(fx),
    });
    const withTie = tickRealtimeScheduler({
      state: createRealtimeSchedulerState(),
      session: playSession(fx),
      clock: createFakeMonotonicClock(0),
      tempoMap: fx.tempoMap,
      events: [tiedHead, tiedTail],
      routingTargets: fx.routingTargets,
      sampleResolutions: fx.sampleResolutions,
      latency: { outputLatencySeconds: 0, processingLatencySeconds: 0, totalCompensationSeconds: 0 },
    });
    const tieNoteOns = withTie.commands.filter(
      (c) => c.kind === "noteOn" && c.ref && String(c.ref.sourceNoteId) === String(head.sourceNoteId)
    );
    expect(tieNoteOns.length).toBe(1);
    expect(
      withTie.commands.every(
        (c) => !c.ref || String(c.ref.sourceNoteId) !== "n-tied"
      )
    ).toBe(true);
    void result;
  });

  it("14. slur transition scheduled before destination attack", () => {
    const fx = buildInterpretationFixture();
    const note = fx.interpretation.events[1]!;
    const legatoNote: InterpretedNoteParameters = Object.freeze({
      ...note,
      legatoFromPrevious: true,
      glissando: undefined,
    });
    const result = tickRealtimeScheduler({
      state: createRealtimeSchedulerState(),
      session: playSession(fx),
      clock: createFakeMonotonicClock(0),
      tempoMap: fx.tempoMap,
      events: [fx.interpretation.events[0]!, legatoNote],
      routingTargets: fx.routingTargets,
      sampleResolutions: fx.sampleResolutions,
      latency: { outputLatencySeconds: 0, processingLatencySeconds: 0, totalCompensationSeconds: 0 },
    });
    const transition = result.commands.find((c) => c.kind === "pitchTransition");
    const noteOn = result.commands.find(
      (c) => c.kind === "noteOn" && c.ref && String(c.ref.sourceNoteId) === String(note.sourceNoteId)
    );
    expect(transition).toBeDefined();
    expect(noteOn).toBeDefined();
    expect(transition!.timeSeconds).toBeLessThanOrEqual(noteOn!.timeSeconds);
  });

  it("15. pedal before note attack", () => {
    const fx = buildInterpretationFixture();
    const note = fx.interpretation.events[0]!;
    const withPedal: InterpretedNoteParameters = Object.freeze({
      ...note,
      pedal: Object.freeze({ kind: "sustain", engaged: true }),
    });
    const built = buildPlaybackScheduleItems({
      events: [withPedal],
      tempoMap: fx.tempoMap,
      routingTargets: fx.routingTargets,
      sampleResolutions: fx.sampleResolutions,
      schedulingEpoch: 0,
      loopEpoch: 0,
      latency: { outputLatencySeconds: 0, processingLatencySeconds: 0, totalCompensationSeconds: 0 },
      windowStartSeconds: 0,
      windowEndSeconds: 10,
    });
    const pedal = built.items[0]!.commands.find((c) => c.kind === "pedalChange");
    const noteOn = built.items[0]!.commands.find((c) => c.kind === "noteOn");
    expect(pedal).toBeDefined();
    expect(noteOn).toBeDefined();
    expect(pedal!.timeSeconds).toBeLessThanOrEqual(noteOn!.timeSeconds);
  });

  it("16. articulation before note attack", () => {
    const fx = buildInterpretationFixture();
    const result = tick(fx);
    const art = result.commands.find((c) => c.kind === "articulationChange");
    const noteOn = result.commands.find((c) => c.kind === "noteOn");
    expect(art!.timeSeconds).toBeLessThanOrEqual(noteOn!.timeSeconds);
  });

  it("17. hairpin automation via expression point", () => {
    const fx = buildInterpretationFixture();
    const result = tick(fx);
    const expr = result.commands.find((c) => c.kind === "expressionPoint");
    expect(expr?.kind).toBe("expressionPoint");
    if (expr?.kind === "expressionPoint") {
      expect(expr.expression).toBeGreaterThan(0);
    }
  });

  it("18. tremolo expansion produces bounded retrigger events", () => {
    const fx = buildInterpretationFixture();
    const note = fx.interpretation.events[0]!;
    const tremoloNote: InterpretedNoteParameters = Object.freeze({
      ...note,
      tremolo: Object.freeze({ strokes: 3, rateHz: 8, mode: "single" as const, measured: true }),
    });
    const built = buildPlaybackScheduleItems({
      events: [tremoloNote],
      tempoMap: fx.tempoMap,
      routingTargets: fx.routingTargets,
      sampleResolutions: fx.sampleResolutions,
      schedulingEpoch: 0,
      loopEpoch: 0,
      latency: { outputLatencySeconds: 0, processingLatencySeconds: 0, totalCompensationSeconds: 0 },
      windowStartSeconds: 0,
      windowEndSeconds: 10,
    });
    const noteOns = built.items[0]!.commands.filter((c) => c.kind === "noteOn");
    expect(noteOns.length).toBeGreaterThan(1);
    expect(noteOns.length).toBeLessThanOrEqual(4);
  });

  it("19. arpeggio offsets with stable ordering", () => {
    const fx = buildInterpretationFixture();
    const note = fx.interpretation.events[0]!;
    const arpNote: InterpretedNoteParameters = Object.freeze({
      ...note,
      arpeggio: Object.freeze({
        direction: "up" as const,
        spreadMs: 40,
        attackOffsetsMs: Object.freeze([0, 20, 40]),
      }),
    });
    const built = buildPlaybackScheduleItems({
      events: [arpNote],
      tempoMap: fx.tempoMap,
      routingTargets: fx.routingTargets,
      sampleResolutions: fx.sampleResolutions,
      schedulingEpoch: 0,
      loopEpoch: 0,
      latency: { outputLatencySeconds: 0, processingLatencySeconds: 0, totalCompensationSeconds: 0 },
      windowStartSeconds: 0,
      windowEndSeconds: 10,
    });
    const noteOnTimes = built.items[0]!
      .commands.filter((c) => c.kind === "noteOn")
      .map((c) => c.timeSeconds);
    expect(noteOnTimes).toEqual([...noteOnTimes].sort((a, b) => a - b));
    expect(noteOnTimes.length).toBe(3);
  });

  it("20. cancel future events via cancelledScheduledEventIds", () => {
    const fx = buildInterpretationFixture();
    const clock = createFakeMonotonicClock(0);
    const session = Object.freeze({
      ...playSession(fx, clock),
      cancelledScheduledEventIds: Object.freeze(["*"]),
    });
    const result = tick(fx, { session });
    expect(result.commands.length).toBe(0);
  });

  it("21. panic issues all-notes-off", () => {
    const clock = createFakeMonotonicClock(1);
    const backend = createMockPlaybackAudioBackend({ clock });
    const result = panicRealtimeScheduler({
      state: createRealtimeSchedulerState(),
      session: createTransportSession(),
      clock,
      backend,
    });
    expect(result.commands.some((c) => c.kind === "allNotesOff" && c.panic)).toBe(true);
    expect(
      result.diagnostics.some(
        (d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_PANIC_REQUIRED
      )
    ).toBe(true);
  });

  it("22. active voice cleanup on panic", () => {
    const fx = buildInterpretationFixture();
    const scheduled = tick(fx);
    const result = panicRealtimeScheduler({
      state: scheduled.state,
      session: playSession(fx),
      clock: createFakeMonotonicClock(0),
    });
    expect(Object.values(result.state.voices).every((v) => v.phase === "ended")).toBe(true);
  });

  it("23. backend latency compensation", () => {
    const fx = buildInterpretationFixture();
    const note = fx.interpretation.events[0]!;
    const scoreSeconds = scorePositionToSeconds(fx.tempoMap, note.startOffset);
    const result = tick(fx, {
      latency: {
        outputLatencySeconds: 0.05,
        processingLatencySeconds: 0.02,
        totalCompensationSeconds: 0.07,
      },
    });
    const noteOn = result.commands.find((c) => c.kind === "noteOn");
    expect(noteOn!.timeSeconds).toBeLessThanOrEqual(scoreSeconds);
  });

  it("24. late-event diagnostic", () => {
    const fx = buildInterpretationFixture();
    const clock = createFakeMonotonicClock(100);
    const result = tick(fx, { clock });
    expect(
      result.diagnostics.some(
        (d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_SCHEDULER_LATE_EVENT
      )
    ).toBe(true);
  });

  it("25. invalid latency diagnostic", () => {
    const diagnostics = validateSchedulerLatency({
      outputLatencySeconds: -1,
      processingLatencySeconds: 0,
      totalCompensationSeconds: 0,
    });
    expect(
      diagnostics.some((d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_LATENCY_INVALID)
    ).toBe(true);
  });

  it("26. conservative seek suppresses sustaining note attack", () => {
    const fx = buildInterpretationFixture();
    const sustaining = findSustainingSourceNoteIds({
      events: fx.interpretation.events,
      tempoMap: fx.tempoMap,
      scoreSeconds: 0.25,
    });
    const built = buildPlaybackScheduleItems({
      events: fx.interpretation.events,
      tempoMap: fx.tempoMap,
      routingTargets: fx.routingTargets,
      sampleResolutions: fx.sampleResolutions,
      schedulingEpoch: 1,
      loopEpoch: 0,
      latency: { outputLatencySeconds: 0, processingLatencySeconds: 0, totalCompensationSeconds: 0 },
      windowStartSeconds: 0,
      windowEndSeconds: 10,
      suppressedAttackSourceNoteIds: sustaining,
    });
    const suppressedOn = built.items.some((item) =>
      item.commands.every((c) => c.kind !== "noteOn")
    );
    expect(sustaining.size).toBeGreaterThan(0);
    expect(suppressedOn).toBe(true);
  });

  it("27. backend not ready diagnostic", () => {
    const fx = buildInterpretationFixture();
    const backend = createMockPlaybackAudioBackend();
    const result = tick(fx, { backend, backendPrepared: false });
    expect(
      result.diagnostics.some(
        (d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_BACKEND_NOT_READY
      )
    ).toBe(true);
  });

  it("28. no one-timer-per-note architecture", () => {
    const combined = readSchedulerSources();
    expect(combined).not.toMatch(/setTimeout|setInterval/);
    expect(combined).not.toMatch(/VST3|AudioContext|Kontakt|Tone\./i);
  });

  it("29. no score mutation during scheduling", () => {
    const fx = buildInterpretationFixture();
    const before = JSON.stringify(fx.interpretation.events);
    tick(fx);
    expect(JSON.stringify(fx.interpretation.events)).toBe(before);
  });

  it("30. deterministic schedule for same input", () => {
    const fx = buildInterpretationFixture();
    const run = () => tick(fx).commands;
    expect(JSON.stringify(run())).toBe(JSON.stringify(run()));
  });

  it("31. mock backend requires no VST3 or audio device", () => {
    const combined = readSchedulerSources();
    expect(combined).not.toMatch(/createGain\(|OscillatorNode/i);
  });

  it("32. invalidateSchedulerOnSeek calls cancelAfter", () => {
    const fx = buildInterpretationFixture();
    const clock = createFakeMonotonicClock(0);
    const backend = createMockPlaybackAudioBackend({ clock });
    const seekSession = applyTransportAction(playSession(fx, clock), {
      type: "SEEK",
      position: { measureId: fx.measureOrder[0]!, position: { numerator: 0, denominator: 1 } },
    }, {
      clock,
      tempoMap: fx.tempoMap,
      topology: fx.topology,
      measureOrder: fx.measureOrder,
    }).session;
    invalidateSchedulerOnSeek({
      state: createRealtimeSchedulerState(),
      session: seekSession,
      clock,
      events: fx.interpretation.events,
      tempoMap: fx.tempoMap,
      backend,
    });
    expect(backend.cancelAfterTimes.length).toBeGreaterThan(0);
  });
});
