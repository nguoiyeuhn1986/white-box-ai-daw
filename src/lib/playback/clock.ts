/**
 * Phase 6.2 — Monotonic playback clock (no wall-clock dependency).
 */

export interface MonotonicPlaybackClock {
  nowSeconds(): number;
}

/** Deterministic test clock — advance explicitly. */
export class FakeMonotonicPlaybackClock implements MonotonicPlaybackClock {
  private currentSeconds = 0;

  nowSeconds(): number {
    return this.currentSeconds;
  }

  setSeconds(value: number): void {
    this.currentSeconds = value;
  }

  advance(seconds: number): void {
    this.currentSeconds += seconds;
  }
}

export function createFakeMonotonicClock(
  initialSeconds = 0
): FakeMonotonicPlaybackClock {
  const clock = new FakeMonotonicPlaybackClock();
  clock.setSeconds(initialSeconds);
  return clock;
}

/** Browser / native adapter — uses high-resolution monotonic time when available. */
export function createMonotonicPlaybackClock(): MonotonicPlaybackClock {
  if (
    typeof performance !== "undefined" &&
    typeof performance.now === "function"
  ) {
    const origin = performance.now();
    return {
      nowSeconds(): number {
        return (performance.now() - origin) / 1000;
      },
    };
  }

  return createFakeMonotonicClock(0);
}
