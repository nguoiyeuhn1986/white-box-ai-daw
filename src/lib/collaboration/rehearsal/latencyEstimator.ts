/**
 * Phase 11.3 — Bounded rehearsal latency and clock-offset estimator.
 */

import { deepFreezeCanonical } from "../canonicalJson";
import {
  validateRehearsalClockSyncSample,
  type RehearsalClockSyncSample,
  type RehearsalMonotonicClock,
} from "./clockSync";

export type RehearsalClockSyncPolicy = Readonly<{
  maxSamples: number;
  maxRoundTripMs: number;
  outlierRoundTripMultiplier: number;
  lowLatencyKeepRatio: number;
  expiryMs: number;
  minSamplesForConfidence: number;
}>;

export const DEFAULT_REHEARSAL_CLOCK_SYNC_POLICY: RehearsalClockSyncPolicy =
  Object.freeze({
    maxSamples: 8,
    maxRoundTripMs: 5_000,
    outlierRoundTripMultiplier: 2,
    lowLatencyKeepRatio: 0.5,
    expiryMs: 30_000,
    minSamplesForConfidence: 3,
  });

export type RehearsalClockSyncSnapshot = Readonly<{
  estimatedOffsetMs: number;
  estimatedRttMs: number;
  jitterMs: number;
  confidence: number;
  sampleCount: number;
  lastUpdatedMonotonicMs: number;
  fresh: boolean;
}>;

export type RehearsalClockSyncIngestResult =
  | Readonly<{ ok: true; snapshot: RehearsalClockSyncSnapshot }>
  | Readonly<{
      ok: false;
      code: string;
      message: string;
      snapshot: RehearsalClockSyncSnapshot;
    }>;

type DerivedClockSyncSample = Readonly<{
  offsetMs: number;
  roundTripMs: number;
}>;

export type RehearsalLatencyEstimator = Readonly<{
  ingest(sample: RehearsalClockSyncSample): RehearsalClockSyncIngestResult;
  snapshot(nowMonotonicMs?: number): RehearsalClockSyncSnapshot;
  reset(): void;
}>;

function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1]! + sorted[mid]!) / 2;
  }
  return sorted[mid]!;
}

function meanAbsoluteDeviation(values: readonly number[], center: number): number {
  if (values.length === 0) return 0;
  const deviations = values.map((value) => Math.abs(value - center));
  return median(deviations);
}

function keepLowLatencySamples(
  samples: readonly DerivedClockSyncSample[],
  keepRatio: number
): readonly DerivedClockSyncSample[] {
  if (samples.length === 0) return samples;
  const sorted = [...samples].sort(
    (left, right) => left.roundTripMs - right.roundTripMs
  );
  const keepCount = Math.max(
    1,
    Math.ceil(sorted.length * Math.min(1, Math.max(keepRatio, 0)))
  );
  return sorted.slice(0, keepCount);
}

function rejectOutliers(
  samples: readonly DerivedClockSyncSample[],
  multiplier: number
): readonly DerivedClockSyncSample[] {
  if (samples.length < 3) return samples;
  const baseline = median(samples.map((sample) => sample.roundTripMs));
  const threshold = baseline * multiplier;
  const filtered = samples.filter((sample) => sample.roundTripMs <= threshold);
  return filtered.length > 0 ? filtered : samples;
}

function buildSnapshot(input: {
  samples: readonly DerivedClockSyncSample[];
  policy: RehearsalClockSyncPolicy;
  lastUpdatedMonotonicMs: number;
  nowMonotonicMs: number;
}): RehearsalClockSyncSnapshot {
  const ageMs = input.nowMonotonicMs - input.lastUpdatedMonotonicMs;
  const fresh =
    input.samples.length > 0 &&
    ageMs >= 0 &&
    ageMs <= input.policy.expiryMs;

  if (input.samples.length === 0) {
    return deepFreezeCanonical({
      estimatedOffsetMs: 0,
      estimatedRttMs: 0,
      jitterMs: 0,
      confidence: 0,
      sampleCount: 0,
      lastUpdatedMonotonicMs: input.lastUpdatedMonotonicMs,
      fresh: false,
    });
  }

  const withoutOutliers = rejectOutliers(
    input.samples,
    input.policy.outlierRoundTripMultiplier
  );
  const selected = keepLowLatencySamples(
    withoutOutliers,
    input.policy.lowLatencyKeepRatio
  );
  const roundTrips = selected.map((sample) => sample.roundTripMs);
  const offsets = selected.map((sample) => sample.offsetMs);
  const estimatedRttMs = roundTrips[0] ?? 0;
  const estimatedOffsetMs = median(offsets);
  const jitterMs =
    roundTrips.length > 1
      ? Math.max(...roundTrips) - Math.min(...roundTrips)
      : 0;
  const countFactor = Math.min(
    1,
    input.samples.length / input.policy.minSamplesForConfidence
  );
  const freshnessFactor = fresh
    ? 1 - ageMs / input.policy.expiryMs
    : 0;
  const spreadPenalty =
    estimatedRttMs > 0
      ? Math.max(
          0,
          1 - meanAbsoluteDeviation(roundTrips, estimatedRttMs) / estimatedRttMs
        )
      : 0;
  const confidence = Math.min(
    1,
    Math.max(0, countFactor * freshnessFactor * spreadPenalty)
  );

  return deepFreezeCanonical({
    estimatedOffsetMs,
    estimatedRttMs,
    jitterMs,
    confidence,
    sampleCount: input.samples.length,
    lastUpdatedMonotonicMs: input.lastUpdatedMonotonicMs,
    fresh,
  });
}

export function createRehearsalLatencyEstimator(input: {
  clock: RehearsalMonotonicClock;
  policy?: RehearsalClockSyncPolicy;
}): RehearsalLatencyEstimator {
  const policy = input.policy ?? DEFAULT_REHEARSAL_CLOCK_SYNC_POLICY;
  let samples: DerivedClockSyncSample[] = [];
  let lastUpdatedMonotonicMs = 0;

  const snapshot = (nowMonotonicMs = input.clock.nowMs()) =>
    buildSnapshot({
      samples,
      policy,
      lastUpdatedMonotonicMs,
      nowMonotonicMs,
    });

  return Object.freeze({
    ingest(sample) {
      const validated = validateRehearsalClockSyncSample(sample);
      const current = snapshot();
      if (!validated.ok) {
        return {
          ok: false,
          code: validated.code,
          message: validated.message,
          snapshot: current,
        };
      }
      if (validated.metrics.roundTripMs > policy.maxRoundTripMs) {
        return {
          ok: false,
          code: "ROUND_TRIP_TOO_HIGH",
          message: "Round-trip time exceeds rehearsal sync policy",
          snapshot: current,
        };
      }

      samples = [
        ...samples,
        {
          offsetMs: validated.metrics.offsetMs,
          roundTripMs: validated.metrics.roundTripMs,
        },
      ].slice(-policy.maxSamples);
      lastUpdatedMonotonicMs = input.clock.nowMs();
      const next = snapshot();
      return { ok: true, snapshot: next };
    },

    snapshot,

    reset() {
      samples = [];
      lastUpdatedMonotonicMs = 0;
    },
  });
}

export function rehearsalClockSyncSnapshotIsSerializable(
  snapshot: RehearsalClockSyncSnapshot
): boolean {
  return (
    !("clientOriginatedAtMs" in snapshot) &&
    !("serverReceivedAtMs" in snapshot) &&
    !("serverRepliedAtMs" in snapshot) &&
    !("clientReceivedAtMs" in snapshot) &&
    !("rawSamples" in snapshot)
  );
}
