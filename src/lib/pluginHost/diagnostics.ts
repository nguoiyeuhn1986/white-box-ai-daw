/**
 * Phase 6.7 — Plugin host boundary diagnostics (stable codes).
 */

export const PLUGIN_HOST_DIAGNOSTIC_CODES = {
  PLUGIN_HOST_UNAVAILABLE: "PLUGIN_HOST_UNAVAILABLE",
  PLUGIN_HOST_PROTOCOL_MISMATCH: "PLUGIN_HOST_PROTOCOL_MISMATCH",
  PLUGIN_SCAN_TIMEOUT: "PLUGIN_SCAN_TIMEOUT",
  PLUGIN_SCAN_CRASHED: "PLUGIN_SCAN_CRASHED",
  PLUGIN_QUARANTINED: "PLUGIN_QUARANTINED",
  PLUGIN_NOT_FOUND: "PLUGIN_NOT_FOUND",
  PLUGIN_INSTANCE_CREATE_FAILED: "PLUGIN_INSTANCE_CREATE_FAILED",
  PLUGIN_PRESET_LOAD_FAILED: "PLUGIN_PRESET_LOAD_FAILED",
  PLUGIN_BUS_CONFIGURATION_INVALID: "PLUGIN_BUS_CONFIGURATION_INVALID",
  PLUGIN_LATENCY_INVALID: "PLUGIN_LATENCY_INVALID",
  PLUGIN_HOST_CRASHED: "PLUGIN_HOST_CRASHED",
  PLUGIN_REQUEST_TIMEOUT: "PLUGIN_REQUEST_TIMEOUT",
  PLUGIN_HOST_PAYLOAD_INVALID: "PLUGIN_HOST_PAYLOAD_INVALID",
  PLUGIN_HOST_PAYLOAD_TOO_LARGE: "PLUGIN_HOST_PAYLOAD_TOO_LARGE",
  PLUGIN_HOST_SCAN_IN_FORBIDDEN_CONTEXT: "PLUGIN_HOST_SCAN_IN_FORBIDDEN_CONTEXT",
  PLUGIN_HOST_INSTANCE_INVALID_TRANSITION: "PLUGIN_HOST_INSTANCE_INVALID_TRANSITION",
  PLUGIN_HOST_RENDER_FAILED: "PLUGIN_HOST_RENDER_FAILED",
} as const;

export type PluginHostDiagnosticCode =
  (typeof PLUGIN_HOST_DIAGNOSTIC_CODES)[keyof typeof PLUGIN_HOST_DIAGNOSTIC_CODES];

export type PluginHostDiagnosticSeverity = "info" | "warning" | "error";

export type PluginHostDiagnostic = {
  readonly code: PluginHostDiagnosticCode;
  readonly severity: PluginHostDiagnosticSeverity;
  readonly message: string;
  readonly entityIds: readonly string[];
};

export function pluginHostDiagnostic(
  code: PluginHostDiagnosticCode,
  severity: PluginHostDiagnosticSeverity,
  message: string,
  entityIds: readonly string[] = []
): PluginHostDiagnostic {
  return Object.freeze({
    code,
    severity,
    message,
    entityIds: Object.freeze([...entityIds]),
  });
}

export function sortPluginHostDiagnostics(
  diagnostics: readonly PluginHostDiagnostic[]
): readonly PluginHostDiagnostic[] {
  return Object.freeze(
    [...diagnostics].sort((a, b) => {
      const code = a.code.localeCompare(b.code);
      if (code !== 0) return code;
      return a.message.localeCompare(b.message);
    })
  );
}
