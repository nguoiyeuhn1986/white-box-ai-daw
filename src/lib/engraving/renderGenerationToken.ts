/**
 * Phase 2E.5 — render generation token for stale-output discard.
 * Each paint/invalidation pass bumps the token; async or superseded work
 * must drop results when their token no longer matches.
 */

export type RenderGenerationToken = number;

export type StaleRenderDiscardResult<T> =
  | { ok: true; value: T; generation: RenderGenerationToken }
  | { ok: false; reason: "stale"; generation: RenderGenerationToken; current: RenderGenerationToken };

/** Monotonic generation clock for orchestral system artifact paints. */
export class RenderGenerationClock {
  private token: RenderGenerationToken = 0;

  /** Current generation (0 before the first bump). */
  current(): RenderGenerationToken {
    return this.token;
  }

  /** Begin a new render/invalidation pass; returns the pass token. */
  beginPass(): RenderGenerationToken {
    this.token += 1;
    return this.token;
  }

  isCurrent(generation: RenderGenerationToken): boolean {
    return generation === this.token;
  }

  isStale(generation: RenderGenerationToken): boolean {
    return generation !== this.token;
  }
}

/**
 * Keep a computed value only when the pass generation is still current.
 * Correctness-first: stale results are discarded, never applied.
 */
export function commitIfCurrentGeneration<T>(
  clock: RenderGenerationClock,
  generation: RenderGenerationToken,
  value: T
): StaleRenderDiscardResult<T> {
  if (clock.isStale(generation)) {
    return {
      ok: false,
      reason: "stale",
      generation,
      current: clock.current(),
    };
  }
  return { ok: true, value, generation };
}

/** Run a producer and discard its output when the generation went stale mid-work. */
export function runWithGenerationGuard<T>(
  clock: RenderGenerationClock,
  generation: RenderGenerationToken,
  produce: () => T
): StaleRenderDiscardResult<T> {
  if (clock.isStale(generation)) {
    return {
      ok: false,
      reason: "stale",
      generation,
      current: clock.current(),
    };
  }
  const value = produce();
  return commitIfCurrentGeneration(clock, generation, value);
}
