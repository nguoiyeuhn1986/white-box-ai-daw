/**
 * Phase 11.9 — Rehearsal observability and content-free metrics.
 */

import { deepFreezeCanonical } from "@/lib/collaboration";

export type RehearsalMetricBucket = "unknown" | "good" | "fair" | "poor" | "critical";

export type RehearsalMetricName =
  | "rehearsal.sessions.active"
  | "rehearsal.participants.joined"
  | "rehearsal.conductor.turnovers"
  | "rehearsal.controls.rejected"
  | "rehearsal.clock.rtt.good"
  | "rehearsal.clock.rtt.fair"
  | "rehearsal.clock.rtt.poor"
  | "rehearsal.clock.rtt.critical"
  | "rehearsal.clock.jitter.good"
  | "rehearsal.clock.jitter.fair"
  | "rehearsal.clock.jitter.poor"
  | "rehearsal.clock.jitter.critical"
  | "rehearsal.corrections.soft"
  | "rehearsal.corrections.hardResync"
  | "rehearsal.staleSource.pauses"
  | "rehearsal.fanout.gaps"
  | "rehearsal.recoveries.completed";

export type RehearsalObservabilitySnapshot = Readonly<{
  counters: Readonly<Record<RehearsalMetricName, number>>;
}>;

const METRIC_NAMES: readonly RehearsalMetricName[] = [
  "rehearsal.sessions.active",
  "rehearsal.participants.joined",
  "rehearsal.conductor.turnovers",
  "rehearsal.controls.rejected",
  "rehearsal.clock.rtt.good",
  "rehearsal.clock.rtt.fair",
  "rehearsal.clock.rtt.poor",
  "rehearsal.clock.rtt.critical",
  "rehearsal.clock.jitter.good",
  "rehearsal.clock.jitter.fair",
  "rehearsal.clock.jitter.poor",
  "rehearsal.clock.jitter.critical",
  "rehearsal.corrections.soft",
  "rehearsal.corrections.hardResync",
  "rehearsal.staleSource.pauses",
  "rehearsal.fanout.gaps",
  "rehearsal.recoveries.completed",
];

const FORBIDDEN_SNAPSHOT_TOKENS = [
  "score",
  "notation",
  "audio",
  "credential",
  "token",
  "password",
  "privatekey",
  "payload",
  "redis://",
  "postgresql://",
] as const;

function bucketMetric(
  prefix: "rehearsal.clock.rtt" | "rehearsal.clock.jitter",
  bucket: RehearsalMetricBucket
): RehearsalMetricName {
  return `${prefix}.${bucket}` as RehearsalMetricName;
}

export function createRehearsalObservability() {
  const counters = Object.fromEntries(
    METRIC_NAMES.map((name) => [name, 0])
  ) as Record<RehearsalMetricName, number>;

  return Object.freeze({
    increment(name: RehearsalMetricName, amount = 1) {
      if (!Number.isSafeInteger(amount) || amount < 1) {
        throw new TypeError("Metric increment must be a positive integer");
      }
      counters[name] += amount;
    },

    setGauge(name: RehearsalMetricName, value: number) {
      if (!Number.isSafeInteger(value) || value < 0) {
        throw new TypeError("Gauge value must be a non-negative integer");
      }
      counters[name] = value;
    },

    recordClockRttBucket(bucket: RehearsalMetricBucket) {
      counters[bucketMetric("rehearsal.clock.rtt", bucket)] += 1;
    },

    recordClockJitterBucket(bucket: RehearsalMetricBucket) {
      counters[bucketMetric("rehearsal.clock.jitter", bucket)] += 1;
    },

    snapshot(): RehearsalObservabilitySnapshot {
      return deepFreezeCanonical({
        counters: Object.freeze({ ...counters }),
      });
    },
  });
}

export type RehearsalObservability = ReturnType<typeof createRehearsalObservability>;

export function rehearsalObservabilitySnapshotIsContentFree(
  snapshot: RehearsalObservabilitySnapshot
): boolean {
  const serialized = JSON.stringify(snapshot).toLowerCase();
  return !FORBIDDEN_SNAPSHOT_TOKENS.some((token) => serialized.includes(token));
}

export function projectRehearsalOperationsCounters(
  snapshot: RehearsalObservabilitySnapshot
): Readonly<{
  activeSessions: number;
  joinedParticipants: number;
  conductorTurnovers: number;
  rejectedControls: number;
  softCorrections: number;
  hardResyncs: number;
  staleSourcePauses: number;
  fanoutGaps: number;
  sessionRecoveries: number;
}> {
  return deepFreezeCanonical({
    activeSessions: snapshot.counters["rehearsal.sessions.active"],
    joinedParticipants: snapshot.counters["rehearsal.participants.joined"],
    conductorTurnovers: snapshot.counters["rehearsal.conductor.turnovers"],
    rejectedControls: snapshot.counters["rehearsal.controls.rejected"],
    softCorrections: snapshot.counters["rehearsal.corrections.soft"],
    hardResyncs: snapshot.counters["rehearsal.corrections.hardResync"],
    staleSourcePauses: snapshot.counters["rehearsal.staleSource.pauses"],
    fanoutGaps: snapshot.counters["rehearsal.fanout.gaps"],
    sessionRecoveries: snapshot.counters["rehearsal.recoveries.completed"],
  });
}
