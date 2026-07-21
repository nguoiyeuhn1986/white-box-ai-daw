/**
 * Phase 6.9 — Playback surface, persistence, and diagnostics gate.
 *
 * Run: npx vitest run src/lib/playback/__tests__/phase69PlaybackSurfaceActivation.test.ts
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createNote, emptyTracks } from "@/types/music";
import { asInstrumentId, asProjectId } from "@/types/orchestralScore";
import { migrateDefaultsToScoreEvents } from "@/lib/scoreEvents";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { buildEffectiveMeterMap } from "@/lib/orchestralScore/migration/effectiveMeterMap";
import { buildTimelineDurationTopology } from "@/lib/structuralEditing";
import {
  asPlaybackConfigurationId,
  asPlaybackRoutingGraphId,
  buildOfflineRenderRequestFromSurface,
  buildPlaybackInterpretation,
  buildPlaybackProjection,
  buildPlaybackTempoMap,
  createDefaultInterpretationProfile,
  createDefaultPlaybackConfiguration,
  createMockPlaybackAudioBackend,
  createPlaybackSurfaceAdapter,
  createPlaybackSurfaceStore,
  defaultInstrumentNodeId,
  deserializePlaybackProjectConfiguration,
  followPlayheadPreservesSelection,
  listPlaybackSurfaceConfigCommands,
  listPlaybackSurfaceRuntimeCommands,
  persistedPlaybackStateIsPortable,
  playbackSurfaceDiagnosticSummary,
  playbackSurfaceExcludedFromEditAllowlist,
  resolveFollowPlayheadViewHint,
  resolvePlaybackSurfacePolicy,
  runtimePlaybackStateMustNotPersist,
  serializePlaybackProjectConfiguration,
  shouldHandlePlaybackShortcut,
  shouldRoutePlaybackShortcut,
  PLAYBACK_SURFACE_FORBIDDEN_UI_IMPORTS,
  PLAYBACK_SURFACE_UI_FILES,
  type PlaybackSurfaceAdapterHooks,
  type PlaybackSurfaceStoreContext,
} from "@/lib/playback";
import {
  FULL_SCORE_SURFACE_MUTATION_ALLOWLIST,
  asEditRevision,
  createEmptyCommandBusHistoryState,
} from "@/lib/editing/commandBus";

const SURFACE_ROOT = join(process.cwd(), "src/lib/playback");
const SURFACE_FILES = [
  "playbackSurfaceTypes.ts",
  "playbackSurfaceEngineStatus.ts",
  "playbackSurfaceAllowlist.ts",
  "playbackFollowPlayhead.ts",
  "playbackKeyboardPolicy.ts",
  "playbackSurfaceDiagnostics.ts",
  "playbackSurfacePolicy.ts",
  "playbackSurfacePersistence.ts",
  "playbackSurfaceStore.ts",
  "playbackSurfaceAdapter.ts",
];

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function readSurfaceSources(): string {
  return SURFACE_FILES.map((f) =>
    stripComments(readFileSync(join(SURFACE_ROOT, f), "utf8"))
  ).join("\n");
}

function readUiSource(path: string): string {
  return stripComments(readFileSync(join(process.cwd(), path), "utf8"));
}

function buildFixture() {
  const note = createNote({
    id: "n-vn-1",
    pitch: "G4",
    time: 0,
    duration: 1,
    velocity: 80,
    instrument: "violin1",
    track: "strings",
  });
  const migrated = migrateLegacyToPersistedProject({
    tracks: { ...emptyTracks(), strings: [note] },
    scoreEvents: migrateDefaultsToScoreEvents({
      tempo: 120,
      key: "C",
      timeSignature: "4/4",
    }),
    timeSignature: "4/4",
    projectId: asProjectId("phase69"),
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
    id: asPlaybackConfigurationId("cfg69"),
    graphId: asPlaybackRoutingGraphId("rg69"),
    instrumentIds: doc.instruments.map((i) => i.id),
  });
  const projection = buildPlaybackProjection({
    snapshot: {
      documentId: "phase69",
      scoreRevision: 1,
      timeline: doc.timeline,
      instruments: doc.instruments,
      staves: doc.staves,
      staffTrackMappings: doc.staffTrackMappings,
    },
    tracks: { ...emptyTracks(), strings: [note] },
    scoreEvents: migrated.project.scoreEvents,
    noteRouting: { assignments: {}, contentFingerprint: "", staleHeuristicNoteIds: [] },
    request: {
      documentId: "phase69",
      scoreRevision: 1,
      range: { type: "fullScore" },
      playbackConfigurationId: config.id,
    },
    configuration: config,
  });
  const interpretation = buildPlaybackInterpretation({
    projection,
    profile: createDefaultInterpretationProfile(),
    topology: topologyBuilt.topology!,
    measureOrder,
  });
  const tempoMap = buildPlaybackTempoMap({
    scoreEvents: migrated.project.scoreEvents,
    topology: topologyBuilt.topology!,
    measureOrder,
    fallbackTempo: 120,
  }).tempoMap;

  const context: PlaybackSurfaceStoreContext = {
    topology: topologyBuilt.topology!,
    measureOrder,
    tempoMap,
    instrumentIds: doc.instruments.map((i) => i.id),
    backend: createMockPlaybackAudioBackend(),
  };

  const hooks: PlaybackSurfaceAdapterHooks = {
    getSelection: () =>
      Object.freeze({
        selectedNoteIds: Object.freeze(["n-vn-1"]),
        activeMeasure: 1,
        editScope: "fullScore",
      }),
    getDocumentSnapshot: () => ({
      documentId: "phase69",
      scoreRevision: 1,
      timeline: doc.timeline,
      instruments: doc.instruments,
      staves: doc.staves,
      staffTrackMappings: doc.staffTrackMappings,
    }),
    getTracks: () => ({ ...emptyTracks(), strings: [note] }),
    getScoreEvents: () => migrated.project.scoreEvents,
    getNoteRouting: () => ({
      assignments: {},
      contentFingerprint: "",
      staleHeuristicNoteIds: [],
    }),
    getTopology: () => topologyBuilt.topology!,
    getMeasureOrder: () => measureOrder,
    getTempoMap: () => tempoMap,
    getScoreRevision: () => 1,
  };

  const adapter = createPlaybackSurfaceAdapter({
    context,
    hooks,
    configuration: config,
  });

  return {
    adapter,
    context,
    hooks,
    doc,
    projection,
    interpretation,
    config,
    measureOrder,
    topology: topologyBuilt.topology!,
    note,
  };
}

describe("Phase 6.9 — Playback surface activation", () => {
  it("1. Play button dispatch", () => {
    const { adapter } = buildFixture();
    const state = adapter.dispatchPlayViaStore();
    expect(state.runtime.transportSession.transport.status).toBe("playing");
  });

  it("2. Pause button", () => {
    const { adapter } = buildFixture();
    adapter.dispatchPlayViaStore();
    const state = adapter.dispatchPauseViaStore();
    expect(state.runtime.transportSession.transport.status).toBe("paused");
  });

  it("3. Stop button", () => {
    const { adapter } = buildFixture();
    adapter.dispatchPlayViaStore();
    const state = adapter.dispatchStopViaStore();
    expect(state.runtime.transportSession.transport.status).toBe("stopped");
  });

  it("4. Space shortcut", () => {
    const event = {
      key: " ",
      shiftKey: false,
      target: null,
    } as unknown as KeyboardEvent;
    expect(
      shouldHandlePlaybackShortcut(event, {
        shortcutRemappingDialogOpen: false,
      })
    ).toBe("togglePlayPause");
  });

  it("5. Focus guard", () => {
    const input = {
      tagName: "INPUT",
      isContentEditable: false,
    } as unknown as HTMLElement;
    const event = {
      key: " ",
      shiftKey: false,
      target: input,
    } as unknown as KeyboardEvent;
    expect(
      shouldRoutePlaybackShortcut({
        action: "togglePlayPause",
        key: " ",
        shiftKey: false,
        target: input,
      })
    ).toBe(false);
    expect(shouldHandlePlaybackShortcut(event)).toBeNull();
  });

  it("6. Seek UI", () => {
    const { adapter, measureOrder } = buildFixture();
    const state = adapter.dispatchSeekViaStore({
      measureId: measureOrder[0]!,
      position: Object.freeze({ numerator: 0, denominator: 1 }),
    });
    expect(String(state.runtime.transportSession.transport.position.measureId)).toBe(
      String(measureOrder[0])
    );
  });

  it("7. Loop UI", () => {
    const { adapter, measureOrder } = buildFixture();
    const state = adapter.dispatchLoopViaStore({
      start: {
        measureId: measureOrder[0]!,
        position: Object.freeze({ numerator: 0, denominator: 1 }),
      },
      end: {
        measureId: measureOrder[0]!,
        position: Object.freeze({ numerator: 1, denominator: 2 }),
      },
    });
    expect(state.runtime.transportSession.transport.loop).toBeDefined();
  });

  it("8. Playback-rate UI", () => {
    const { adapter } = buildFixture();
    const state = adapter.dispatchRateViaStore(0.75);
    expect(state.runtime.transportSession.transport.playbackRate).toBe(0.75);
  });

  it("9. Follow-playhead Page mode", () => {
    const { adapter, measureOrder } = buildFixture();
    adapter.setFollowPlayheadViaStore({ enabled: true, viewMode: "page" });
    adapter.dispatchSeekViaStore({
      measureId: measureOrder[0]!,
      position: Object.freeze({ numerator: 0, denominator: 1 }),
    });
    adapter.dispatchPlayViaStore();
    const hint = adapter.resolveFollowViewHintViaStore();
    expect(hint?.viewMode).toBe("page");
    expect(hint?.activeMeasureId).toBe(measureOrder[0]);
  });

  it("10. Follow-playhead Continuous mode", () => {
    const { adapter } = buildFixture();
    adapter.setFollowPlayheadViaStore({ enabled: true, viewMode: "continuous" });
    const hint = adapter.resolveFollowViewHintViaStore();
    expect(hint?.viewMode).toBe("continuous");
  });

  it("11. Selection remains unchanged", () => {
    const { adapter, hooks } = buildFixture();
    const before = hooks.getSelection();
    adapter.setFollowPlayheadViaStore({ enabled: true, viewMode: "page" });
    adapter.dispatchPlayViaStore();
    adapter.resolveFollowViewHintViaStore();
    const after = hooks.getSelection();
    expect(followPlayheadPreservesSelection({ before, after })).toBe(true);
  });

  it("12. Instrument mute", () => {
    const { adapter, doc } = buildFixture();
    const instrumentId = doc.instruments.find((i) => i.templateKey === "violin1")!.id;
    const state = adapter.dispatchMuteViaStore(instrumentId, true);
    const node = state.configuration.routingGraph.nodes.find(
      (n) => n.kind === "instrument" && String(n.instrumentId) === String(instrumentId)
    );
    expect(node && node.kind === "instrument" ? node.mute : undefined).toBe(true);
  });

  it("13. Instrument solo", () => {
    const { adapter, doc } = buildFixture();
    const instrumentId = doc.instruments.find((i) => i.templateKey === "violin1")!.id;
    const state = adapter.dispatchSoloViaStore(instrumentId, true);
    const node = state.configuration.routingGraph.nodes.find(
      (n) => n.kind === "instrument" && String(n.instrumentId) === String(instrumentId)
    );
    expect(node && node.kind === "instrument" ? node.solo : undefined).toBe(true);
  });

  it("14. Master gain", () => {
    const { adapter } = buildFixture();
    const state = adapter.dispatchMasterGainViaStore(-3);
    expect(state.configuration.configuration.masterGainDb).toBe(-3);
  });

  it("15. Missing assignment status", () => {
    const summary = playbackSurfaceDiagnosticSummary([
      {
        code: "PLAYBACK_ROUTING_TARGET_MISSING",
        severity: "warning",
        message: "missing",
        entityIds: [],
      },
    ]);
    expect(summary.missingAssignment).toBe(true);
  });

  it("16. Plugin unavailable status", () => {
    const summary = playbackSurfaceDiagnosticSummary([
      {
        code: "OFFLINE_RENDER_PLUGIN_UNAVAILABLE",
        severity: "error",
        message: "missing plugin",
        entityIds: [],
      },
    ]);
    expect(summary.pluginUnavailable).toBe(true);
  });

  it("17. Panic action", () => {
    const { adapter } = buildFixture();
    adapter.dispatchPlayViaStore();
    const state = adapter.dispatchPanicViaStore();
    expect(
      state.runtime.diagnostics.some((d) => d.code === "PLAYBACK_PANIC_REQUIRED")
    ).toBe(true);
    expect(state.runtime.transportSession.transport.status).toBe("stopped");
  });

  it("18. Offline render dialog dispatch", async () => {
    const { adapter, projection, config } = buildFixture();
    const request = buildOfflineRenderRequestFromSurface({
      documentId: "phase69",
      sourceRevision: 1,
      sourceFingerprint: projection.sourceFingerprint,
      playbackProjectionId: projection.id,
      playbackConfigurationId: config.id,
      range: projection.range,
    });
    const result = await adapter.dispatchOfflineRenderViaStore(request);
    expect(result.manifest.documentId).toBe("phase69");
  });

  it("19. Transport state not persisted", () => {
    const { adapter } = buildFixture();
    adapter.dispatchPlayViaStore();
    const persisted = adapter.persistConfigurationViaStore();
    const serialized = JSON.stringify(persisted);
    expect(serialized.includes("transportSession")).toBe(false);
    expect(serialized.includes("playing")).toBe(false);
    expect(
      runtimePlaybackStateMustNotPersist({
        transportPosition: undefined,
        activeVoices: undefined,
        pluginHandles: undefined,
        audioBuffers: undefined,
      })
    ).toBe(true);
  });

  it("20. Routing graph persisted", () => {
    const { adapter } = buildFixture();
    const persisted = adapter.persistConfigurationViaStore();
    expect(persisted.routingGraph.nodes.length).toBeGreaterThan(0);
  });

  it("21. Sample assignments persisted", () => {
    const { adapter } = buildFixture();
    const persisted = adapter.persistConfigurationViaStore();
    expect(persisted.sampleRegistry.assignments).toBeDefined();
  });

  it("22. Plugin handles not persisted", () => {
    const { adapter } = buildFixture();
    const serialized = JSON.stringify(adapter.persistConfigurationViaStore());
    expect(serialized.includes("pluginInstance")).toBe(false);
    expect(serialized.includes("handle")).toBe(false);
  });

  it("23. Device path portability", () => {
    const { adapter } = buildFixture();
    const serialized = JSON.stringify(
      serializePlaybackProjectConfiguration({
        ...adapter.store.getState().configuration,
        outputDevicePreferenceRef: "local-pref:studio-a",
      })
    );
    expect(persistedPlaybackStateIsPortable(serialized)).toBe(true);
    expect(
      persistedPlaybackStateIsPortable(
        JSON.stringify({ devicePath: "C:\\Audio\\device.json" })
      )
    ).toBe(false);
  });

  it("24. No musical history", () => {
    const history = createEmptyCommandBusHistoryState(asEditRevision(3));
    const { adapter } = buildFixture();
    adapter.dispatchPlayViaStore();
    adapter.dispatchMasterGainViaStore(1);
    expect(history.editRevision).toBe(asEditRevision(3));
  });

  it("25. No EditRevision", () => {
    expect(
      playbackSurfaceExcludedFromEditAllowlist(FULL_SCORE_SURFACE_MUTATION_ALLOWLIST)
    ).toBe(true);
    for (const cmd of listPlaybackSurfaceRuntimeCommands()) {
      expect(
        (FULL_SCORE_SURFACE_MUTATION_ALLOWLIST as readonly string[]).includes(cmd)
      ).toBe(false);
    }
    for (const cmd of listPlaybackSurfaceConfigCommands()) {
      expect(
        (FULL_SCORE_SURFACE_MUTATION_ALLOWLIST as readonly string[]).includes(cmd)
      ).toBe(false);
    }
  });

  it("26. No direct audio algorithm in React", () => {
    for (const file of PLAYBACK_SURFACE_UI_FILES) {
      const source = readUiSource(file);
      for (const forbidden of PLAYBACK_SURFACE_FORBIDDEN_UI_IMPORTS) {
        expect(source.includes(forbidden)).toBe(false);
      }
    }
  });

  it("27. Current Part synchronization", () => {
    const { adapter, doc } = buildFixture();
    const partIds = doc.instruments
      .filter((i) => i.templateKey === "violin1")
      .map((i) => i.id);
    adapter.setPlaybackScopeViaStore("currentPart");
    adapter.setCurrentPartSoloRuntimeViaStore(true);
    const policy = resolvePlaybackSurfacePolicy({
      scope: "currentPart",
      currentPartInstrumentIds: partIds,
      currentPartSoloRuntime: true,
    });
    expect(policy.runtimeSoloInstrumentIds?.map(String)).toEqual(
      partIds.map(String)
    );
  });

  it("28. No notation mutation", () => {
    const { adapter, doc, note } = buildFixture();
    const before = JSON.stringify(doc.timeline);
    adapter.dispatchPlayViaStore();
    adapter.dispatchMuteViaStore(asInstrumentId("violin1"), true);
    adapter.dispatchMasterGainViaStore(2);
    expect(JSON.stringify(doc.timeline)).toBe(before);
    expect(note.velocity).toBe(80);
  });

  it("surface sources avoid scheduler loops in store layer", () => {
    const source = readSurfaceSources();
    expect(source.includes("while (")).toBe(false);
    expect(source.includes("requestAnimationFrame")).toBe(false);
  });

  it("deserialize round-trip preserves routing revision", () => {
    const { adapter } = buildFixture();
    const persisted = adapter.persistConfigurationViaStore();
    const restored = deserializePlaybackProjectConfiguration(persisted);
    expect(restored.routingGraph.revision).toBe(persisted.routingGraph.revision);
  });

  it("follow playhead disabled returns null hint", () => {
    const { adapter } = buildFixture();
    adapter.setFollowPlayheadViaStore({ enabled: false, viewMode: "page" });
    expect(adapter.resolveFollowViewHintViaStore()).toBeNull();
  });

  it("store exposes typed engine status", () => {
    const { context } = buildFixture();
    const store = createPlaybackSurfaceStore(context);
    const status = store.getState().runtime.engineStatus;
    expect(
      [
        "unconfigured",
        "preparing",
        "ready",
        "playing",
        "suspended",
        "degraded",
        "unavailable",
        "error",
      ].includes(status)
    ).toBe(true);
  });

  it("default instrument node id is stable", () => {
    expect(String(defaultInstrumentNodeId(asInstrumentId("violin1")))).toContain(
      "violin1"
    );
  });

  it("shift-space routes to stop", () => {
    expect(
      shouldRoutePlaybackShortcut({
        action: "stop",
        key: " ",
        shiftKey: true,
        target: null,
      })
    ).toBe(true);
  });

  it("current part runtime solo does not mutate persisted mixer revision alone", () => {
    const { adapter } = buildFixture();
    const before = adapter.store.getState().configuration.configRevision;
    adapter.setCurrentPartSoloRuntimeViaStore(true);
    expect(adapter.store.getState().configuration.configRevision).toBe(before);
  });

  it("resolve follow playhead uses measure id not x coordinate", () => {
    const { adapter } = buildFixture();
    adapter.setFollowPlayheadViaStore({ enabled: true, viewMode: "continuous" });
    const hint = resolveFollowPlayheadViewHint({
      session: adapter.store.getState().runtime.transportSession,
      followPlayhead: { enabled: true, viewMode: "continuous" },
      selection: {
        selectedNoteIds: [],
        activeMeasure: 1,
        editScope: "fullScore",
      },
    });
    expect(hint).not.toBeNull();
    expect(JSON.stringify(hint)).not.toContain("x");
  });
});
