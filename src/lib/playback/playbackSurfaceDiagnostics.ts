/**
 * Phase 6.9 — Diagnostics aggregation for the playback surface panel.
 */

import {
  PLAYBACK_DIAGNOSTIC_CODES,
  sortPlaybackDiagnostics,
  type PlaybackDiagnostic,
} from "./diagnostics";

const SURFACE_DIAGNOSTIC_CODES = new Set<string>([
  PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_TARGET_MISSING,
  PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_INSTRUMENT_NOT_FOUND,
  PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_ARTICULATION_UNSUPPORTED,
  PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_ARTICULATION_FALLBACK_USED,
  PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_PLUGIN_UNAVAILABLE,
  PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_LATENCY_INVALID,
  PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_SCHEDULER_LATE_EVENT,
  PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_CLIPPING,
  PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_BACKEND_NOT_READY,
  PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_INSTRUMENT_INCOMPATIBLE,
  PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_SOURCE_REVISION_STALE,
  PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_SOURCE_STALE,
  PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_PANIC_REQUIRED,
]);

export function isSurfacePlaybackDiagnostic(
  diagnostic: PlaybackDiagnostic
): boolean {
  return SURFACE_DIAGNOSTIC_CODES.has(diagnostic.code);
}

export function aggregatePlaybackSurfaceDiagnostics(
  diagnostics: readonly PlaybackDiagnostic[]
): readonly PlaybackDiagnostic[] {
  const filtered = diagnostics.filter(isSurfacePlaybackDiagnostic);
  const deduped = new Map<string, PlaybackDiagnostic>();
  for (const diagnostic of filtered) {
    const key = `${diagnostic.code}:${diagnostic.message}`;
    if (!deduped.has(key)) deduped.set(key, diagnostic);
  }
  return sortPlaybackDiagnostics([...deduped.values()]);
}

export function playbackSurfaceDiagnosticSummary(
  diagnostics: readonly PlaybackDiagnostic[]
): {
  readonly missingAssignment: boolean;
  readonly pluginUnavailable: boolean;
  readonly staleProjection: boolean;
  readonly clipping: boolean;
  readonly deviceUnavailable: boolean;
} {
  const codes = new Set(diagnostics.map((d) => d.code));
  return Object.freeze({
    missingAssignment:
      codes.has(PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_TARGET_MISSING) ||
      codes.has(PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_INSTRUMENT_NOT_FOUND),
    pluginUnavailable:
      codes.has(PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_PLUGIN_UNAVAILABLE) ||
      codes.has(PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_BACKEND_NOT_READY),
    staleProjection:
      codes.has(PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_SOURCE_REVISION_STALE) ||
      codes.has(PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_SOURCE_STALE),
    clipping: codes.has(PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_CLIPPING),
    deviceUnavailable:
      codes.has(PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_BACKEND_NOT_READY) ||
      codes.has(PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_BACKEND_UNAVAILABLE),
  });
}
