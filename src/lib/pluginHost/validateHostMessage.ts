/**
 * Phase 6.7 — IPC message validation and security policy enforcement.
 */

import {
  PLUGIN_HOST_DIAGNOSTIC_CODES,
  pluginHostDiagnostic,
  type PluginHostDiagnostic,
} from "./diagnostics";
import { PLUGIN_HOST_PROTOCOL_VERSION } from "./policy";
import type { PluginHostRequestEnvelope } from "./protocol";
import {
  MAX_PLUGIN_HOST_PAYLOAD_BYTES,
  MAX_PLUGIN_HOST_STRING_LENGTH,
  MAX_PLUGIN_SCHEDULED_EVENTS,
  SYSTEM_PLUGIN_SCAN_ROOT_ALLOWLIST,
} from "./policy";

const SHELL_METACHAR_RE =
  /[;|&`$]|\$\(|&&|\|\||\r|\n|>\s*\/|<\s*\(|wget\s|curl\s|powershell|cmd\.exe/i;
const HTML_INJECTION_RE =
  /<script|<iframe|javascript:|onerror=|onload=|<embed|<object/i;
const PATH_TRAVERSAL_RE = /\.\./;
const SCORE_EMBEDDED_PATH_RE =
  /score:\/\/|document:\/\/|orchestralDocument|scoreRevision|\.musicxml/i;
const EXECUTABLE_PATH_RE = /\.(exe|bat|cmd|sh|ps1|dll)(\s|$)/i;

export function containsShellCommandString(value: string): boolean {
  return SHELL_METACHAR_RE.test(value) || EXECUTABLE_PATH_RE.test(value);
}

export function containsPluginUiHtml(value: string): boolean {
  return HTML_INJECTION_RE.test(value);
}

export function isScoreEmbeddedPath(value: string): boolean {
  return SCORE_EMBEDDED_PATH_RE.test(value) || value.includes("scoreEvents");
}

export function isAllowedScanRoot(root: string): boolean {
  if (PATH_TRAVERSAL_RE.test(root)) return false;
  if (isScoreEmbeddedPath(root)) return false;
  if (containsShellCommandString(root)) return false;
  return SYSTEM_PLUGIN_SCAN_ROOT_ALLOWLIST.some(
    (allowed) => root === allowed || root.startsWith(`${allowed}/`)
  );
}

function validateStringField(
  value: string,
  field: string,
  diagnostics: PluginHostDiagnostic[]
): boolean {
  if (value.length > MAX_PLUGIN_HOST_STRING_LENGTH) {
    diagnostics.push(
      pluginHostDiagnostic(
        PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_PAYLOAD_TOO_LARGE,
        "error",
        `Field "${field}" exceeds maximum length`,
        [field]
      )
    );
    return false;
  }
  if (containsShellCommandString(value)) {
    diagnostics.push(
      pluginHostDiagnostic(
        PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_PAYLOAD_INVALID,
        "error",
        `Field "${field}" contains shell command patterns`,
        [field]
      )
    );
    return false;
  }
  if (containsPluginUiHtml(value)) {
    diagnostics.push(
      pluginHostDiagnostic(
        PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_PAYLOAD_INVALID,
        "error",
        `Field "${field}" contains plugin UI HTML — use controlled host surface`,
        [field]
      )
    );
    return false;
  }
  return true;
}

export function validatePluginHostRequestEnvelope(
  envelope: unknown
): {
  ok: true;
  envelope: PluginHostRequestEnvelope;
  diagnostics: readonly PluginHostDiagnostic[];
} | {
  ok: false;
  diagnostics: readonly PluginHostDiagnostic[];
} {
  const diagnostics: PluginHostDiagnostic[] = [];

  if (!envelope || typeof envelope !== "object") {
    diagnostics.push(
      pluginHostDiagnostic(
        PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_PAYLOAD_INVALID,
        "error",
        "Envelope must be an object",
        []
      )
    );
    return { ok: false, diagnostics };
  }

  const candidate = envelope as Partial<PluginHostRequestEnvelope>;

  if (
    candidate.protocolVersion === undefined ||
    candidate.protocolVersion !== PLUGIN_HOST_PROTOCOL_VERSION
  ) {
    diagnostics.push(
      pluginHostDiagnostic(
        PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_PROTOCOL_MISMATCH,
        "error",
        `Unsupported protocol version: ${String(candidate.protocolVersion)}`,
        []
      )
    );
    return { ok: false, diagnostics };
  }

  if (!candidate.requestId || !candidate.hostSessionId || !candidate.request) {
    diagnostics.push(
      pluginHostDiagnostic(
        PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_PAYLOAD_INVALID,
        "error",
        "Missing required envelope fields",
        []
      )
    );
    return { ok: false, diagnostics };
  }

  const serialized = JSON.stringify(envelope);
  if (serialized.length > MAX_PLUGIN_HOST_PAYLOAD_BYTES) {
    diagnostics.push(
      pluginHostDiagnostic(
        PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_PAYLOAD_TOO_LARGE,
        "error",
        "Envelope exceeds maximum payload size",
        []
      )
    );
    return { ok: false, diagnostics };
  }

  const { request } = candidate;

  switch (request.kind) {
    case "scanPlugins": {
      if (request.searchRoots) {
        for (const root of request.searchRoots) {
          if (!validateStringField(root, "searchRoots", diagnostics)) {
            return { ok: false, diagnostics };
          }
          if (!isAllowedScanRoot(root)) {
            diagnostics.push(
              pluginHostDiagnostic(
                PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_PAYLOAD_INVALID,
                "error",
                "Scan root not in system allowlist or appears score-embedded",
                [root]
              )
            );
            return { ok: false, diagnostics };
          }
        }
      }
      break;
    }
    case "createPluginInstance": {
      const id = String(request.descriptorId);
      if (id.includes("/") || id.includes("\\") || id.endsWith(".vst3")) {
        diagnostics.push(
          pluginHostDiagnostic(
            PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_PAYLOAD_INVALID,
            "error",
            "descriptorId must not be a filesystem path",
            [id]
          )
        );
        return { ok: false, diagnostics };
      }
      break;
    }
    case "loadPluginPreset": {
      if (
        !validateStringField(request.preset.reference, "preset.reference", diagnostics)
      ) {
        return { ok: false, diagnostics };
      }
      break;
    }
    case "setPluginParameter": {
      if (
        !validateStringField(request.parameterId, "parameterId", diagnostics)
      ) {
        return { ok: false, diagnostics };
      }
      break;
    }
    case "schedulePluginEvents": {
      if (request.events.length > MAX_PLUGIN_SCHEDULED_EVENTS) {
        diagnostics.push(
          pluginHostDiagnostic(
            PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_PAYLOAD_TOO_LARGE,
            "error",
            "Too many scheduled events in one request",
            [String(request.events.length)]
          )
        );
        return { ok: false, diagnostics };
      }
      break;
    }
    default:
      break;
  }

  return {
    ok: true,
    envelope: envelope as PluginHostRequestEnvelope,
    diagnostics,
  };
}

export function validatePluginHostResponseEnvelope(
  envelope: unknown
): {
  ok: true;
  envelope: import("./protocol").PluginHostResponseEnvelope;
} | {
  ok: false;
  diagnostics: readonly PluginHostDiagnostic[];
} {
  if (!envelope || typeof envelope !== "object") {
    return {
      ok: false,
      diagnostics: [
        pluginHostDiagnostic(
          PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_PAYLOAD_INVALID,
          "error",
          "Response envelope must be an object",
          []
        ),
      ],
    };
  }
  const candidate = envelope as { protocolVersion?: number; response?: unknown };
  if (candidate.protocolVersion !== PLUGIN_HOST_PROTOCOL_VERSION) {
    return {
      ok: false,
      diagnostics: [
        pluginHostDiagnostic(
          PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_PROTOCOL_MISMATCH,
          "error",
          "Response protocol version mismatch",
          []
        ),
      ],
    };
  }
  if (!candidate.response) {
    return {
      ok: false,
      diagnostics: [
        pluginHostDiagnostic(
          PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_PAYLOAD_INVALID,
          "error",
          "Missing response body",
          []
        ),
      ],
    };
  }
  return { ok: true, envelope: envelope as import("./protocol").PluginHostResponseEnvelope };
}
