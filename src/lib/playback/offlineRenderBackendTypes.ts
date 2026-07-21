/**
 * Phase 6.8 — Backend-neutral offline render interface.
 */

import type { PlaybackRoutingTargetId } from "./identity";
import type { PlaybackBackendLatency } from "./playbackBackendTypes";
import type { ScheduledPlaybackCommand } from "./playbackBackendTypes";
import type { OfflineRenderPluginReference } from "./offlineRenderTypes";

export type OfflineRenderBackendCapabilities = {
  readonly supportsStems: boolean;
  readonly supportedStemPolicies: readonly (
    | "masterOnly"
    | "familyStems"
    | "instrumentStems"
  )[];
  readonly maxBlockSize: number;
  readonly supportedFormats: readonly ("wav")[];
};

export type OfflineRenderBackendConfiguration = {
  readonly sampleRate: number;
  readonly blockSize: number;
  readonly deterministicRandomSeed?: number;
};

export type OfflineRenderBlockRequest = {
  readonly commands: readonly ScheduledPlaybackCommand[];
  readonly routingTargetId: PlaybackRoutingTargetId;
  readonly blockStartFrame: number;
  readonly blockFrameCount: number;
  readonly sampleRate: number;
  readonly rangeStartSeconds: number;
};

export type OfflineRenderBlockResult = {
  readonly left: Float32Array;
  readonly right: Float32Array;
  readonly peakLeft: number;
  readonly peakRight: number;
  readonly clippingCount: number;
};

export interface OfflineRenderBackend {
  getDescriptor(): string;
  getLatency(): PlaybackBackendLatency;
  getPluginDescriptors(): readonly OfflineRenderPluginReference[];
  prepare(configuration: OfflineRenderBackendConfiguration): Promise<void>;
  getCapabilities(): OfflineRenderBackendCapabilities;
  renderBlock(request: OfflineRenderBlockRequest): OfflineRenderBlockResult;
  stop(): Promise<void>;
  dispose(): Promise<void>;
}
