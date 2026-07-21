/**
 * Phase 6.7 — Plugin instance lifecycle transitions.
 */

import {
  PLUGIN_HOST_DIAGNOSTIC_CODES,
  pluginHostDiagnostic,
  type PluginHostDiagnostic,
} from "./diagnostics";
import type { PluginInstancePhase } from "./types";

const VALID_TRANSITIONS: Record<PluginInstancePhase, PluginInstancePhase[]> = {
  discovered: ["creating"],
  creating: ["ready", "failed"],
  ready: ["active", "suspended", "destroying", "failed"],
  active: ["suspended", "destroying", "failed"],
  suspended: ["active", "destroying", "failed"],
  failed: ["destroying"],
  destroying: ["destroyed"],
  destroyed: [],
};

export function isValidPluginInstanceTransition(
  from: PluginInstancePhase,
  to: PluginInstancePhase
): boolean {
  return VALID_TRANSITIONS[from].includes(to);
}

export function transitionPluginInstancePhase(input: {
  from: PluginInstancePhase;
  to: PluginInstancePhase;
  instanceId: string;
}): { ok: true; phase: PluginInstancePhase } | { ok: false; diagnostic: PluginHostDiagnostic } {
  if (!isValidPluginInstanceTransition(input.from, input.to)) {
    return {
      ok: false,
      diagnostic: pluginHostDiagnostic(
        PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_HOST_INSTANCE_INVALID_TRANSITION,
        "warning",
        `Invalid plugin instance transition ${input.from} → ${input.to}`,
        [input.instanceId]
      ),
    };
  }
  return { ok: true, phase: input.to };
}
