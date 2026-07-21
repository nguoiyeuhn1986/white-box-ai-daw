/**
 * Phase 6.7 — Plugin descriptor and instance lifecycle types.
 */

import type { AudioPluginDescriptorId, PluginInstanceId } from "./identity";

export type PluginBusDescriptor = {
  readonly name: string;
  readonly channelCount: number;
};

export type PluginEventBusDescriptor = {
  readonly name: string;
  readonly supportsMidi: boolean;
};

/** Canonical plugin identity — path is never part of this type. */
export type AudioPluginDescriptor = {
  readonly id: AudioPluginDescriptorId;
  readonly format: "vst3";
  readonly vendor: string;
  readonly name: string;
  readonly version?: string;
  readonly classId: string;
  readonly category?: string;
  readonly audioInputs: readonly PluginBusDescriptor[];
  readonly audioOutputs: readonly PluginBusDescriptor[];
  readonly eventInputs: readonly PluginEventBusDescriptor[];
  readonly reportedLatencySamples: number;
};

/** Installation metadata — not canonical identity. */
export type AudioPluginInstallationLocation = {
  readonly descriptorId: AudioPluginDescriptorId;
  readonly filesystemPath: string;
  readonly platform: "win32" | "darwin" | "linux" | "unknown";
  readonly lastScannedAtMs: number;
};

export type PluginInstancePhase =
  | "discovered"
  | "creating"
  | "ready"
  | "active"
  | "suspended"
  | "failed"
  | "destroying"
  | "destroyed";

export type PluginInstanceState = {
  readonly instanceId: PluginInstanceId;
  readonly descriptorId: AudioPluginDescriptorId;
  readonly phase: PluginInstancePhase;
  readonly sampleRate: number;
  readonly maxBlockSize: number;
  readonly reportedLatencySamples: number;
  readonly lastError?: string;
};

export type PluginScheduledEvent =
  | {
      readonly kind: "noteOn";
      readonly timeSeconds: number;
      readonly pitch: number;
      readonly velocity: number;
      readonly channel?: number;
    }
  | {
      readonly kind: "noteOff";
      readonly timeSeconds: number;
      readonly pitch: number;
      readonly channel?: number;
    }
  | {
      readonly kind: "controlChange";
      readonly timeSeconds: number;
      readonly controller: number;
      readonly value: number;
      readonly channel?: number;
    }
  | {
      readonly kind: "programChange";
      readonly timeSeconds: number;
      readonly program: number;
      readonly channel?: number;
    };

export type PluginBusConfiguration = {
  readonly audioInputs: readonly PluginBusDescriptor[];
  readonly audioOutputs: readonly PluginBusDescriptor[];
  readonly eventInputs: readonly PluginEventBusDescriptor[];
};

export type PluginPresetReference = {
  readonly kind: "opaque" | "file" | "builtin";
  readonly reference: string;
};

export type PluginOfflineRenderRequest = {
  readonly durationSeconds: number;
  readonly sampleRate: number;
  readonly blockSize: number;
};

export type PluginOfflineRenderResult = {
  readonly frameCount: number;
  readonly channelCount: number;
  readonly sampleRate: number;
};
