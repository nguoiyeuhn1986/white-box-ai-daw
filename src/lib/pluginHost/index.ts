/**
 * Phase 6.7 — Native VST3 plugin host boundary (TypeScript contract + mock).
 *
 * No VST3 SDK, no score mutation, no renderer-side plugin loading.
 */

export {
  PLUGIN_HOST_DIAGNOSTIC_CODES,
  pluginHostDiagnostic,
  sortPluginHostDiagnostics,
  type PluginHostDiagnostic,
  type PluginHostDiagnosticCode,
  type PluginHostDiagnosticSeverity,
} from "./diagnostics";

export {
  asAudioPluginDescriptorId,
  asPluginHostRequestId,
  asPluginHostSessionId,
  asPluginInstanceId,
  type AudioPluginDescriptorId,
  type PluginHostRequestId,
  type PluginHostSessionId,
  type PluginInstanceId,
} from "./identity";

export {
  PLUGIN_HOST_PROTOCOL_VERSION,
  DEFAULT_PLUGIN_HOST_REQUEST_TIMEOUT_MS,
  DEFAULT_PLUGIN_OFFLINE_RENDER_TIMEOUT_MS,
  DEFAULT_PLUGIN_SCAN_TIMEOUT_MS,
  DEFAULT_PLUGIN_HOST_TIMEOUT_POLICY,
  MAX_PLUGIN_HOST_PAYLOAD_BYTES,
  MAX_PLUGIN_HOST_RESTART_ATTEMPTS,
  MAX_PLUGIN_HOST_STRING_LENGTH,
  MAX_PLUGIN_SCHEDULED_EVENTS,
  SYSTEM_PLUGIN_SCAN_ROOT_ALLOWLIST,
  assertPluginScanAllowed,
  type PluginHostInvocationContext,
  type PluginHostTimeoutPolicy,
} from "./policy";

export type {
  AudioPluginDescriptor,
  AudioPluginInstallationLocation,
  PluginBusConfiguration,
  PluginBusDescriptor,
  PluginEventBusDescriptor,
  PluginInstancePhase,
  PluginInstanceState,
  PluginOfflineRenderRequest,
  PluginOfflineRenderResult,
  PluginPresetReference,
  PluginScheduledEvent,
} from "./types";

export {
  derivedAudioPluginDescriptorId,
} from "./descriptorId";

export type {
  ConfigurePluginBusRequest,
  CreatePluginInstanceRequest,
  DestroyPluginInstanceRequest,
  LoadPluginPresetRequest,
  PluginHostAck,
  PluginHostError,
  PluginHostRequest,
  PluginHostRequestEnvelope,
  PluginHostResponse,
  PluginHostResponseEnvelope,
  PluginInstanceCreated,
  PluginLatencyResult,
  PluginPresetLoaded,
  PluginRenderResult,
  PluginScanResult,
  QueryPluginLatencyRequest,
  RenderPluginOfflineRequest,
  ResetPluginRequest,
  ScanPluginsRequest,
  SchedulePluginEventsRequest,
  SetPluginParameterRequest,
} from "./protocol";

export {
  requestRequiresInstanceId,
} from "./protocol";

export {
  serializePluginHostRequestEnvelope,
  deserializePluginHostRequestEnvelope,
  serializePluginHostResponseEnvelope,
  deserializePluginHostResponseEnvelope,
} from "./protocolSerialization";

export {
  containsShellCommandString,
  containsPluginUiHtml,
  isScoreEmbeddedPath,
  isAllowedScanRoot,
  validatePluginHostRequestEnvelope,
  validatePluginHostResponseEnvelope,
} from "./validateHostMessage";

export {
  isValidPluginInstanceTransition,
  transitionPluginInstancePhase,
} from "./instanceLifecycle";

export {
  createPluginScanCache,
  type PluginScanCache,
  type PluginScanCacheEntry,
} from "./scanCache";

export {
  createPluginQuarantineRegistry,
  type PluginQuarantineRegistry,
} from "./quarantine";

export {
  createPluginHostRuntimeState,
  markPluginHostUnavailable,
  type PluginHostRuntimeState,
} from "./hostRuntimeState";

export {
  handlePluginHostCrash,
  requestPluginHostRestart,
  createFreshHostRuntimeAfterReload,
} from "./crashIsolation";

export {
  pluginLatencySamplesToBackendLatency,
} from "./pluginLatency";

export {
  BUILTIN_MOCK_VST3_DESCRIPTORS,
  MOCK_CRASHING_VST3_DESCRIPTOR_ID,
  MOCK_VST3_SAMPLER,
  MOCK_VST3_SYNTH,
} from "./builtinMockPlugins";

export {
  createInProcessPluginHostTransport,
  type PluginHostTransport,
  type PluginHostTransportHandler,
} from "./transport";

export {
  createMockPluginHostHandler,
  createMockPluginHostState,
  descriptorIdIgnoresPath,
  handleMockPluginHostRequest,
  resetMockPluginHostCounters,
  type MockPluginHostState,
} from "./mockPluginHost";

export {
  createMockPluginHostService,
  createPluginHostService,
  resetPluginHostServiceCounters,
  type MockPluginHostService,
  type PluginHostService,
} from "./pluginHostService";

export {
  createVst3PlaybackBackendBridge,
  type Vst3PlaybackBackendBridge,
} from "./vst3PlaybackBackendBridge";
