/**
 * Phase 6.7 — Branded plugin-host IDs (serializable, no native handles).
 */

export type AudioPluginDescriptorId = string & {
  readonly __brand: "AudioPluginDescriptorId";
};

export type PluginInstanceId = string & {
  readonly __brand: "PluginInstanceId";
};

export type PluginHostSessionId = string & {
  readonly __brand: "PluginHostSessionId";
};

export type PluginHostRequestId = string & {
  readonly __brand: "PluginHostRequestId";
};

export function asAudioPluginDescriptorId(
  value: string
): AudioPluginDescriptorId {
  return value as AudioPluginDescriptorId;
}

export function asPluginInstanceId(value: string): PluginInstanceId {
  return value as PluginInstanceId;
}

export function asPluginHostSessionId(value: string): PluginHostSessionId {
  return value as PluginHostSessionId;
}

export function asPluginHostRequestId(value: string): PluginHostRequestId {
  return value as PluginHostRequestId;
}
