/**
 * Phase 6.2 — Playback rate validation (runtime only — never mutates score tempo).
 */

import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  type PlaybackDiagnostic,
} from "./diagnostics";

/** Conservative validated runtime playback-rate bounds. */
export const PLAYBACK_RATE_MIN = 0.25;
export const PLAYBACK_RATE_MAX = 4;

export function validatePlaybackRate(rate: number): {
  ok: boolean;
  rate: number;
  diagnostics: readonly PlaybackDiagnostic[];
} {
  if (!Number.isFinite(rate)) {
    return {
      ok: false,
      rate: 1,
      diagnostics: [
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_RATE_INVALID,
          "error",
          "Playback rate must be finite",
          []
        ),
      ],
    };
  }
  if (rate < PLAYBACK_RATE_MIN || rate > PLAYBACK_RATE_MAX) {
    return {
      ok: false,
      rate: 1,
      diagnostics: [
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_RATE_INVALID,
          "error",
          `Playback rate must be within ${PLAYBACK_RATE_MIN}…${PLAYBACK_RATE_MAX}`,
          [String(rate)]
        ),
      ],
    };
  }
  return { ok: true, rate, diagnostics: [] };
}
