/**
 * Phase 11.3 — NTP-style rehearsal clock synchronization samples.
 *
 * Client and server each use independent monotonic clocks. Samples never assume
 * a shared wall clock.
 */

import { deepFreezeCanonical } from "../canonicalJson";

export interface RehearsalMonotonicClock {
  nowMs(): number;
}

export class FakeRehearsalMonotonicClock implements RehearsalMonotonicClock {
  private currentMs = 0;

  nowMs(): number {
    return this.currentMs;
  }

  setMs(value: number): void {
    if (!Number.isFinite(value) || value < 0) {
      throw new TypeError("monotonic clock value must be a finite non-negative number");
    }
    this.currentMs = value;
  }

  advanceMs(deltaMs: number): void {
    if (!Number.isFinite(deltaMs) || deltaMs < 0) {
      throw new TypeError("monotonic clock advance must be a finite non-negative number");
    }
    this.currentMs += deltaMs;
  }
}

export function createFakeRehearsalMonotonicClock(
  initialMs = 0
): FakeRehearsalMonotonicClock {
  const clock = new FakeRehearsalMonotonicClock();
  clock.setMs(initialMs);
  return clock;
}

export type RehearsalClockSyncSample = Readonly<{
  clientOriginatedAtMs: number;
  serverReceivedAtMs: number;
  serverRepliedAtMs: number;
  clientReceivedAtMs: number;
}>;

export type RehearsalClockSyncMetrics = Readonly<{
  roundTripMs: number;
  offsetMs: number;
  serverProcessingMs: number;
}>;

export type RehearsalClockSyncValidationCode =
  | "NON_FINITE_TIMESTAMP"
  | "NEGATIVE_TIMESTAMP"
  | "INVALID_SERVER_PROCESSING"
  | "CLIENT_RECEIVE_BEFORE_SEND"
  | "NEGATIVE_ROUND_TRIP"
  | "ROUND_TRIP_OVERFLOW";

export type RehearsalClockSyncValidationResult =
  | Readonly<{ ok: true; metrics: RehearsalClockSyncMetrics }>
  | Readonly<{
      ok: false;
      code: RehearsalClockSyncValidationCode;
      message: string;
    }>;

function assertMonotonicTimestamp(
  value: number,
  label: string
): RehearsalClockSyncValidationResult | null {
  if (!Number.isFinite(value)) {
    return {
      ok: false,
      code: "NON_FINITE_TIMESTAMP",
      message: `${label} must be finite`,
    };
  }
  if (value < 0) {
    return {
      ok: false,
      code: "NEGATIVE_TIMESTAMP",
      message: `${label} must be non-negative`,
    };
  }
  return null;
}

export function validateRehearsalClockSyncSample(
  sample: RehearsalClockSyncSample
): RehearsalClockSyncValidationResult {
  for (const [label, value] of [
    ["clientOriginatedAtMs", sample.clientOriginatedAtMs],
    ["serverReceivedAtMs", sample.serverReceivedAtMs],
    ["serverRepliedAtMs", sample.serverRepliedAtMs],
    ["clientReceivedAtMs", sample.clientReceivedAtMs],
  ] as const) {
    const issue = assertMonotonicTimestamp(value, label);
    if (issue) return issue;
  }

  const serverProcessingMs =
    sample.serverRepliedAtMs - sample.serverReceivedAtMs;
  if (!Number.isFinite(serverProcessingMs) || serverProcessingMs < 0) {
    return {
      ok: false,
      code: "INVALID_SERVER_PROCESSING",
      message: "Server reply must not precede server receive",
    };
  }

  const clientFlightMs =
    sample.clientReceivedAtMs - sample.clientOriginatedAtMs;
  if (!Number.isFinite(clientFlightMs) || clientFlightMs < 0) {
    return {
      ok: false,
      code: "CLIENT_RECEIVE_BEFORE_SEND",
      message: "Client receive must not precede client send",
    };
  }

  const roundTripMs = clientFlightMs - serverProcessingMs;
  if (!Number.isFinite(roundTripMs) || roundTripMs < 0) {
    return {
      ok: false,
      code: "NEGATIVE_ROUND_TRIP",
      message: "Round-trip time cannot be negative",
    };
  }
  if (roundTripMs > Number.MAX_SAFE_INTEGER) {
    return {
      ok: false,
      code: "ROUND_TRIP_OVERFLOW",
      message: "Round-trip time exceeds safe bounds",
    };
  }

  const offsetMs =
    (sample.serverReceivedAtMs -
      sample.clientOriginatedAtMs +
      (sample.serverRepliedAtMs - sample.clientReceivedAtMs)) /
    2;
  if (!Number.isFinite(offsetMs)) {
    return {
      ok: false,
      code: "NON_FINITE_TIMESTAMP",
      message: "Derived clock offset is not finite",
    };
  }

  return {
    ok: true,
    metrics: deepFreezeCanonical({
      roundTripMs,
      offsetMs,
      serverProcessingMs,
    }),
  };
}

export function createRehearsalClockSyncSample(input: {
  clientClock: FakeRehearsalMonotonicClock;
  serverClock: FakeRehearsalMonotonicClock;
  clientOriginatedAtMs?: number;
  serverProcessingMs?: number;
  returnDelayMs?: number;
}): RehearsalClockSyncSample {
  const clientOriginatedAtMs =
    input.clientOriginatedAtMs ?? input.clientClock.nowMs();
  const serverReceivedAtMs = input.serverClock.nowMs();
  const serverProcessingMs = input.serverProcessingMs ?? 0;
  input.serverClock.advanceMs(serverProcessingMs);
  const serverRepliedAtMs = input.serverClock.nowMs();
  input.clientClock.advanceMs(input.returnDelayMs ?? 0);
  const clientReceivedAtMs = input.clientClock.nowMs();
  return deepFreezeCanonical({
    clientOriginatedAtMs,
    serverReceivedAtMs,
    serverRepliedAtMs,
    clientReceivedAtMs,
  });
}

export function mapClientMonotonicToEstimatedServerMs(
  clientMonotonicMs: number,
  estimatedOffsetMs: number
): number {
  if (!Number.isFinite(clientMonotonicMs) || !Number.isFinite(estimatedOffsetMs)) {
    throw new TypeError("clock mapping requires finite inputs");
  }
  return clientMonotonicMs + estimatedOffsetMs;
}
