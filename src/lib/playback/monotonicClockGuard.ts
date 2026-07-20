/**
 * Phase 6.2 — Monotonic clock guard (detect backward time).
 */

import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  type PlaybackDiagnostic,
} from "./diagnostics";
import type { MonotonicPlaybackClock } from "./clock";

export function createGuardedMonotonicClock(
  inner: MonotonicPlaybackClock
): {
  clock: MonotonicPlaybackClock;
  consumeDiagnostics: () => readonly PlaybackDiagnostic[];
} {
  let last = -Infinity;
  const pending: import("./diagnostics").PlaybackDiagnostic[] = [];

  const clock: MonotonicPlaybackClock = {
    nowSeconds(): number {
      const now = inner.nowSeconds();
      if (now + 1e-12 < last) {
        pending.push(
          playbackDiagnostic(
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_CLOCK_NON_MONOTONIC,
            "error",
            "Monotonic clock moved backward",
            [String(last), String(now)]
          )
        );
      } else {
        last = now;
      }
      return now;
    },
  };

  return {
    clock,
    consumeDiagnostics: () => Object.freeze([...pending]),
  };
}
