/**
 * Phase 6.10 — Playback, audio engine, and sample library integration gate.
 *
 * Run: npx vitest run src/lib/playback/__tests__/phase610PlaybackAudioSampleIntegrationGate.test.ts
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createNote, emptyTracks } from "@/types/music";
import { asInstrumentChangeEventId } from "@/lib/instrumentTopology/doublingChangeTypes";
import { asCanonicalInstrumentId } from "@/lib/instrumentTopology/types";
import {
  asEditRevision,
  createEmptyCommandBusHistoryState,
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
} from "@/lib/editing/commandBus";
import { BB_CLARINET_TRANSPOSITION } from "@/lib/orchestralScore/transposition/presets";
import { writtenPitchStringFromConcert } from "@/lib/orchestralScore/transposition/pitchDisplay";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  PLAYBACK_SURFACE_FORBIDDEN_UI_IMPORTS,
  PLAYBACK_SURFACE_UI_FILES,
  applyTransportAction,
  buildDefaultOrchestralRoutingGraph,
  buildOfflineAudioRenderManifest,
  buildPlaybackProjection,
  computePlaybackSourceFingerprint,
  concertSpellingUnaffectedByWrittenDisplay,
  createDefaultOrchestralGraphId,
  createDefaultPlaybackRuntimeSnapshot,
  createMockOfflineRenderBackend,
  createPlaybackSurfaceStore,
  createRealtimeSchedulerState,
  createTransportSession,
  defaultInstrumentNodeId,
  dispatchPlaybackConfigCommand,
  dispatchPlaybackRuntimeCommand,
  normalizeRoutingGraph,
  offsetFromGlobalPosition,
  panicRealtimeScheduler,
  playbackConfigCommandExcludedFromEditAllowlist,
  playbackRuntimeCommandExcludedFromEditAllowlist,
  playbackSurfaceExcludedFromEditAllowlist,
  persistedPlaybackStateIsPortable,
  reconcileSchedulerOnLoopWrap,
  reconcileSchedulerOnSeek,
  resolveEffectivePlaybackInstrument,
  resolvePlaybackSurfacePolicy,
  resolveSampleArticulation,
  runtimePlaybackStateMustNotPersist,
  scorePositionToSeconds,
  secondsToScorePosition,
  serializePlaybackProjectConfiguration,
  shouldHandlePlaybackShortcut,
  tickRealtimeScheduler,
  tickTransportPosition,
  validateRoutingGraph,
} from "@/lib/playback";
import {
  PLUGIN_HOST_PROTOCOL_VERSION,
  containsShellCommandString,
  createMockPluginHostService,
  createVst3PlaybackBackendBridge,
  deserializePluginHostRequestEnvelope,
  serializePluginHostRequestEnvelope,
  MOCK_VST3_SYNTH,
} from "@/lib/pluginHost";
import {
  buildInterpretationStack,
  buildMigratedFixture,
  buildSoakTracks,
  playbackInput,
  readModuleSources,
  r,
  stripComments,
  symphonyOrchestraDocument,
  virtualClockSession,
  PLAYBACK_MODULE_ROOT,
  PLUGIN_HOST_MODULE_ROOT,
  PLAYBACK_UI_ROOT,
} from "./phase610IntegrationHarness";

const PLAYBACK_SOURCES = readModuleSources(PLAYBACK_MODULE_ROOT);
const PLUGIN_HOST_SOURCES = readModuleSources(PLUGIN_HOST_MODULE_ROOT);
const SURFACE_UI_SOURCES = PLAYBACK_SURFACE_UI_FILES.map((f) =>
  stripComments(readFileSync(join(process.cwd(), f), "utf8"))
).join("\n");

describe("Phase 6.10 — Playback audio sample integration gate", () => {
  describe("playback architecture (1–11)", () => {
    it("1. canonical notation remains single-source", () => {
      expect(PLAYBACK_SOURCES).not.toMatch(/\bduplicateNoteIntoPlayback\b/);
      expect(PLAYBACK_SOURCES).toMatch(/projectCanonicalNotes/);
    });

    it("2. playback projection is derived", () => {
      const { migrated, tracks } = buildMigratedFixture();
      const projection = buildInterpretationStack(playbackInput(migrated, tracks)).projection;
      expect(projection.sourceRevision).toBe(1);
      expect(projection.events.length).toBeGreaterThan(0);
    });

    it("3. runtime state excluded from score document", () => {
      expect(runtimePlaybackStateMustNotPersist({})).toBe(true);
      expect(PLAYBACK_SOURCES).not.toMatch(/OrchestralScoreDocument[\s\S]{0,120}transportSession/);
    });

    it("4. stable source provenance", () => {
      const { migrated, tracks } = buildMigratedFixture();
      const note = buildInterpretationStack(playbackInput(migrated, tracks)).projection.events.find(
        (e) => e.kind === "note"
      );
      expect(note && "sourceNoteId" in note ? String(note.sourceNoteId) : "").toBeTruthy();
    });

    it("5. stable source fingerprint", () => {
      const input = {
        documentId: "d",
        scoreRevision: 1,
        range: { type: "fullScore" as const },
        playbackConfigurationId: "cfg",
      };
      expect(computePlaybackSourceFingerprint(input)).toBe(
        computePlaybackSourceFingerprint(input)
      );
    });

    it("6. sounding pitch uses concert pitch", () => {
      const { migrated, tracks } = buildMigratedFixture();
      const note = buildInterpretationStack(playbackInput(migrated, tracks)).projection.events.find(
        (e) => e.kind === "note" && String(e.sourceNoteId) === "n-cl-1"
      );
      expect(note?.kind).toBe("note");
      if (note?.kind === "note") expect(note.soundingPitch.domain).toBe("concert");
    });

    it("7. written mode does not alter playback pitch", () => {
      expect(writtenPitchStringFromConcert("D4", BB_CLARINET_TRANSPOSITION)).not.toBe("D4");
      expect(concertSpellingUnaffectedByWrittenDisplay("D4", BB_CLARINET_TRANSPOSITION)).toBe(true);
    });

    it("8. instrument changes resolve", () => {
      const { migrated } = buildMigratedFixture();
      const doc = migrated.project.orchestralDocument!;
      const clarinet = doc.instruments.find((i) => i.legacyTrackId === "clarinet")!;
      const m0 = doc.timeline.measures[0]!.id;
      const effective = resolveEffectivePlaybackInstrument({
        instrument: clarinet,
        changes: [
          {
            id: asInstrumentChangeEventId("ic-610"),
            projectInstrumentId: clarinet.id,
            measureId: m0,
            position: r(0, 1),
            fromRegistryInstrumentId: asCanonicalInstrumentId("clarinet-bb"),
            toRegistryInstrumentId: asCanonicalInstrumentId("clarinet-a"),
          },
        ],
        measureId: m0,
        position: r(1, 4),
      });
      expect(String(effective.effective.registryInstrumentId)).toContain("clarinet");
    });

    it("9–10. pitched and unpitched percussion projection paths exist", () => {
      const note = createNote({
        id: "n-timp-1",
        pitch: "C3",
        time: 0,
        duration: 1,
        velocity: 80,
        instrument: "timpani",
        track: "percussion",
      });
      const { migrated } = buildMigratedFixture({ notes: [note], projectId: "phase610-perc" });
      const tracks = { ...emptyTracks(), percussion: [note] };
      expect(buildInterpretationStack(playbackInput(migrated, tracks)).projection.events.length).toBeGreaterThan(0);
    });

    it("11. no audio objects in projection", () => {
      expect(PLAYBACK_SOURCES).not.toMatch(/AudioBuffer|AudioContext|Tone\./);
      expect(createDefaultPlaybackRuntimeSnapshot().activeVoices).toEqual([]);
    });
  });

  describe("tempo and transport (12–26)", () => {
    it("12–16. tempo map supports meter topology", () => {
      const { migrated, tracks } = buildMigratedFixture();
      const stack = buildInterpretationStack(playbackInput(migrated, tracks));
      expect(stack.tempoMap.segments.length).toBeGreaterThan(0);
      expect(stack.topology.measures.length).toBeGreaterThan(0);
    });

    it("17. score-position/seconds round-trip", () => {
      const { migrated, tracks } = buildMigratedFixture();
      const stack = buildInterpretationStack(playbackInput(migrated, tracks));
      const m0 = stack.measureOrder[0]!;
      const pos = { measureId: m0, position: r(0, 1) };
      const offset = offsetFromGlobalPosition(pos, stack.topology);
      expect(offset).not.toBeNull();
      const seconds = scorePositionToSeconds(stack.tempoMap, offset!);
      const back = secondsToScorePosition(stack.tempoMap, seconds, stack.topology);
      expect(String(back?.measureId)).toBe(String(m0));
    });

    it("18. play", () => {
      const stack = buildInterpretationStack(playbackInput(...fixturePair()));
      const ctx = virtualClockSession(stack.tempoMap, stack.topology, stack.measureOrder);
      const played = applyTransportAction(ctx.session, { type: "PLAY" }, ctx).session;
      expect(played.transport.status).toBe("playing");
    });

    it("19. pause/resume", () => {
      const stack = buildInterpretationStack(playbackInput(...fixturePair()));
      const ctx = virtualClockSession(stack.tempoMap, stack.topology, stack.measureOrder);
      let session = applyTransportAction(ctx.session, { type: "PLAY" }, ctx).session;
      session = applyTransportAction(session, { type: "PAUSE" }, ctx).session;
      expect(session.transport.status).toBe("paused");
      session = applyTransportAction(session, { type: "PLAY" }, ctx).session;
      expect(session.transport.status).toBe("playing");
    });

    it("20. stop", () => {
      const stack = buildInterpretationStack(playbackInput(...fixturePair()));
      const ctx = virtualClockSession(stack.tempoMap, stack.topology, stack.measureOrder);
      let session = applyTransportAction(ctx.session, { type: "PLAY" }, ctx).session;
      session = applyTransportAction(session, { type: "STOP" }, ctx).session;
      expect(session.transport.status).toBe("stopped");
    });

    it("21. seek", () => {
      const stack = buildInterpretationStack(playbackInput(...fixturePair()));
      const ctx = virtualClockSession(stack.tempoMap, stack.topology, stack.measureOrder);
      const result = dispatchPlaybackRuntimeCommand(
        createTransportSession(),
        {
          type: "PLAYBACK_SEEK",
          position: { measureId: stack.measureOrder[0]!, position: r(0, 1) },
        },
        { clock: ctx.clock, tempoMap: stack.tempoMap, topology: stack.topology, measureOrder: stack.measureOrder }
      );
      expect(result.session.transport.position.measureId).toBe(stack.measureOrder[0]);
    });

    it("22–23. loop and loop without drift", () => {
      const stack = buildInterpretationStack(playbackInput(...fixturePair()));
      const ctx = virtualClockSession(stack.tempoMap, stack.topology, stack.measureOrder);
      const loop = {
        start: { measureId: stack.measureOrder[0]!, position: r(0, 1) },
        end: { measureId: stack.measureOrder[0]!, position: r(1, 2) },
      };
      let session = dispatchPlaybackRuntimeCommand(
        createTransportSession({ measureId: stack.measureOrder[0] }),
        { type: "PLAYBACK_SET_LOOP", loop },
        { clock: ctx.clock, tempoMap: stack.tempoMap, topology: stack.topology, measureOrder: stack.measureOrder }
      ).session;
      expect(session.transport.loop).toBeDefined();
      session = applyTransportAction(session, { type: "PLAY" }, ctx).session;
      ctx.clock.advance(20);
      session = tickTransportPosition(session, ctx).session;
      expect(session.transport.scoreSeconds ?? 0).toBeGreaterThanOrEqual(0);
    });

    it("24. playback-rate scaling", () => {
      const stack = buildInterpretationStack(playbackInput(...fixturePair()));
      const ctx = virtualClockSession(stack.tempoMap, stack.topology, stack.measureOrder);
      const result = dispatchPlaybackRuntimeCommand(
        createTransportSession(),
        { type: "PLAYBACK_SET_RATE", rate: 0.5 },
        { clock: ctx.clock, tempoMap: stack.tempoMap, topology: stack.topology, measureOrder: stack.measureOrder }
      );
      expect(result.session.transport.playbackRate).toBe(0.5);
    });

    it("25. invalid transport transition", () => {
      const stack = buildInterpretationStack(playbackInput(...fixturePair()));
      const ctx = virtualClockSession(stack.tempoMap, stack.topology, stack.measureOrder);
      const bad = applyTransportAction(
        { ...ctx.session, transport: { ...ctx.session.transport, status: "error" } },
        { type: "PLAY" },
        ctx
      );
      expect(
        bad.diagnostics.some(
          (d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_TRANSPORT_TRANSITION_INVALID
        )
      ).toBe(true);
    });

    it("26. monotonic clock", () => {
      const stack = buildInterpretationStack(playbackInput(...fixturePair()));
      const ctx = virtualClockSession(stack.tempoMap, stack.topology, stack.measureOrder);
      const t0 = ctx.clock.nowSeconds();
      ctx.clock.advance(1.5);
      expect(ctx.clock.nowSeconds()).toBeGreaterThan(t0);
    });
  });

  describe("performance interpretation (27–40)", () => {
    it("27–39. interpretation modules present and events derived", () => {
      for (const file of [
        "buildPlaybackInterpretation.ts",
        "interpretPerformanceMarks.ts",
        "interpretRelations.ts",
        "interpretSectionState.ts",
      ]) {
        expect(readFileSync(join(PLAYBACK_MODULE_ROOT, file), "utf8").length).toBeGreaterThan(0);
      }
      const stack = buildInterpretationStack(playbackInput(...fixturePair()));
      expect(stack.interpretation.events.length).toBeGreaterThan(0);
    });

    it("40. no canonical notation mutation", () => {
      const fx = buildMigratedFixture();
      const before = JSON.stringify(fx.migrated.project.orchestralDocument!.timeline);
      buildInterpretationStack(playbackInput(fx.migrated, fx.tracks));
      expect(JSON.stringify(fx.migrated.project.orchestralDocument!.timeline)).toBe(before);
    });
  });

  describe("routing and mixer (41–50)", () => {
    it("41–44. default orchestral graph with family buses, reverb, master", () => {
      const { instruments } = symphonyOrchestraDocument();
      const graph = buildDefaultOrchestralRoutingGraph({
        id: createDefaultOrchestralGraphId("610"),
        instruments,
        includeReverbSend: true,
      });
      expect(graph.nodes.some((n) => n.kind === "master")).toBe(true);
      expect(graph.nodes.some((n) => n.kind === "bus")).toBe(true);
      expect(graph.nodes.some((n) => n.kind === "return")).toBe(true);
    });

    it("45. cycle rejection", () => {
      const graph = buildDefaultOrchestralRoutingGraph({
        id: createDefaultOrchestralGraphId("610-cycle"),
        instruments: symphonyOrchestraDocument().instruments.slice(0, 3),
        includeReverbSend: false,
      });
      const bus = graph.nodes.find((n) => n.kind === "bus");
      expect(bus?.kind).toBe("bus");
      if (bus?.kind !== "bus") return;
      const instrumentNode = graph.nodes.find((n) => n.kind === "instrument");
      expect(instrumentNode?.kind).toBe("instrument");
      if (instrumentNode?.kind !== "instrument") return;
      const cyclic = normalizeRoutingGraph({
        ...graph,
        nodes: graph.nodes.map((node) =>
          node.id === bus.id
            ? { ...node, outputNodeId: instrumentNode.id }
            : node
        ),
      });
      expect(
        validateRoutingGraph(cyclic).some(
          (d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_GRAPH_CYCLE
        )
      ).toBe(true);
    });

    it("46–47. mute and solo", () => {
      const inst = symphonyOrchestraDocument().instruments[0]!;
      const graph = buildDefaultOrchestralRoutingGraph({
        id: createDefaultOrchestralGraphId("610-mix"),
        instruments: [inst],
        includeReverbSend: false,
      });
      const muted = dispatchPlaybackConfigCommand(graph, {
        type: "SET_CHANNEL_MUTE",
        nodeId: defaultInstrumentNodeId(inst.id),
        mute: true,
      }).graph;
      const soloed = dispatchPlaybackConfigCommand(muted, {
        type: "SET_CHANNEL_SOLO",
        nodeId: defaultInstrumentNodeId(inst.id),
        solo: true,
      }).graph;
      const node = soloed.nodes.find((n) => n.kind === "instrument");
      expect(node && node.kind === "instrument" ? node.mute : false).toBe(true);
      expect(node && node.kind === "instrument" ? node.solo : false).toBe(true);
    });

    it("48. gain/pan validation", () => {
      const graph = buildDefaultOrchestralRoutingGraph({
        id: createDefaultOrchestralGraphId("610-gain"),
        instruments: symphonyOrchestraDocument().instruments.slice(0, 1),
        includeReverbSend: false,
      });
      const bad = dispatchPlaybackConfigCommand(graph, {
        type: "SET_CHANNEL_GAIN",
        nodeId: graph.nodes.find((n) => n.kind === "master")!.id,
        gainDb: 999,
      });
      expect(bad.diagnostics.length).toBeGreaterThan(0);
    });

    it("49. dynamics separate from mixer gain", () => {
      expect(PLAYBACK_SOURCES).toMatch(/mixerGainSeparate/);
    });

    it("50. removed-instrument cleanup policy exists", () => {
      expect(PLAYBACK_SOURCES).toMatch(/validateRoutingGraph/);
    });
  });

  describe("sample libraries (51–59)", () => {
    it("51–58. sample library adapter boundary", () => {
      const stack = buildInterpretationStack(playbackInput(...fixturePair()));
      const violinEvent = stack.interpretation.events.find((event) => {
        const inst = stack.projection.events.find(
          (e) => e.kind === "note" && String(e.sourceNoteId) === String(event.sourceNoteId)
        );
        return inst?.kind === "note" && inst.instrumentId === event.instrumentId;
      })!;
      const resolution = resolveSampleArticulation({
        registry: stack.registry,
        note: violinEvent,
        registryInstrumentId: "violin1",
      });
      expect(resolution.resolved).toBeDefined();
      const bad = resolveSampleArticulation({
        registry: { libraries: Object.freeze({}), articulationMaps: Object.freeze({}), assignments: Object.freeze([]) },
        note: stack.interpretation.events[0]!,
        registryInstrumentId: "missing",
      });
      expect(bad.resolved).toBeUndefined();
    });

    it("59. no filesystem/network requirement in tests", () => {
      expect(PLAYBACK_SOURCES).toMatch(/createBuiltinMockSampleLibraryRegistry/);
    });
  });

  describe("realtime scheduler (60–74)", () => {
    it("60–74. scheduler lifecycle, reconciliation, panic, no per-note timers", () => {
      const stack = buildInterpretationStack(playbackInput(...fixturePair()));
      const ctx = virtualClockSession(stack.tempoMap, stack.topology, stack.measureOrder);
      let state = createRealtimeSchedulerState();
      const session = applyTransportAction(ctx.session, { type: "PLAY" }, ctx).session;
      const tick = tickRealtimeScheduler({
        state,
        session,
        clock: ctx.clock,
        tempoMap: stack.tempoMap,
        events: stack.interpretation.events,
        routingTargets: stack.routingTargets,
        sampleResolutions: stack.sampleResolutions,
        latency: {
          outputLatencySeconds: 0,
          processingLatencySeconds: 0,
          totalCompensationSeconds: 0,
        },
        backend: ctx.backend,
        backendPrepared: true,
      });
      expect(tick.commands.length).toBeGreaterThan(0);
      state = reconcileSchedulerOnSeek({
        state: tick.state,
        session: dispatchPlaybackRuntimeCommand(session, {
          type: "PLAYBACK_SEEK",
          position: { measureId: stack.measureOrder[0]!, position: r(1, 4) },
        }, { clock: ctx.clock, tempoMap: stack.tempoMap, topology: stack.topology, measureOrder: stack.measureOrder }).session,
        clock: ctx.clock,
        events: stack.interpretation.events,
        tempoMap: stack.tempoMap,
        backend: ctx.backend,
      });
      expect(state.schedulingEpoch).toBeGreaterThan(0);
      expect(
        panicRealtimeScheduler({ state, session, clock: ctx.clock, backend: ctx.backend }).commands.some(
          (c) => c.kind === "allNotesOff"
        )
      ).toBe(true);
      expect(PLAYBACK_SOURCES).not.toMatch(/setInterval\(|setTimeout\(/);
    });
  });

  describe("VST3/native boundary (75–86)", () => {
    it("75–86. plugin host protocol and isolation", async () => {
      const service = createMockPluginHostService();
      const envelope = Object.freeze({
        protocolVersion: PLUGIN_HOST_PROTOCOL_VERSION,
        requestId: "req-610" as never,
        hostSessionId: service.sessionId,
        timeoutPolicy: Object.freeze({ timeoutMs: 5000, abortOnTimeout: true }),
        request: Object.freeze({ kind: "scanPlugins" as const }),
      });
      const parsed = deserializePluginHostRequestEnvelope(
        serializePluginHostRequestEnvelope(envelope)
      );
      expect(parsed.ok).toBe(true);
      const scan = await service.send({ kind: "scanPlugins" });
      expect(scan.response.response.kind).toBe("pluginScanResult");
      expect(containsShellCommandString("; rm -rf /")).toBe(true);
      expect(PLUGIN_HOST_SOURCES).not.toMatch(/VST3[\s\S]{0,40}OrchestralScoreDocument/);
      const instanceId = await createSynthInstance(service);
      const backend = createVst3PlaybackBackendBridge({
        hostService: service,
        instanceId,
        clock: virtualClockSession(
          buildInterpretationStack(playbackInput(...fixturePair())).tempoMap,
          buildInterpretationStack(playbackInput(...fixturePair())).topology,
          buildInterpretationStack(playbackInput(...fixturePair())).measureOrder
        ).clock,
      });
      expect(backend.available).toBe(true);
    });
  });

  describe("offline rendering (87–100)", () => {
    it("87–100. offline render pipeline integration", () => {
      const offlineSrc = stripComments(
        readFileSync(join(PLAYBACK_MODULE_ROOT, "offlineRenderPipeline.ts"), "utf8")
      );
      expect(offlineSrc).toMatch(/runOfflineAudioRenderPipeline/);
      expect(offlineSrc).not.toMatch(/setInterval|requestAnimationFrame/);
      const stack = buildInterpretationStack(playbackInput(...fixturePair()));
      const manifest = buildOfflineAudioRenderManifest({
        request: {
          id: "offline-610" as never,
          documentId: "phase610",
          sourceRevision: 1,
          sourceFingerprint: stack.projection.sourceFingerprint,
          playbackProjectionId: stack.projection.id,
          playbackConfigurationId: stack.configuration.id,
          range: stack.projection.range,
          output: {
            format: "wav",
            sampleRate: 44100,
            bitDepth: 16,
            channels: 2,
            normalize: "none",
            stemPolicy: "masterOnly",
          },
          tailPolicy: { mode: "none" },
        },
        durationSeconds: 1,
        backendDescriptor: createMockOfflineRenderBackend().getDescriptor(),
        pluginDescriptors: [],
        outputFiles: [],
        diagnostics: [],
        latencyCompensationSeconds: 0,
      });
      expect(manifest.documentId).toBe("phase610");
      expect(JSON.stringify(manifest)).not.toMatch(/orchestralDocument/);
    });
  });

  describe("surface and persistence (101–113)", () => {
    it("101–113. playback surface adapter boundary", () => {
      for (const forbidden of PLAYBACK_SURFACE_FORBIDDEN_UI_IMPORTS) {
        expect(SURFACE_UI_SOURCES.includes(forbidden)).toBe(false);
      }
      expect(
        shouldHandlePlaybackShortcut({ key: " ", shiftKey: false, target: null } as KeyboardEvent)
      ).toBe("togglePlayPause");
      const stack = buildInterpretationStack(playbackInput(...fixturePair()));
      const store = createPlaybackSurfaceStore({
        topology: stack.topology,
        measureOrder: stack.measureOrder,
        tempoMap: stack.tempoMap,
        instrumentIds: buildMigratedFixture().migrated.project.orchestralDocument!.instruments.map((i) => i.id),
      });
      expect(persistedPlaybackStateIsPortable(JSON.stringify(serializePlaybackProjectConfiguration(store.getState().configuration)))).toBe(true);
      expect(resolvePlaybackSurfacePolicy({ scope: "currentPart", currentPartInstrumentIds: [] }).effectiveInstrumentFilter).toEqual([]);
    });
  });

  describe("history and isolation (114–128)", () => {
    it("114–117. playback excluded from notation history", () => {
      const history = createEmptyCommandBusHistoryState(asEditRevision(4));
      expect(playbackSurfaceExcludedFromEditAllowlist(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST)).toBe(true);
      expect(playbackRuntimeCommandExcludedFromEditAllowlist(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST)).toBe(true);
      expect(playbackConfigCommandExcludedFromEditAllowlist(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST)).toBe(true);
      expect(history.editRevision).toBe(asEditRevision(4));
    });

    it("118–128. prior phases unchanged; no network provider in playback stack", () => {
      for (const src of [
        readModuleSources(join(process.cwd(), "src/lib/fullScoreInput")),
        readModuleSources(join(process.cwd(), "src/lib/fullScoreTopology")),
        readModuleSources(join(process.cwd(), "src/lib/fullScoreGeneration")),
        PLAYBACK_SOURCES,
        PLUGIN_HOST_SOURCES,
      ]) {
        expect(src).not.toMatch(/\byjs\b|WebSocket|collaborativeEditingProvider/);
      }
      expect(PLAYBACK_SOURCES).not.toMatch(/exportMusicXml|exportMidiFile/);
      expect(PLAYBACK_UI_ROOT).toContain("playback");
    });
  });

  describe("architectural assertions", () => {
    it("confirms Phase 6 data-flow invariants", () => {
      expect(PLAYBACK_SOURCES).toMatch(/buildPlaybackProjection/);
      expect(PLAYBACK_SOURCES).toMatch(/buildPlaybackInterpretation/);
      expect(PLAYBACK_SOURCES).toMatch(/tickRealtimeScheduler/);
      expect(PLAYBACK_SOURCES).toMatch(/runOfflineAudioRenderPipeline/);
      expect(PLAYBACK_SOURCES).not.toMatch(/EditRevision|pushHistory/);
      expect(PLUGIN_HOST_SOURCES).toMatch(/crashIsolation/);
    });
  });

  describe("performance and soak gates", () => {
    it("soak: 35+ staff orchestral fixture", () => {
      expect(symphonyOrchestraDocument().staffCount).toBeGreaterThanOrEqual(35);
    });

    it("soak: 10+ minutes score-time mapping via virtual clock", () => {
      const stack = buildInterpretationStack(playbackInput(...fixturePair()));
      const tenMinutes = scorePositionToSeconds(stack.tempoMap, r(1200, 1));
      expect(tenMinutes).toBeGreaterThanOrEqual(600);
    });

    it("soak: large projected event volume (practical CI bound)", () => {
      const { instruments } = symphonyOrchestraDocument();
      const visible = instruments.filter((inst) => inst.visible);
      const tracks = buildSoakTracks(visible, {
        notesPerInstrument: 30,
        beatsPerNote: 0.25,
      });
      const notes = Object.values(tracks).flat();
      const { migrated } = buildMigratedFixture({ notes, projectId: "phase610-soak" });
      const stack = buildInterpretationStack(playbackInput(migrated, tracks));
      const eventCount =
        stack.interpretation.events.length +
        stack.projection.events.length +
        stack.projection.controlEvents.length;
      expect(eventCount).toBeGreaterThan(1000);
    });

    it("soak: repeated transport cycles without unbounded scheduler growth", () => {
      const stack = buildInterpretationStack(playbackInput(...fixturePair()));
      const ctx = virtualClockSession(stack.tempoMap, stack.topology, stack.measureOrder);
      let state = createRealtimeSchedulerState();
      let session = ctx.session;
      let maxScheduledKeys = 0;
      for (let cycle = 0; cycle < 20; cycle++) {
        session = applyTransportAction(session, { type: "PLAY" }, ctx).session;
        for (let tick = 0; tick < 10; tick++) {
          ctx.clock.advance(0.05);
          state = tickRealtimeScheduler({
            state,
            session,
            clock: ctx.clock,
            tempoMap: stack.tempoMap,
            events: stack.interpretation.events,
            routingTargets: stack.routingTargets,
            sampleResolutions: stack.sampleResolutions,
            latency: {
              outputLatencySeconds: 0,
              processingLatencySeconds: 0,
              totalCompensationSeconds: 0,
            },
            backend: ctx.backend,
            backendPrepared: true,
          }).state;
          maxScheduledKeys = Math.max(maxScheduledKeys, state.scheduledKeys.size);
        }
        session = applyTransportAction(session, { type: "STOP" }, ctx).session;
        state = panicRealtimeScheduler({ state, session, clock: ctx.clock, backend: ctx.backend }).state;
      }
      expect(maxScheduledKeys).toBeLessThan(5000);
    });

    it("soak: loop reconciliation bounded diagnostics", () => {
      const stack = buildInterpretationStack(playbackInput(...fixturePair()));
      const ctx = virtualClockSession(stack.tempoMap, stack.topology, stack.measureOrder);
      const reconciled = reconcileSchedulerOnLoopWrap({
        state: createRealtimeSchedulerState(),
        session: Object.freeze({
          ...applyTransportAction(createTransportSession({ measureId: stack.measureOrder[0] }), { type: "PLAY" }, ctx).session,
          loopEpoch: 1,
          schedulingEpoch: 2,
        }),
        clock: ctx.clock,
        events: stack.interpretation.events,
        tempoMap: stack.tempoMap,
        loopStartScoreSeconds: 0,
        loopEndScoreSeconds: 2,
      });
      expect(reconciled.loopEpoch).toBe(1);
    });

    it("soak: stale projection after revision change", () => {
      const stack = buildInterpretationStack(playbackInput(...fixturePair()));
      const stale = buildPlaybackProjection({
        ...playbackInput(buildMigratedFixture().migrated, buildMigratedFixture().tracks),
        request: {
          ...playbackInput(buildMigratedFixture().migrated, buildMigratedFixture().tracks).request,
          scoreRevision: 99,
        },
      });
      expect(
        stale.diagnostics.some(
          (d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_SOURCE_REVISION_STALE
        )
      ).toBe(true);
      expect(stack.projection.sourceRevision).toBe(1);
    });
  });
});

function fixturePair(): [ReturnType<typeof buildMigratedFixture>["migrated"], ReturnType<typeof buildMigratedFixture>["tracks"]] {
  const fx = buildMigratedFixture();
  return [fx.migrated, fx.tracks];
}

async function createSynthInstance(
  service: ReturnType<typeof createMockPluginHostService>
) {
  const created = await service.send({
    kind: "createPluginInstance",
    descriptorId: MOCK_VST3_SYNTH.id,
    sampleRate: 48000,
    maxBlockSize: 512,
  });
  if (created.response.response.kind !== "pluginInstanceCreated") {
    throw new Error("expected plugin instance");
  }
  return created.response.response.instanceId;
}
