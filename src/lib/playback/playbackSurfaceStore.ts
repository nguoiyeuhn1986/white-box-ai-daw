/**
 * Phase 6.9 — Playback surface store (runtime + configuration boundary).
 */

import type { InstrumentId, MeasureId } from "@/types/orchestralScore";
import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import type { TimelineDurationTopology } from "@/lib/structuralEditing/timelineTypes";
import { createBuiltinMockSampleLibraryRegistry } from "./builtinMockSampleLibrary";
import { buildDefaultOrchestralRoutingGraph, createDefaultOrchestralGraphId } from "./buildDefaultOrchestralGraph";
import {
  asPlaybackConfigurationId,
  asPlaybackRoutingGraphId,
  defaultInstrumentNodeId,
  DEFAULT_MASTER_NODE_ID,
} from "./identity";
import { createFakeMonotonicClock } from "./clock";
import { dispatchPlaybackConfigCommand } from "./playbackConfigCommands";
import { dispatchPlaybackRuntimeCommand } from "./runtimeCommands";
import { createTransportSession } from "./transportStateMachine";
import { createRealtimeSchedulerState, panicRealtimeScheduler } from "./realtimeScheduler";
import { createMockPlaybackAudioBackend } from "./mockPlaybackAudioBackend";
import { createDefaultPlaybackConfiguration } from "./routingProjection";
import type { PlaybackTempoMap } from "./tempoMapTypes";
import type { PlaybackLoopRange } from "./types";
import type { PlaybackAudioBackend } from "./playbackBackendTypes";
import {
  backendDescriptor,
  backendPreparedState,
  resolvePlaybackSurfaceEngineStatus,
} from "./playbackSurfaceEngineStatus";
import { aggregatePlaybackSurfaceDiagnostics } from "./playbackSurfaceDiagnostics";
import type {
  PlaybackFollowPlayheadMode,
  PlaybackSurfaceConfigurationState,
  PlaybackSurfaceRuntimeState,
  PlaybackSurfaceScope,
  PlaybackSurfaceState,
} from "./playbackSurfaceTypes";

export type PlaybackSurfaceStoreContext = {
  readonly topology: TimelineDurationTopology;
  readonly measureOrder: readonly MeasureId[];
  readonly tempoMap: PlaybackTempoMap;
  readonly instrumentIds: readonly InstrumentId[];
  readonly backend?: PlaybackAudioBackend;
};

export type PlaybackSurfaceStore = {
  readonly getState: () => PlaybackSurfaceState;
  readonly dispatchPlay: () => PlaybackSurfaceState;
  readonly dispatchPause: () => PlaybackSurfaceState;
  readonly dispatchStop: () => PlaybackSurfaceState;
  readonly dispatchSeek: (position: GlobalRationalPosition) => PlaybackSurfaceState;
  readonly dispatchSetLoop: (loop: PlaybackLoopRange | undefined) => PlaybackSurfaceState;
  readonly dispatchSetRate: (rate: number) => PlaybackSurfaceState;
  readonly dispatchPanic: () => PlaybackSurfaceState;
  readonly dispatchMute: (instrumentId: InstrumentId, mute: boolean) => PlaybackSurfaceState;
  readonly dispatchSolo: (instrumentId: InstrumentId, solo: boolean) => PlaybackSurfaceState;
  readonly dispatchMasterGain: (gainDb: number) => PlaybackSurfaceState;
  readonly setFollowPlayhead: (mode: PlaybackFollowPlayheadMode) => PlaybackSurfaceState;
  readonly setPlaybackScope: (scope: PlaybackSurfaceScope) => PlaybackSurfaceState;
  readonly setCurrentPartSoloRuntime: (enabled: boolean) => PlaybackSurfaceState;
};

function buildRuntimeState(input: {
  session: ReturnType<typeof createTransportSession>;
  schedulerState: ReturnType<typeof createRealtimeSchedulerState>;
  diagnostics: readonly import("./diagnostics").PlaybackDiagnostic[];
  backend: PlaybackAudioBackend;
  configured: boolean;
  followPlayhead: PlaybackFollowPlayheadMode;
  playbackScope: PlaybackSurfaceScope;
  currentPartSoloRuntime: boolean;
}): PlaybackSurfaceRuntimeState {
  return Object.freeze({
    transportSession: input.session,
    schedulerState: input.schedulerState,
    diagnostics: aggregatePlaybackSurfaceDiagnostics(input.diagnostics),
    engineStatus: resolvePlaybackSurfaceEngineStatus({
      configured: input.configured,
      backendPrepared: backendPreparedState(input.backend),
      backendDescriptor: backendDescriptor(input.backend),
      transportSession: input.session,
      diagnostics: input.diagnostics,
    }),
    followPlayhead: input.followPlayhead,
    playbackScope: input.playbackScope,
    currentPartSoloRuntime: input.currentPartSoloRuntime,
  });
}

function buildConfigurationState(input: {
  configuration: PlaybackSurfaceConfigurationState["configuration"];
  routingGraph: PlaybackSurfaceConfigurationState["routingGraph"];
  sampleRegistry: PlaybackSurfaceConfigurationState["sampleRegistry"];
  selectedBackendKind?: PlaybackSurfaceConfigurationState["selectedBackendKind"];
  outputDevicePreferenceRef?: string;
  offlineRenderDefaults?: PlaybackSurfaceConfigurationState["offlineRenderDefaults"];
}): PlaybackSurfaceConfigurationState {
  return Object.freeze({
    configuration: input.configuration,
    routingGraph: input.routingGraph,
    sampleRegistry: input.sampleRegistry,
    selectedBackendKind: input.selectedBackendKind ?? "builtinSampler",
    outputDevicePreferenceRef: input.outputDevicePreferenceRef,
    offlineRenderDefaults:
      input.offlineRenderDefaults ??
      Object.freeze({
        format: "wav" as const,
        sampleRate: 44100 as const,
        bitDepth: 16 as const,
        channels: 2 as const,
        normalize: "none" as const,
        stemPolicy: "masterOnly" as const,
      }),
    configRevision: input.routingGraph.revision,
  });
}

export function createPlaybackSurfaceStore(
  context: PlaybackSurfaceStoreContext,
  initial?: Partial<PlaybackSurfaceConfigurationState>
): PlaybackSurfaceStore {
  const graphId = asPlaybackRoutingGraphId("rg-surface-default");
  const configuration =
    initial?.configuration ??
    createDefaultPlaybackConfiguration({
      id: asPlaybackConfigurationId("cfg-surface-default"),
      graphId,
      instrumentIds: context.instrumentIds,
    });
  const routingGraph =
    initial?.routingGraph ??
    buildDefaultOrchestralRoutingGraph({
      id: createDefaultOrchestralGraphId("surface"),
      instruments: context.instrumentIds.map((id) => ({
        id,
        templateKey: String(id),
        displayName: String(id),
        shortName: String(id),
        family: "strings" as const,
        scoreOrder: 0,
        staffTemplates: [],
        supportsDivisi: false,
        supportsMultipleVoices: false,
        visible: true,
      })),
      includeReverbSend: false,
    });
  const sampleRegistry =
    initial?.sampleRegistry ?? createBuiltinMockSampleLibraryRegistry();
  const backend = context.backend ?? createMockPlaybackAudioBackend();
  const clock = createFakeMonotonicClock(0);

  let configurationState = buildConfigurationState({
    configuration,
    routingGraph,
    sampleRegistry,
    selectedBackendKind: initial?.selectedBackendKind,
    outputDevicePreferenceRef: initial?.outputDevicePreferenceRef,
    offlineRenderDefaults: initial?.offlineRenderDefaults,
  });
  let configurationHistory: PlaybackSurfaceConfigurationState[] = [];
  let session = createTransportSession();
  let schedulerState = createRealtimeSchedulerState();
  let runtimeDiagnostics: import("./diagnostics").PlaybackDiagnostic[] = [];
  let followPlayhead: PlaybackFollowPlayheadMode = Object.freeze({
    enabled: false,
    viewMode: "page",
  });
  let playbackScope: PlaybackSurfaceScope = "fullScore";
  let currentPartSoloRuntime = false;

  const runtimeContext = () => ({
    clock,
    tempoMap: context.tempoMap,
    topology: context.topology,
    measureOrder: context.measureOrder,
  });

  const getState = (): PlaybackSurfaceState =>
    Object.freeze({
      runtime: buildRuntimeState({
        session,
        schedulerState,
        diagnostics: runtimeDiagnostics,
        backend,
        configured: true,
        followPlayhead,
        playbackScope,
        currentPartSoloRuntime,
      }),
      configuration: configurationState,
      configurationHistory: Object.freeze([...configurationHistory]),
    });

  const pushConfigHistory = () => {
    configurationHistory = [...configurationHistory, configurationState].slice(-32);
  };

  const applyConfig = (
    next: PlaybackSurfaceConfigurationState
  ): PlaybackSurfaceState => {
    pushConfigHistory();
    configurationState = next;
    return getState();
  };

  return Object.freeze({
    getState,
    dispatchPlay: () => {
      const result = dispatchPlaybackRuntimeCommand(
        session,
        { type: "PLAYBACK_PLAY" },
        runtimeContext()
      );
      session = result.session;
      runtimeDiagnostics = [...runtimeDiagnostics, ...result.diagnostics];
      return getState();
    },
    dispatchPause: () => {
      const result = dispatchPlaybackRuntimeCommand(
        session,
        { type: "PLAYBACK_PAUSE" },
        runtimeContext()
      );
      session = result.session;
      runtimeDiagnostics = [...runtimeDiagnostics, ...result.diagnostics];
      return getState();
    },
    dispatchStop: () => {
      const result = dispatchPlaybackRuntimeCommand(
        session,
        { type: "PLAYBACK_STOP" },
        runtimeContext()
      );
      session = result.session;
      schedulerState = createRealtimeSchedulerState({
        schedulingEpoch: session.schedulingEpoch,
        loopEpoch: session.loopEpoch,
      });
      runtimeDiagnostics = [...runtimeDiagnostics, ...result.diagnostics];
      return getState();
    },
    dispatchSeek: (position) => {
      const result = dispatchPlaybackRuntimeCommand(
        session,
        { type: "PLAYBACK_SEEK", position },
        runtimeContext()
      );
      session = result.session;
      runtimeDiagnostics = [...runtimeDiagnostics, ...result.diagnostics];
      return getState();
    },
    dispatchSetLoop: (loop) => {
      const result = dispatchPlaybackRuntimeCommand(
        session,
        loop
          ? { type: "PLAYBACK_SET_LOOP", loop }
          : { type: "PLAYBACK_CLEAR_LOOP" },
        runtimeContext()
      );
      session = result.session;
      runtimeDiagnostics = [...runtimeDiagnostics, ...result.diagnostics];
      return getState();
    },
    dispatchSetRate: (rate) => {
      const result = dispatchPlaybackRuntimeCommand(
        session,
        { type: "PLAYBACK_SET_RATE", rate },
        runtimeContext()
      );
      session = result.session;
      runtimeDiagnostics = [...runtimeDiagnostics, ...result.diagnostics];
      return getState();
    },
    dispatchPanic: () => {
      const panic = panicRealtimeScheduler({
        state: schedulerState,
        session,
        backend,
        clock,
      });
      schedulerState = panic.state;
      runtimeDiagnostics = [...runtimeDiagnostics, ...panic.diagnostics];
      const stop = dispatchPlaybackRuntimeCommand(
        session,
        { type: "PLAYBACK_STOP" },
        runtimeContext()
      );
      session = stop.session;
      runtimeDiagnostics = [...runtimeDiagnostics, ...stop.diagnostics];
      return getState();
    },
    dispatchMute: (instrumentId, mute) => {
      const nodeId = defaultInstrumentNodeId(instrumentId);
      const result = dispatchPlaybackConfigCommand(configurationState.routingGraph, {
        type: "SET_CHANNEL_MUTE",
        nodeId,
        mute,
      });
      return applyConfig(
        buildConfigurationState({
          ...configurationState,
          routingGraph: result.graph,
        })
      );
    },
    dispatchSolo: (instrumentId, solo) => {
      const nodeId = defaultInstrumentNodeId(instrumentId);
      const result = dispatchPlaybackConfigCommand(configurationState.routingGraph, {
        type: "SET_CHANNEL_SOLO",
        nodeId,
        solo,
      });
      return applyConfig(
        buildConfigurationState({
          ...configurationState,
          routingGraph: result.graph,
        })
      );
    },
    dispatchMasterGain: (gainDb) => {
      const result = dispatchPlaybackConfigCommand(configurationState.routingGraph, {
        type: "SET_CHANNEL_GAIN",
        nodeId: DEFAULT_MASTER_NODE_ID,
        gainDb,
      });
      const nextConfiguration = Object.freeze({
        ...configurationState.configuration,
        masterGainDb: gainDb,
      });
      return applyConfig(
        buildConfigurationState({
          ...configurationState,
          configuration: nextConfiguration,
          routingGraph: result.graph,
        })
      );
    },
    setFollowPlayhead: (mode) => {
      followPlayhead = Object.freeze({ ...mode });
      return getState();
    },
    setPlaybackScope: (scope) => {
      playbackScope = scope;
      return getState();
    },
    setCurrentPartSoloRuntime: (enabled) => {
      currentPartSoloRuntime = enabled;
      return getState();
    },
  });
}
