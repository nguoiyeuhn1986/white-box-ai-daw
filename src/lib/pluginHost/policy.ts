/**
 * Phase 6.7 — Plugin host policy (timeouts, scan guards).
 */

export const PLUGIN_HOST_PROTOCOL_VERSION = 1;

/** Default scan timeout — explicit user/system operation only. */
export const DEFAULT_PLUGIN_SCAN_TIMEOUT_MS = 30_000;

/** Default request timeout for instance operations. */
export const DEFAULT_PLUGIN_HOST_REQUEST_TIMEOUT_MS = 5_000;

/** Offline render may take longer. */
export const DEFAULT_PLUGIN_OFFLINE_RENDER_TIMEOUT_MS = 120_000;

export type PluginHostInvocationContext =
  | "userInitiated"
  | "systemInitiated"
  | "realtimeScheduling"
  | "scoreRendering";

export type PluginHostTimeoutPolicy = {
  readonly timeoutMs: number;
  readonly abortOnTimeout: boolean;
};

export const DEFAULT_PLUGIN_HOST_TIMEOUT_POLICY: PluginHostTimeoutPolicy =
  Object.freeze({
    timeoutMs: DEFAULT_PLUGIN_HOST_REQUEST_TIMEOUT_MS,
    abortOnTimeout: true,
  });

/** Maximum scheduled events per host request. */
export const MAX_PLUGIN_SCHEDULED_EVENTS = 4096;

/** Maximum string field length in host messages. */
export const MAX_PLUGIN_HOST_STRING_LENGTH = 1024;

/** Maximum serialized envelope size (bytes, UTF-8 estimate). */
export const MAX_PLUGIN_HOST_PAYLOAD_BYTES = 1_048_576;

/** Maximum plugin-host restart attempts before manual intervention. */
export const MAX_PLUGIN_HOST_RESTART_ATTEMPTS = 3;

/** System-only scan roots — score-embedded paths are rejected. */
export const SYSTEM_PLUGIN_SCAN_ROOT_ALLOWLIST: readonly string[] = Object.freeze([
  "/mock/vst3",
  "/Library/Audio/Plug-Ins/VST3",
  "C:\\Program Files\\Common Files\\VST3",
]);

export function assertPluginScanAllowed(
  context: PluginHostInvocationContext
): void {
  if (context === "realtimeScheduling" || context === "scoreRendering") {
    throw new Error(
      `Plugin scan forbidden in context "${context}"`
    );
  }
}
