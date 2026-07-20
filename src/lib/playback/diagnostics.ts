/**
 * Phase 6.1–6.2 — Playback projection and transport diagnostics (stable codes).
 */

export const PLAYBACK_DIAGNOSTIC_CODES = {
  PLAYBACK_SOURCE_REVISION_STALE: "PLAYBACK_SOURCE_REVISION_STALE",
  PLAYBACK_SOURCE_RANGE_INVALID: "PLAYBACK_SOURCE_RANGE_INVALID",
  PLAYBACK_NOTE_REFERENCE_MISSING: "PLAYBACK_NOTE_REFERENCE_MISSING",
  PLAYBACK_TIMELINE_INVALID: "PLAYBACK_TIMELINE_INVALID",
  PLAYBACK_SOUNDING_PITCH_INVALID: "PLAYBACK_SOUNDING_PITCH_INVALID",
  PLAYBACK_ROUTING_TARGET_MISSING: "PLAYBACK_ROUTING_TARGET_MISSING",
  PLAYBACK_INSTRUMENT_CHANGE_INVALID: "PLAYBACK_INSTRUMENT_CHANGE_INVALID",
  PLAYBACK_PROJECTION_EVENT_DUPLICATE: "PLAYBACK_PROJECTION_EVENT_DUPLICATE",
  PLAYBACK_CONTROL_EVENT_INVALID: "PLAYBACK_CONTROL_EVENT_INVALID",
  PLAYBACK_CONFIGURATION_INVALID: "PLAYBACK_CONFIGURATION_INVALID",
  PLAYBACK_FEATURE_UNSUPPORTED: "PLAYBACK_FEATURE_UNSUPPORTED",
  PLAYBACK_TEMPO_MAP_INVALID: "PLAYBACK_TEMPO_MAP_INVALID",
  PLAYBACK_TEMPO_EVENT_INVALID: "PLAYBACK_TEMPO_EVENT_INVALID",
  PLAYBACK_TEMPO_MAP_GAP: "PLAYBACK_TEMPO_MAP_GAP",
  PLAYBACK_TEMPO_MAP_OVERLAP: "PLAYBACK_TEMPO_MAP_OVERLAP",
  PLAYBACK_TEMPO_TEXT_ONLY_UNSUPPORTED: "PLAYBACK_TEMPO_TEXT_ONLY_UNSUPPORTED",
  PLAYBACK_TEMPO_TRANSITION_UNSUPPORTED: "PLAYBACK_TEMPO_TRANSITION_UNSUPPORTED",
  PLAYBACK_TIME_CONVERSION_FAILED: "PLAYBACK_TIME_CONVERSION_FAILED",
  PLAYBACK_TRANSPORT_TRANSITION_INVALID: "PLAYBACK_TRANSPORT_TRANSITION_INVALID",
  PLAYBACK_SEEK_POSITION_INVALID: "PLAYBACK_SEEK_POSITION_INVALID",
  PLAYBACK_LOOP_RANGE_INVALID: "PLAYBACK_LOOP_RANGE_INVALID",
  PLAYBACK_RATE_INVALID: "PLAYBACK_RATE_INVALID",
  PLAYBACK_CLOCK_NON_MONOTONIC: "PLAYBACK_CLOCK_NON_MONOTONIC",
} as const;

export type PlaybackDiagnosticCode =
  (typeof PLAYBACK_DIAGNOSTIC_CODES)[keyof typeof PLAYBACK_DIAGNOSTIC_CODES];

export type PlaybackDiagnosticSeverity = "info" | "warning" | "error";

export type PlaybackDiagnostic = {
  code: PlaybackDiagnosticCode;
  severity: PlaybackDiagnosticSeverity;
  message: string;
  entityIds: readonly string[];
};

export function playbackDiagnostic(
  code: PlaybackDiagnosticCode,
  severity: PlaybackDiagnosticSeverity,
  message: string,
  entityIds: readonly string[] = []
): PlaybackDiagnostic {
  return Object.freeze({
    code,
    severity,
    message,
    entityIds: Object.freeze([...entityIds].map(String).sort()),
  });
}

export function sortPlaybackDiagnostics(
  diagnostics: readonly PlaybackDiagnostic[]
): readonly PlaybackDiagnostic[] {
  const rank: Record<PlaybackDiagnosticSeverity, number> = {
    error: 0,
    warning: 1,
    info: 2,
  };
  return Object.freeze(
    [...diagnostics].sort((a, b) => {
      const c = a.code.localeCompare(b.code);
      if (c !== 0) return c;
      const s = rank[a.severity] - rank[b.severity];
      if (s !== 0) return s;
      const m = a.message.localeCompare(b.message);
      if (m !== 0) return m;
      return a.entityIds.join(",").localeCompare(b.entityIds.join(","));
    })
  );
}
