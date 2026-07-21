/**
 * Phase 6.7 — Versioned serializable plugin host protocol.
 */

import type {
  AudioPluginDescriptorId,
  PluginHostRequestId,
  PluginHostSessionId,
  PluginInstanceId,
} from "./identity";
import type { PluginHostTimeoutPolicy } from "./policy";
import type {
  AudioPluginDescriptor,
  AudioPluginInstallationLocation,
  PluginBusConfiguration,
  PluginOfflineRenderRequest,
  PluginOfflineRenderResult,
  PluginPresetReference,
  PluginScheduledEvent,
} from "./types";

export type ScanPluginsRequest = {
  readonly kind: "scanPlugins";
  readonly searchRoots?: readonly string[];
  readonly forceRefresh?: boolean;
};

export type CreatePluginInstanceRequest = {
  readonly kind: "createPluginInstance";
  readonly descriptorId: AudioPluginDescriptorId;
  readonly sampleRate: number;
  readonly maxBlockSize: number;
};

export type DestroyPluginInstanceRequest = {
  readonly kind: "destroyPluginInstance";
  readonly instanceId: PluginInstanceId;
};

export type LoadPluginPresetRequest = {
  readonly kind: "loadPluginPreset";
  readonly instanceId: PluginInstanceId;
  readonly preset: PluginPresetReference;
};

export type ConfigurePluginBusRequest = {
  readonly kind: "configurePluginBus";
  readonly instanceId: PluginInstanceId;
  readonly configuration: PluginBusConfiguration;
};

export type SchedulePluginEventsRequest = {
  readonly kind: "schedulePluginEvents";
  readonly instanceId: PluginInstanceId;
  readonly events: readonly PluginScheduledEvent[];
};

export type SetPluginParameterRequest = {
  readonly kind: "setPluginParameter";
  readonly instanceId: PluginInstanceId;
  readonly parameterId: string;
  readonly value: number;
};

export type QueryPluginLatencyRequest = {
  readonly kind: "queryPluginLatency";
  readonly instanceId: PluginInstanceId;
};

export type ResetPluginRequest = {
  readonly kind: "resetPlugin";
  readonly instanceId: PluginInstanceId;
};

export type RenderPluginOfflineRequest = {
  readonly kind: "renderPluginOffline";
  readonly instanceId: PluginInstanceId;
  readonly render: PluginOfflineRenderRequest;
};

export type PluginHostRequest =
  | ScanPluginsRequest
  | CreatePluginInstanceRequest
  | DestroyPluginInstanceRequest
  | LoadPluginPresetRequest
  | ConfigurePluginBusRequest
  | SchedulePluginEventsRequest
  | SetPluginParameterRequest
  | QueryPluginLatencyRequest
  | ResetPluginRequest
  | RenderPluginOfflineRequest;

export type PluginHostRequestEnvelope = {
  readonly protocolVersion: number;
  readonly requestId: PluginHostRequestId;
  readonly hostSessionId: PluginHostSessionId;
  readonly timeoutPolicy: PluginHostTimeoutPolicy;
  readonly request: PluginHostRequest;
};

export type PluginScanResult = {
  readonly kind: "pluginScanResult";
  readonly requestId: PluginHostRequestId;
  readonly descriptors: readonly AudioPluginDescriptor[];
  readonly installations: readonly AudioPluginInstallationLocation[];
  readonly quarantinedDescriptorIds: readonly AudioPluginDescriptorId[];
  readonly fromCache: boolean;
};

export type PluginInstanceCreated = {
  readonly kind: "pluginInstanceCreated";
  readonly requestId: PluginHostRequestId;
  readonly instanceId: PluginInstanceId;
  readonly descriptorId: AudioPluginDescriptorId;
  readonly reportedLatencySamples: number;
};

export type PluginPresetLoaded = {
  readonly kind: "pluginPresetLoaded";
  readonly requestId: PluginHostRequestId;
  readonly instanceId: PluginInstanceId;
};

export type PluginLatencyResult = {
  readonly kind: "pluginLatencyResult";
  readonly requestId: PluginHostRequestId;
  readonly instanceId: PluginInstanceId;
  readonly latencySamples: number;
};

export type PluginRenderResult = {
  readonly kind: "pluginRenderResult";
  readonly requestId: PluginHostRequestId;
  readonly instanceId: PluginInstanceId;
  readonly result: PluginOfflineRenderResult;
};

export type PluginHostAck = {
  readonly kind: "pluginHostAck";
  readonly requestId: PluginHostRequestId;
  readonly instanceId?: PluginInstanceId;
};

export type PluginHostError = {
  readonly kind: "pluginHostError";
  readonly requestId: PluginHostRequestId;
  readonly code: string;
  readonly message: string;
  readonly instanceId?: PluginInstanceId;
  readonly retryable: boolean;
};

export type PluginHostResponse =
  | PluginScanResult
  | PluginInstanceCreated
  | PluginPresetLoaded
  | PluginLatencyResult
  | PluginRenderResult
  | PluginHostAck
  | PluginHostError;

export type PluginHostResponseEnvelope = {
  readonly protocolVersion: number;
  readonly response: PluginHostResponse;
};

export function requestRequiresInstanceId(
  request: PluginHostRequest
): request is Exclude<
  PluginHostRequest,
  ScanPluginsRequest | CreatePluginInstanceRequest
> {
  return request.kind !== "scanPlugins" && request.kind !== "createPluginInstance";
}
