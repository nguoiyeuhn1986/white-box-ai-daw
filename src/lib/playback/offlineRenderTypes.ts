/**
 * Phase 6.8 — Offline audio render request, manifest, and result types.
 */

import type { PlaybackConfigurationId, PlaybackProjectionId } from "./identity";
import type { ResolvedPlaybackRange } from "./types";
import type { OfflineRenderRequestId } from "./offlineRenderIdentity";
import type { PlaybackDiagnostic } from "./diagnostics";

export type OfflineAudioSampleRate = 44100 | 48000 | 88200 | 96000;
export type OfflineAudioBitDepth = 16 | 24 | 32;

export type OfflineAudioOutputSpecification = {
  readonly format: "wav";
  readonly sampleRate: OfflineAudioSampleRate;
  readonly bitDepth: OfflineAudioBitDepth;
  readonly channels: 2;
  readonly normalize: "none" | "peak";
  readonly stemPolicy: "masterOnly" | "familyStems" | "instrumentStems";
};

export type OfflineRenderTailPolicy =
  | { readonly mode: "none" }
  | { readonly mode: "fixedSeconds"; readonly seconds: number }
  | {
      readonly mode: "untilSilence";
      readonly thresholdLinear: number;
      readonly requiredQuietSeconds: number;
      readonly maximumTailSeconds: number;
    };

export type OfflineAudioRenderRequest = {
  readonly id: OfflineRenderRequestId;
  readonly documentId: string;
  readonly sourceRevision: number;
  readonly sourceFingerprint: string;
  readonly playbackProjectionId: PlaybackProjectionId;
  readonly playbackConfigurationId: PlaybackConfigurationId;
  readonly range: ResolvedPlaybackRange;
  readonly output: OfflineAudioOutputSpecification;
  readonly tailPolicy: OfflineRenderTailPolicy;
  readonly deterministicRandomSeed?: number;
};

export type OfflineRenderCancellationToken = {
  readonly cancelled: boolean;
  cancel(): void;
};

export function createOfflineRenderCancellationToken(): OfflineRenderCancellationToken {
  let cancelled = false;
  return Object.freeze({
    get cancelled() {
      return cancelled;
    },
    cancel() {
      cancelled = true;
    },
  });
}

export type OfflineRenderProgressState =
  | "preparing"
  | "rendering"
  | "finalizing"
  | "completed"
  | "cancelled"
  | "failed";

export type OfflineRenderProgress = {
  readonly completedFrames: number;
  readonly totalFrames: number;
  readonly peakLeft: number;
  readonly peakRight: number;
  readonly state: OfflineRenderProgressState;
};

export type OfflineRenderPeakMonitoring = {
  readonly peakLeft: number;
  readonly peakRight: number;
  readonly clippingCount: number;
  readonly normalizationGainLinear: number;
  readonly stemPeaks: Readonly<Record<string, { left: number; right: number }>>;
};

/** @deprecated Use OfflineRenderPeakMonitoring */
export type OfflineRenderPeakSnapshot = {
  readonly masterPeakLeft: number;
  readonly masterPeakRight: number;
  readonly stemPeaks: Readonly<Record<string, { left: number; right: number }>>;
};

export type OfflineRenderOutputRole =
  | "master"
  | "familyStem"
  | "instrumentStem";

export type OfflineRenderOutputFile = {
  readonly role: OfflineRenderOutputRole;
  readonly stemId: string;
  readonly format: "wav";
  readonly data: Uint8Array;
  readonly frameCount: number;
  readonly sampleRate: OfflineAudioSampleRate;
  readonly bitDepth: OfflineAudioBitDepth;
  readonly channels: 2;
  readonly valid: boolean;
};

export type OfflineRenderPluginReference = {
  readonly descriptorId: string;
  readonly version: string;
  readonly instanceId?: string;
};

export type OfflineAudioRenderManifest = {
  readonly requestId: OfflineRenderRequestId;
  readonly documentId: string;
  readonly sourceRevision: number;
  readonly sourceFingerprint: string;
  readonly playbackConfigurationId: PlaybackConfigurationId;
  readonly sampleRate: number;
  readonly bitDepth: number;
  readonly durationSeconds: number;
  readonly backendDescriptor: string;
  readonly pluginDescriptors: readonly OfflineRenderPluginReference[];
  readonly outputFiles: readonly OfflineRenderOutputFile[];
  readonly diagnostics: readonly PlaybackDiagnostic[];
  readonly latencyCompensationSeconds: number;
  readonly deterministicRandomSeed?: number;
};

export type OfflineRenderPipelineStatus = "complete" | "cancelled" | "failed";

export type OfflineRenderPipelineResult = {
  readonly requestId: OfflineRenderRequestId;
  readonly status: OfflineRenderPipelineStatus;
  readonly files: readonly OfflineRenderOutputFile[];
  readonly manifest: OfflineAudioRenderManifest;
  readonly peakMonitoring: OfflineRenderPeakMonitoring;
  readonly diagnostics: readonly PlaybackDiagnostic[];
  readonly completedFrames: number;
  readonly totalFrames: number;
};
