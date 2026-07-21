/**
 * Phase 6.9 — Playback surface types (UI/runtime boundary).
 */

import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import type { MeasureId } from "@/types/orchestralScore";
import type { PlaybackDiagnostic } from "./diagnostics";
import type { PlaybackRoutingGraph } from "./routingGraphTypes";
import type { SampleLibraryRegistry } from "./sampleLibraryTypes";
import type { TransportSession } from "./transportStateMachine";
import type { PlaybackConfiguration, PlaybackLoopRange } from "./types";
import type { RealtimeSchedulerState } from "./schedulerTypes";
import type { OfflineAudioRenderRequest } from "./offlineRenderTypes";

export type PlaybackSurfaceEngineStatus =
  | "unconfigured"
  | "preparing"
  | "ready"
  | "playing"
  | "suspended"
  | "degraded"
  | "unavailable"
  | "error";

export type PlaybackSurfaceScope = "fullScore" | "currentPart";

export type PlaybackFollowPlayheadMode = {
  readonly enabled: boolean;
  readonly viewMode: "page" | "continuous";
};

export type PlaybackSurfaceViewHint = {
  readonly activeMeasureId: MeasureId;
  readonly playheadPosition: GlobalRationalPosition;
  readonly followEnabled: boolean;
  readonly viewMode: "page" | "continuous";
};

export type PlaybackSurfaceRuntimeState = {
  readonly transportSession: TransportSession;
  readonly schedulerState: RealtimeSchedulerState;
  readonly diagnostics: readonly PlaybackDiagnostic[];
  readonly engineStatus: PlaybackSurfaceEngineStatus;
  readonly followPlayhead: PlaybackFollowPlayheadMode;
  readonly playbackScope: PlaybackSurfaceScope;
  readonly currentPartSoloRuntime: boolean;
};

export type PlaybackSurfaceConfigurationState = {
  readonly configuration: PlaybackConfiguration;
  readonly routingGraph: PlaybackRoutingGraph;
  readonly sampleRegistry: SampleLibraryRegistry;
  readonly selectedBackendKind: "builtinSampler" | "vst3" | "mock";
  readonly outputDevicePreferenceRef?: string;
  readonly offlineRenderDefaults: OfflineAudioRenderRequest["output"];
  readonly configRevision: number;
};

export type PlaybackSurfaceState = {
  readonly runtime: PlaybackSurfaceRuntimeState;
  readonly configuration: PlaybackSurfaceConfigurationState;
  readonly configurationHistory: readonly PlaybackSurfaceConfigurationState[];
};

export type PlaybackSurfaceSelectionSnapshot = {
  readonly selectedNoteIds: readonly string[];
  readonly activeMeasure: number | null;
  readonly editScope: string | null;
};

export type PlaybackSurfaceOfflineRenderIntent = {
  readonly request: OfflineAudioRenderRequest;
};
