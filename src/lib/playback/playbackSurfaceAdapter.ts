/**
 * Phase 6.9 — Narrow UI adapter boundary for playback surface actions.
 */

import type { InstrumentId } from "@/types/orchestralScore";
import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import type { MeasureId } from "@/types/orchestralScore";
import type { TimelineDurationTopology } from "@/lib/structuralEditing/timelineTypes";
import type { Tracks } from "@/types/music";
import type { ScoreEventsState } from "@/types/scoreEvents";
import type { NoteRoutingState } from "@/types/noteRouting";
import { asOfflineRenderRequestId } from "./offlineRenderIdentity";
import {
  asPlaybackConfigurationId,
  asPlaybackProjectionId,
} from "./identity";
import { buildPlaybackProjection } from "./buildPlaybackProjection";
import { buildPlaybackInterpretation } from "./buildPlaybackInterpretation";
import { createDefaultInterpretationProfile } from "./defaultInterpretationProfile";
import { createMockOfflineRenderBackend } from "./mockOfflineRenderBackend";
import { runOfflineAudioRenderPipeline } from "./offlineRenderPipeline";
import type { OfflineAudioRenderRequest } from "./offlineRenderTypes";
import type { PlaybackTempoMap } from "./tempoMapTypes";
import type { PlaybackConfiguration, PlaybackDocumentSnapshot, PlaybackLoopRange, PlaybackRange, ResolvedPlaybackRange } from "./types";
import {
  createPlaybackSurfaceStore,
  type PlaybackSurfaceStore,
  type PlaybackSurfaceStoreContext,
} from "./playbackSurfaceStore";
import type {
  PlaybackFollowPlayheadMode,
  PlaybackSurfaceScope,
  PlaybackSurfaceState,
} from "./playbackSurfaceTypes";
import {
  deserializePlaybackProjectConfiguration,
  serializePlaybackProjectConfiguration,
  type PersistedPlaybackProjectState,
} from "./playbackSurfacePersistence";
import { resolveFollowPlayheadViewHint } from "./playbackFollowPlayhead";
import { resolvePlaybackSurfacePolicy } from "./playbackSurfacePolicy";
import type { PlaybackSurfaceSelectionSnapshot } from "./playbackSurfaceTypes";

export type PlaybackSurfaceAdapterHooks = {
  readonly getSelection: () => PlaybackSurfaceSelectionSnapshot;
  readonly getDocumentSnapshot: () => PlaybackDocumentSnapshot;
  readonly getTracks: () => Tracks;
  readonly getScoreEvents: () => ScoreEventsState;
  readonly getNoteRouting: () => NoteRoutingState;
  readonly getTopology: () => TimelineDurationTopology;
  readonly getMeasureOrder: () => readonly MeasureId[];
  readonly getTempoMap: () => PlaybackTempoMap;
  readonly getScoreRevision: () => number;
};

export type PlaybackSurfaceAdapter = {
  readonly store: PlaybackSurfaceStore;
  readonly hooks: PlaybackSurfaceAdapterHooks;
  readonly dispatchPlayViaStore: () => PlaybackSurfaceState;
  readonly dispatchPauseViaStore: () => PlaybackSurfaceState;
  readonly dispatchStopViaStore: () => PlaybackSurfaceState;
  readonly dispatchSeekViaStore: (position: GlobalRationalPosition) => PlaybackSurfaceState;
  readonly dispatchLoopViaStore: (loop: PlaybackLoopRange | undefined) => PlaybackSurfaceState;
  readonly dispatchRateViaStore: (rate: number) => PlaybackSurfaceState;
  readonly dispatchPanicViaStore: () => PlaybackSurfaceState;
  readonly dispatchMuteViaStore: (instrumentId: InstrumentId, mute: boolean) => PlaybackSurfaceState;
  readonly dispatchSoloViaStore: (instrumentId: InstrumentId, solo: boolean) => PlaybackSurfaceState;
  readonly dispatchMasterGainViaStore: (gainDb: number) => PlaybackSurfaceState;
  readonly setFollowPlayheadViaStore: (mode: PlaybackFollowPlayheadMode) => PlaybackSurfaceState;
  readonly setPlaybackScopeViaStore: (scope: PlaybackSurfaceScope) => PlaybackSurfaceState;
  readonly setCurrentPartSoloRuntimeViaStore: (enabled: boolean) => PlaybackSurfaceState;
  readonly resolveFollowViewHintViaStore: () => ReturnType<typeof resolveFollowPlayheadViewHint>;
  readonly persistConfigurationViaStore: () => PersistedPlaybackProjectState;
  readonly restoreConfigurationViaStore: (
    persisted: PersistedPlaybackProjectState
  ) => PlaybackSurfaceState;
  readonly dispatchOfflineRenderViaStore: (
    request: OfflineAudioRenderRequest
  ) => ReturnType<typeof runOfflineAudioRenderPipeline>;
};

export function createPlaybackSurfaceAdapter(input: {
  context: PlaybackSurfaceStoreContext;
  hooks: PlaybackSurfaceAdapterHooks;
  configuration?: PlaybackConfiguration;
}): PlaybackSurfaceAdapter {
  const store = createPlaybackSurfaceStore(input.context, {
    configuration:
      input.configuration ??
      undefined,
  });

  return Object.freeze({
    store,
    hooks: input.hooks,
    dispatchPlayViaStore: () => store.dispatchPlay(),
    dispatchPauseViaStore: () => store.dispatchPause(),
    dispatchStopViaStore: () => store.dispatchStop(),
    dispatchSeekViaStore: (position) => store.dispatchSeek(position),
    dispatchLoopViaStore: (loop) => store.dispatchSetLoop(loop),
    dispatchRateViaStore: (rate) => store.dispatchSetRate(rate),
    dispatchPanicViaStore: () => store.dispatchPanic(),
    dispatchMuteViaStore: (instrumentId, mute) =>
      store.dispatchMute(instrumentId, mute),
    dispatchSoloViaStore: (instrumentId, solo) =>
      store.dispatchSolo(instrumentId, solo),
    dispatchMasterGainViaStore: (gainDb) => store.dispatchMasterGain(gainDb),
    setFollowPlayheadViaStore: (mode) => store.setFollowPlayhead(mode),
    setPlaybackScopeViaStore: (scope) => store.setPlaybackScope(scope),
    setCurrentPartSoloRuntimeViaStore: (enabled) =>
      store.setCurrentPartSoloRuntime(enabled),
    resolveFollowViewHintViaStore: () => {
      const state = store.getState();
      const policy = resolvePlaybackSurfacePolicy({
        scope: state.runtime.playbackScope,
        currentPartSoloRuntime: state.runtime.currentPartSoloRuntime,
      });
      void policy;
      return resolveFollowPlayheadViewHint({
        session: state.runtime.transportSession,
        followPlayhead: state.runtime.followPlayhead,
        selection: input.hooks.getSelection(),
      });
    },
    persistConfigurationViaStore: () =>
      serializePlaybackProjectConfiguration(store.getState().configuration),
    restoreConfigurationViaStore: (persisted) => {
      const restored = deserializePlaybackProjectConfiguration(persisted);
      const replacement = createPlaybackSurfaceStore(input.context, restored);
      return replacement.getState();
    },
    dispatchOfflineRenderViaStore: (request) => {
      const snapshot = input.hooks.getDocumentSnapshot();
      const configuration =
        store.getState().configuration.configuration;
      const projection = buildPlaybackProjection({
        snapshot,
        tracks: input.hooks.getTracks(),
        scoreEvents: input.hooks.getScoreEvents(),
        noteRouting: input.hooks.getNoteRouting(),
        request: {
          documentId: snapshot.documentId,
          scoreRevision: input.hooks.getScoreRevision(),
          range: toPlaybackRange(request.range),
          playbackConfigurationId: configuration.id,
        },
        configuration,
      });
      const interpretation = buildPlaybackInterpretation({
        projection,
        profile: createDefaultInterpretationProfile(),
        topology: input.hooks.getTopology(),
        measureOrder: input.hooks.getMeasureOrder(),
      });
      const tempoMap = input.hooks.getTempoMap();
      const routingGraph = store.getState().configuration.routingGraph;
      const routingTargets = projection.routing.noteTargets;
      return runOfflineAudioRenderPipeline({
        request,
        projection,
        interpretation,
        tempoMap,
        routingGraph,
        routingTargets,
        instruments: snapshot.instruments,
        sampleRegistry: store.getState().configuration.sampleRegistry,
        backend: createMockOfflineRenderBackend(),
      });
    },
  });
}

function toPlaybackRange(range: ResolvedPlaybackRange): PlaybackRange {
  if (range.type === "fullScore") {
    return { type: "fullScore" };
  }
  if (range.type === "measureRange") {
    return {
      type: "measureRange",
      startMeasureId: range.start.measureId,
      endMeasureId: range.end.measureId,
    };
  }
  return {
    type: "musicalRange",
    start: range.start,
    end: range.end,
  };
}

export function buildOfflineRenderRequestFromSurface(input: {
  documentId: string;
  sourceRevision: number;
  sourceFingerprint: string;
  playbackProjectionId: ReturnType<typeof asPlaybackProjectionId>;
  playbackConfigurationId: ReturnType<typeof asPlaybackConfigurationId>;
  range: OfflineAudioRenderRequest["range"];
}): OfflineAudioRenderRequest {
  return Object.freeze({
    id: asOfflineRenderRequestId(`offline-${input.documentId}-${input.sourceRevision}`),
    documentId: input.documentId,
    sourceRevision: input.sourceRevision,
    sourceFingerprint: input.sourceFingerprint,
    playbackProjectionId: input.playbackProjectionId,
    playbackConfigurationId: input.playbackConfigurationId,
    range: input.range,
    output: Object.freeze({
      format: "wav",
      sampleRate: 44100,
      bitDepth: 16,
      channels: 2,
      normalize: "none",
      stemPolicy: "masterOnly",
    }),
    tailPolicy: Object.freeze({ mode: "none" }),
  });
}
