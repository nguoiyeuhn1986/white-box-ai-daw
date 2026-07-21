/**
 * Phase 6.7 — Plugin latency → scheduler compensation (playback-derived).
 *
 * Does not alter canonical note positions — only exposes compensation inputs.
 */

import type { PlaybackBackendLatency } from "@/lib/playback/playbackBackendTypes";
import {
  PLUGIN_HOST_DIAGNOSTIC_CODES,
  pluginHostDiagnostic,
  type PluginHostDiagnostic,
} from "./diagnostics";

export function pluginLatencySamplesToBackendLatency(input: {
  latencySamples: number;
  sampleRate: number;
  outputLatencySeconds?: number;
}):
  | { ok: true; latency: PlaybackBackendLatency }
  | { ok: false; diagnostic: PluginHostDiagnostic } {
  if (
    !Number.isFinite(input.latencySamples) ||
    input.latencySamples < 0 ||
    !Number.isFinite(input.sampleRate) ||
    input.sampleRate <= 0
  ) {
    return {
      ok: false,
      diagnostic: pluginHostDiagnostic(
        PLUGIN_HOST_DIAGNOSTIC_CODES.PLUGIN_LATENCY_INVALID,
        "error",
        "Invalid plugin latency samples or sample rate",
        [String(input.latencySamples), String(input.sampleRate)]
      ),
    };
  }

  const processingLatencySeconds = input.latencySamples / input.sampleRate;
  const outputLatencySeconds = input.outputLatencySeconds ?? 0;
  const totalCompensationSeconds =
    processingLatencySeconds + outputLatencySeconds;

  return {
    ok: true,
    latency: Object.freeze({
      outputLatencySeconds,
      processingLatencySeconds,
      totalCompensationSeconds,
    }),
  };
}
