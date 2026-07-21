/**
 * Phase 6.9 — Portable playback configuration persistence.
 *
 * Persists routing graph, mixer values, sample assignments, backend preference,
 * and offline render defaults. Never persists transport, voices, handles, or buffers.
 */

import type { InstrumentId } from "@/types/orchestralScore";
import { buildDefaultOrchestralRoutingGraph, createDefaultOrchestralGraphId } from "./buildDefaultOrchestralGraph";
import {
  asPlaybackConfigurationId,
  asPlaybackRoutingGraphId,
  type PlaybackRoutingGraphId,
} from "./identity";
import { normalizeRoutingGraph } from "./normalizeRoutingGraph";
import type { PlaybackRoutingGraph } from "./routingGraphTypes";
import type { SampleLibraryRegistry } from "./sampleLibraryTypes";
import { createBuiltinMockSampleLibraryRegistry } from "./builtinMockSampleLibrary";
import { createDefaultPlaybackConfiguration } from "./routingProjection";
import type { PlaybackConfiguration } from "./types";
import type { OfflineAudioRenderRequest } from "./offlineRenderTypes";
import type { PlaybackSurfaceConfigurationState } from "./playbackSurfaceTypes";

export type PersistedPlaybackProjectState = {
  readonly schemaVersion: 1;
  readonly configuration: PlaybackConfiguration;
  readonly routingGraph: PlaybackRoutingGraph;
  readonly sampleRegistry: SampleLibraryRegistry;
  readonly selectedBackendKind: "builtinSampler" | "vst3" | "mock";
  readonly outputDevicePreferenceRef?: string;
  readonly offlineRenderDefaults: OfflineAudioRenderRequest["output"];
};

const FORBIDDEN_PERSISTENCE_KEYS = [
  "transportSession",
  "schedulerState",
  "activeVoices",
  "pluginInstance",
  "audioBuffer",
  "devicePath",
  "deviceId",
  "handle",
] as const;

export function createDefaultPersistedPlaybackProjectState(input: {
  configurationId: string;
  routingGraphId: PlaybackRoutingGraphId;
  instrumentIds: readonly InstrumentId[];
}): PersistedPlaybackProjectState {
  const configuration = createDefaultPlaybackConfiguration({
    id: asPlaybackConfigurationId(input.configurationId),
    graphId: input.routingGraphId,
    instrumentIds: input.instrumentIds,
  });
  const routingGraph = buildDefaultOrchestralRoutingGraph({
    id: input.routingGraphId,
    instruments: input.instrumentIds.map((id) => ({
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
  return serializePlaybackProjectConfiguration({
    configuration,
    routingGraph,
    sampleRegistry: createBuiltinMockSampleLibraryRegistry(),
    selectedBackendKind: "builtinSampler",
    offlineRenderDefaults: Object.freeze({
      format: "wav",
      sampleRate: 44100,
      bitDepth: 16,
      channels: 2,
      normalize: "none",
      stemPolicy: "masterOnly",
    }),
  });
}

export function serializePlaybackProjectConfiguration(
  state: PlaybackSurfaceConfigurationState
): PersistedPlaybackProjectState {
  return Object.freeze({
    schemaVersion: 1 as const,
    configuration: Object.freeze({ ...state.configuration }),
    routingGraph: normalizeRoutingGraph(state.routingGraph),
    sampleRegistry: Object.freeze({
      libraries: Object.freeze({ ...state.sampleRegistry.libraries }),
      articulationMaps: Object.freeze({ ...state.sampleRegistry.articulationMaps }),
      assignments: Object.freeze([...state.sampleRegistry.assignments]),
    }),
    selectedBackendKind: state.selectedBackendKind,
    outputDevicePreferenceRef: state.outputDevicePreferenceRef,
    offlineRenderDefaults: Object.freeze({ ...state.offlineRenderDefaults }),
  });
}

export function deserializePlaybackProjectConfiguration(
  persisted: PersistedPlaybackProjectState
): PlaybackSurfaceConfigurationState {
  return Object.freeze({
    configuration: Object.freeze({ ...persisted.configuration }),
    routingGraph: normalizeRoutingGraph(persisted.routingGraph),
    sampleRegistry: Object.freeze({
      libraries: Object.freeze({ ...persisted.sampleRegistry.libraries }),
      articulationMaps: Object.freeze({
        ...persisted.sampleRegistry.articulationMaps,
      }),
      assignments: Object.freeze([...persisted.sampleRegistry.assignments]),
    }),
    selectedBackendKind: persisted.selectedBackendKind,
    outputDevicePreferenceRef: persisted.outputDevicePreferenceRef,
    offlineRenderDefaults: Object.freeze({ ...persisted.offlineRenderDefaults }),
    configRevision: persisted.routingGraph.revision,
  });
}

export function persistedPlaybackStateIsPortable(
  serialized: string
): boolean {
  if (FORBIDDEN_PERSISTENCE_KEYS.some((key) => serialized.includes(`"${key}"`))) {
    return false;
  }
  if (/[A-Za-z]:\\/.test(serialized)) return false;
  if (serialized.includes("/Users/")) return false;
  if (serialized.includes("/home/")) return false;
  return true;
}

export function runtimePlaybackStateMustNotPersist(input: {
  transportPosition?: unknown;
  activeVoices?: unknown;
  pluginHandles?: unknown;
  audioBuffers?: unknown;
}): boolean {
  return (
    input.transportPosition === undefined &&
    input.activeVoices === undefined &&
    input.pluginHandles === undefined &&
    input.audioBuffers === undefined
  );
}

export function resolveLocalOutputDevicePreference(
  preferenceRef: string | undefined
): { readonly resolved: boolean; readonly opaqueRef: string } {
  return Object.freeze({
    resolved: Boolean(preferenceRef),
    opaqueRef: preferenceRef ?? "local-pref:default-output",
  });
}
