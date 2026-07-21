/**
 * Phase 6.7 — Crash isolation and controlled restart policy.
 */

import {
  PLUGIN_HOST_DIAGNOSTIC_CODES,
  pluginHostDiagnostic,
  sortPluginHostDiagnostics,
  type PluginHostDiagnostic,
} from "./diagnostics";
import type { PluginInstanceId } from "./identity";
import {
  createPluginHostRuntimeState,
  markPluginHostUnavailable,
  recordHostRestartAttempt,
  type PluginHostRuntimeState,
} from "./hostRuntimeState";
import { MAX_PLUGIN_HOST_RESTART_ATTEMPTS } from "./policy";

export function handlePluginHostCrash(input: {
  state: PluginHostRuntimeState;
  affectedInstanceIds: readonly PluginInstanceId[];
  playbackConfiguration?: unknown;
  nowMs?: number;
}): {
  state: PluginHostRuntimeState;
  diagnostics: readonly PluginHostDiagnostic[];
  shouldCancelScheduledEvents: boolean;
} {
  const diagnostics: PluginHostDiagnostic[] = [
    pluginHostDiagnostic(
      PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_CRASHED,
      "error",
      "Plugin host process crashed — backend marked unavailable",
      input.affectedInstanceIds.map(String)
    ),
  ];

  for (const id of input.affectedInstanceIds) {
    diagnostics.push(
      pluginHostDiagnostic(
        PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_UNAVAILABLE,
        "warning",
        "Affected plugin instance after host crash",
        [String(id)]
      )
    );
  }

  return Object.freeze({
    state: markPluginHostUnavailable(input.state, {
      affectedInstanceIds: input.affectedInstanceIds,
      nowMs: input.nowMs,
      playbackConfiguration: input.playbackConfiguration,
    }),
    diagnostics: sortPluginHostDiagnostics(diagnostics),
    shouldCancelScheduledEvents: true,
  });
}

export function requestPluginHostRestart(input: {
  state: PluginHostRuntimeState;
}):
  | { ok: true; state: PluginHostRuntimeState; diagnostics: readonly PluginHostDiagnostic[] }
  | { ok: false; state: PluginHostRuntimeState; diagnostics: readonly PluginHostDiagnostic[] } {
  if (input.state.restartAttempts >= MAX_PLUGIN_HOST_RESTART_ATTEMPTS) {
    return {
      ok: false,
      state: input.state,
      diagnostics: sortPluginHostDiagnostics([
        pluginHostDiagnostic(
          PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_UNAVAILABLE,
          "error",
          "Maximum host restart attempts reached — manual reload required",
          [String(input.state.restartAttempts)]
        ),
      ]),
    };
  }

  return {
    ok: true,
    state: recordHostRestartAttempt(input.state),
    diagnostics: sortPluginHostDiagnostics([
      pluginHostDiagnostic(
        PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_UNAVAILABLE,
        "info",
        "Plugin host restart requested",
        []
      ),
    ]),
  };
}

export function createFreshHostRuntimeAfterReload(
  preservedPlaybackConfiguration: unknown
): PluginHostRuntimeState {
  return createPluginHostRuntimeState({ preservedPlaybackConfiguration });
}
