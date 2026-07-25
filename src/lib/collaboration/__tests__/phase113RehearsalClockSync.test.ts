/**
 * Phase 11.3 — Rehearsal client/server clock synchronization gate.
 *
 * Run: npx vitest run src/lib/collaboration/__tests__/phase113RehearsalClockSync.test.ts
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  createFakeRehearsalMonotonicClock,
  createRehearsalClockSyncSample,
  createRehearsalLatencyEstimator,
  mapClientMonotonicToEstimatedServerMs,
  rehearsalClockSyncSnapshotIsSerializable,
  validateRehearsalClockSyncSample,
} from "@/lib/collaboration";

function validSample() {
  return {
    clientOriginatedAtMs: 1_000,
    serverReceivedAtMs: 5_000,
    serverRepliedAtMs: 5_002,
    clientReceivedAtMs: 1_020,
  };
}

describe("Phase 11.3 — rehearsal client/server clock synchronization", () => {
  it("1. Fake monotonic clocks advance independently without wall-clock coupling", () => {
    const client = createFakeRehearsalMonotonicClock(100);
    const server = createFakeRehearsalMonotonicClock(9_000);
    client.advanceMs(40);
    server.advanceMs(5);
    expect(client.nowMs()).toBe(140);
    expect(server.nowMs()).toBe(9_005);
  });

  it("2. Computes round-trip time and clock offset from a four-timestamp sample", () => {
    const validated = validateRehearsalClockSyncSample(validSample());
    expect(validated.ok).toBe(true);
    if (validated.ok) {
      expect(validated.metrics.roundTripMs).toBe(18);
      expect(validated.metrics.offsetMs).toBe(3_991);
      expect(validated.metrics.serverProcessingMs).toBe(2);
    }
  });

  it("3. Rejects non-finite timestamps", () => {
    const validated = validateRehearsalClockSyncSample({
      ...validSample(),
      clientReceivedAtMs: Number.POSITIVE_INFINITY,
    });
    expect(validated.ok).toBe(false);
    if (!validated.ok) expect(validated.code).toBe("NON_FINITE_TIMESTAMP");
  });

  it("4. Rejects impossible server processing order", () => {
    const validated = validateRehearsalClockSyncSample({
      ...validSample(),
      serverRepliedAtMs: 4_999,
    });
    expect(validated.ok).toBe(false);
    if (!validated.ok) expect(validated.code).toBe("INVALID_SERVER_PROCESSING");
  });

  it("5. Rejects client receive before client send", () => {
    const validated = validateRehearsalClockSyncSample({
      ...validSample(),
      clientReceivedAtMs: 900,
    });
    expect(validated.ok).toBe(false);
    if (!validated.ok) {
      expect(validated.code).toBe("CLIENT_RECEIVE_BEFORE_SEND");
    }
  });

  it("6. Rejects negative round-trip samples", () => {
    const validated = validateRehearsalClockSyncSample({
      clientOriginatedAtMs: 1_000,
      serverReceivedAtMs: 1_000,
      serverRepliedAtMs: 1_050,
      clientReceivedAtMs: 1_010,
    });
    expect(validated.ok).toBe(false);
    if (!validated.ok) expect(validated.code).toBe("NEGATIVE_ROUND_TRIP");
  });

  it("7. Starts with an empty immutable snapshot", () => {
    const clock = createFakeRehearsalMonotonicClock(0);
    const estimator = createRehearsalLatencyEstimator({ clock });
    const snapshot = estimator.snapshot();
    expect(snapshot.sampleCount).toBe(0);
    expect(snapshot.confidence).toBe(0);
    expect(snapshot.fresh).toBe(false);
    expect(Object.isFrozen(snapshot)).toBe(true);
  });

  it("8. Ingest updates estimated offset and RTT snapshot fields", () => {
    const clock = createFakeRehearsalMonotonicClock(0);
    const estimator = createRehearsalLatencyEstimator({ clock });
    const result = estimator.ingest(validSample());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.snapshot.sampleCount).toBe(1);
      expect(result.snapshot.estimatedRttMs).toBe(18);
      expect(result.snapshot.estimatedOffsetMs).toBe(3_991);
      expect(result.snapshot.lastUpdatedMonotonicMs).toBe(0);
    }
  });

  it("9. Snapshot remains immutable after ingest", () => {
    const clock = createFakeRehearsalMonotonicClock(0);
    const estimator = createRehearsalLatencyEstimator({ clock });
    const result = estimator.ingest(validSample());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(() => {
      (result.snapshot as { estimatedRttMs: number }).estimatedRttMs = 1;
    }).toThrow();
  });

  it("10. Drops oldest samples beyond the bounded rolling window", () => {
    const clock = createFakeRehearsalMonotonicClock(0);
    const estimator = createRehearsalLatencyEstimator({
      clock,
      policy: {
        maxSamples: 2,
        maxRoundTripMs: 5_000,
        outlierRoundTripMultiplier: 2,
        lowLatencyKeepRatio: 1,
        expiryMs: 30_000,
        minSamplesForConfidence: 1,
      },
    });
    estimator.ingest(validSample());
    estimator.ingest({
      clientOriginatedAtMs: 2_000,
      serverReceivedAtMs: 6_000,
      serverRepliedAtMs: 6_004,
      clientReceivedAtMs: 2_030,
    });
    const third = estimator.ingest({
      clientOriginatedAtMs: 3_000,
      serverReceivedAtMs: 7_000,
      serverRepliedAtMs: 7_001,
      clientReceivedAtMs: 3_010,
    });
    expect(third.ok).toBe(true);
    if (third.ok) expect(third.snapshot.sampleCount).toBe(2);
  });

  it("11. Rejects deterministic RTT outliers above policy threshold", () => {
    const clock = createFakeRehearsalMonotonicClock(0);
    const estimator = createRehearsalLatencyEstimator({
      clock,
      policy: {
        maxSamples: 4,
        maxRoundTripMs: 5_000,
        outlierRoundTripMultiplier: 2,
        lowLatencyKeepRatio: 1,
        expiryMs: 30_000,
        minSamplesForConfidence: 1,
      },
    });
    estimator.ingest(validSample());
    estimator.ingest({
      clientOriginatedAtMs: 2_000,
      serverReceivedAtMs: 6_000,
      serverRepliedAtMs: 6_001,
      clientReceivedAtMs: 2_020,
    });
    estimator.ingest({
      clientOriginatedAtMs: 3_000,
      serverReceivedAtMs: 7_000,
      serverRepliedAtMs: 7_001,
      clientReceivedAtMs: 3_500,
    });
    const snapshot = estimator.snapshot();
    expect(snapshot.sampleCount).toBe(3);
    expect(snapshot.estimatedRttMs).toBeLessThanOrEqual(20);
  });

  it("12. Prefers low-latency samples when estimating offset", () => {
    const clock = createFakeRehearsalMonotonicClock(0);
    const estimator = createRehearsalLatencyEstimator({
      clock,
      policy: {
        maxSamples: 4,
        maxRoundTripMs: 5_000,
        outlierRoundTripMultiplier: 4,
        lowLatencyKeepRatio: 0.5,
        expiryMs: 30_000,
        minSamplesForConfidence: 2,
      },
    });
    estimator.ingest(validSample());
    estimator.ingest({
      clientOriginatedAtMs: 2_000,
      serverReceivedAtMs: 6_100,
      serverRepliedAtMs: 6_102,
      clientReceivedAtMs: 2_120,
    });
    const snapshot = estimator.snapshot();
    expect(snapshot.estimatedOffsetMs).toBe(3_991);
    expect(snapshot.estimatedRttMs).toBe(18);
  });

  it("13. Reports jitter from spread of accepted round-trip samples", () => {
    const clock = createFakeRehearsalMonotonicClock(0);
    const estimator = createRehearsalLatencyEstimator({
      clock,
      policy: {
        maxSamples: 4,
        maxRoundTripMs: 5_000,
        outlierRoundTripMultiplier: 2,
        lowLatencyKeepRatio: 1,
        expiryMs: 30_000,
        minSamplesForConfidence: 1,
      },
    });
    estimator.ingest(validSample());
    estimator.ingest({
      clientOriginatedAtMs: 2_000,
      serverReceivedAtMs: 6_000,
      serverRepliedAtMs: 6_002,
      clientReceivedAtMs: 2_040,
    });
    const snapshot = estimator.snapshot();
    expect(snapshot.jitterMs).toBeGreaterThan(0);
  });

  it("14. Increases confidence as more valid samples arrive", () => {
    const clock = createFakeRehearsalMonotonicClock(0);
    const estimator = createRehearsalLatencyEstimator({ clock });
    const first = estimator.ingest(validSample());
    estimator.ingest({
      clientOriginatedAtMs: 2_000,
      serverReceivedAtMs: 6_000,
      serverRepliedAtMs: 6_002,
      clientReceivedAtMs: 2_020,
    });
    const third = estimator.ingest({
      clientOriginatedAtMs: 3_000,
      serverReceivedAtMs: 7_000,
      serverRepliedAtMs: 7_002,
      clientReceivedAtMs: 3_020,
    });
    expect(first.ok && third.ok).toBe(true);
    if (first.ok && third.ok) {
      expect(third.snapshot.confidence).toBeGreaterThan(first.snapshot.confidence);
    }
  });

  it("15. Marks snapshots stale after freshness expiry", () => {
    const clock = createFakeRehearsalMonotonicClock(0);
    const estimator = createRehearsalLatencyEstimator({
      clock,
      policy: {
        maxSamples: 4,
        maxRoundTripMs: 5_000,
        outlierRoundTripMultiplier: 2,
        lowLatencyKeepRatio: 1,
        expiryMs: 1_000,
        minSamplesForConfidence: 1,
      },
    });
    estimator.ingest(validSample());
    clock.advanceMs(1_500);
    const snapshot = estimator.snapshot();
    expect(snapshot.fresh).toBe(false);
    expect(snapshot.confidence).toBe(0);
  });

  it("16. Exposes only derived sync snapshots without raw samples or randomness", () => {
    const client = createFakeRehearsalMonotonicClock(1_000);
    const server = createFakeRehearsalMonotonicClock(8_000);
    const sample = createRehearsalClockSyncSample({
      clientClock: client,
      serverClock: server,
      serverProcessingMs: 1,
      returnDelayMs: 20,
    });
    const clock = createFakeRehearsalMonotonicClock(0);
    const estimator = createRehearsalLatencyEstimator({ clock });
    const result = estimator.ingest(sample);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(rehearsalClockSyncSnapshotIsSerializable(result.snapshot)).toBe(true);
    expect(
      mapClientMonotonicToEstimatedServerMs(
        client.nowMs(),
        result.snapshot.estimatedOffsetMs
      )
    ).toBeGreaterThan(client.nowMs());

    const sources = [
      "src/lib/collaboration/rehearsal/clockSync.ts",
      "src/lib/collaboration/rehearsal/latencyEstimator.ts",
    ];
    for (const file of sources) {
      const source = readFileSync(resolve(process.cwd(), file), "utf8");
      expect(source).not.toMatch(/\bMath\.random\s*\(/);
      expect(source).not.toMatch(/\bperformance\.now\s*\(/);
      expect(source).not.toMatch(/\bDate\.now\s*\(/);
    }
  });
});
