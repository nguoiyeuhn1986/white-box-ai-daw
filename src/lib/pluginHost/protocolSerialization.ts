/**
 * Phase 6.7 — JSON protocol serialization (IPC-safe, no native handles).
 */

import {
  PLUGIN_HOST_DIAGNOSTIC_CODES,
  pluginHostDiagnostic,
  type PluginHostDiagnostic,
} from "./diagnostics";
import type {
  PluginHostRequestEnvelope,
  PluginHostResponseEnvelope,
} from "./protocol";
import {
  validatePluginHostRequestEnvelope,
  validatePluginHostResponseEnvelope,
} from "./validateHostMessage";

export function serializePluginHostRequestEnvelope(
  envelope: PluginHostRequestEnvelope
): string {
  return JSON.stringify(envelope);
}

export function deserializePluginHostRequestEnvelope(
  json: string
):
  | { ok: true; envelope: PluginHostRequestEnvelope }
  | { ok: false; diagnostics: readonly PluginHostDiagnostic[] } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return {
      ok: false,
      diagnostics: [
        pluginHostDiagnostic(
          PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_PAYLOAD_INVALID,
          "error",
          "Invalid JSON",
          []
        ),
      ],
    };
  }
  const validated = validatePluginHostRequestEnvelope(parsed);
  if (!validated.ok) {
    return { ok: false, diagnostics: validated.diagnostics };
  }
  return { ok: true, envelope: validated.envelope };
}

export function serializePluginHostResponseEnvelope(
  envelope: PluginHostResponseEnvelope
): string {
  return JSON.stringify(envelope);
}

export function deserializePluginHostResponseEnvelope(
  json: string
):
  | { ok: true; envelope: PluginHostResponseEnvelope }
  | { ok: false; diagnostics: readonly PluginHostDiagnostic[] } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return {
      ok: false,
      diagnostics: [
        pluginHostDiagnostic(
          PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_PAYLOAD_INVALID,
          "error",
          "Invalid JSON",
          []
        ),
      ],
    };
  }
  const validated = validatePluginHostResponseEnvelope(parsed);
  if (!validated.ok) {
    return { ok: false, diagnostics: validated.diagnostics };
  }
  return { ok: true, envelope: validated.envelope };
}
