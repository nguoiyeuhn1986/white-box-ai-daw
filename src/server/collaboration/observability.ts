/**
 * Phase 9.9 / 10.8 — Content-free collaboration metrics and operational events.
 */

import { deepFreezeCanonical } from "@/lib/collaboration";
import {
  redactCollaborationOperationalMetadata,
} from "./security";

export const DEFAULT_COLLABORATION_MAX_RECENT_EVENTS = 500 as const;

const FORBIDDEN_OPERATIONAL_VALUE =
  /(postgresql?:\/\/|redis:\/\/|mongodb:\/\/|bearer\s+|eyj[a-z0-9_-]*\.[a-z0-9._-]+\.[a-z0-9._-]+|-----begin\s+[a-z\s]+key-----)/i;

export type CollaborationMetricName =
  | "connections.opened"
  | "connections.closed"
  | "operations.accepted"
  | "operations.duplicate"
  | "operations.rejected"
  | "operations.quarantined"
  | "replays.completed"
  | "checkpoints.completed"
  | "rate_limits.triggered";

export type CollaborationOperationalEvent = Readonly<{
  name: string;
  severity: "info" | "warning" | "error";
  occurredAtUnixMs: number;
  projectId?: string;
  accountId?: string;
  metadata: Readonly<Record<string, string | number | boolean | null>>;
}>;

export type CollaborationObservabilitySnapshot = Readonly<{
  counters: Readonly<Record<CollaborationMetricName, number>>;
  ackLatencyMs: Readonly<{
    count: number;
    min: number;
    max: number;
    mean: number;
  }>;
  recentEvents: readonly CollaborationOperationalEvent[];
}>;

function sanitizeOperationalMetadataValues(
  value: Readonly<Record<string, unknown>>
): Readonly<Record<string, unknown>> {
  const sanitized: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === "string" && FORBIDDEN_OPERATIONAL_VALUE.test(item)) {
      sanitized[key] = "[REDACTED]";
      continue;
    }
    sanitized[key] = item;
  }
  return sanitized;
}

export function boundCollaborationOperationalEvents(
  events: readonly CollaborationOperationalEvent[],
  maxRecentEvents: number
): readonly CollaborationOperationalEvent[] {
  if (!Number.isSafeInteger(maxRecentEvents) || maxRecentEvents < 1) {
    throw new TypeError("maxRecentEvents must be positive");
  }
  return Object.freeze(events.slice(-maxRecentEvents));
}

const METRIC_NAMES: readonly CollaborationMetricName[] = [
  "connections.opened",
  "connections.closed",
  "operations.accepted",
  "operations.duplicate",
  "operations.rejected",
  "operations.quarantined",
  "replays.completed",
  "checkpoints.completed",
  "rate_limits.triggered",
];

export function createCollaborationObservability(input: {
  maxRecentEvents?: number;
} = {}) {
  const maxRecentEvents =
    input.maxRecentEvents ?? DEFAULT_COLLABORATION_MAX_RECENT_EVENTS;
  if (!Number.isSafeInteger(maxRecentEvents) || maxRecentEvents < 1) {
    throw new TypeError("maxRecentEvents must be positive");
  }
  const counters = Object.fromEntries(
    METRIC_NAMES.map((name) => [name, 0])
  ) as Record<CollaborationMetricName, number>;
  const latencies: number[] = [];
  let events: CollaborationOperationalEvent[] = [];

  return {
    increment(name: CollaborationMetricName, amount = 1) {
      if (!Number.isSafeInteger(amount) || amount < 1) {
        throw new TypeError("Metric increment must be positive");
      }
      counters[name] += amount;
    },

    observeAckLatency(latencyMs: number) {
      if (!Number.isFinite(latencyMs) || latencyMs < 0) {
        throw new TypeError("ACK latency must be finite and non-negative");
      }
      latencies.push(latencyMs);
      if (latencies.length > 10_000) latencies.shift();
    },

    event(inputEvent: {
      name: string;
      severity: CollaborationOperationalEvent["severity"];
      occurredAtUnixMs: number;
      projectId?: string;
      accountId?: string;
      metadata?: Readonly<Record<string, unknown>>;
    }) {
      const event: CollaborationOperationalEvent =
        deepFreezeCanonical({
          name: inputEvent.name.trim().slice(0, 120),
          severity: inputEvent.severity,
          occurredAtUnixMs: inputEvent.occurredAtUnixMs,
          ...(inputEvent.projectId
            ? { projectId: inputEvent.projectId.slice(0, 128) }
            : {}),
          ...(inputEvent.accountId
            ? { accountId: inputEvent.accountId.slice(0, 128) }
            : {}),
          metadata: redactCollaborationOperationalMetadata(
            sanitizeOperationalMetadataValues(inputEvent.metadata ?? {})
          ),
        });
      events = [...events, event].slice(-maxRecentEvents);
    },

    snapshot(): CollaborationObservabilitySnapshot {
      const sum = latencies.reduce((total, value) => total + value, 0);
      return deepFreezeCanonical({
        counters: { ...counters },
        ackLatencyMs: {
          count: latencies.length,
          min: latencies.length ? Math.min(...latencies) : 0,
          max: latencies.length ? Math.max(...latencies) : 0,
          mean: latencies.length ? sum / latencies.length : 0,
        },
        recentEvents: boundCollaborationOperationalEvents(events, maxRecentEvents),
      });
    },
  };
}

export type CollaborationObservability = ReturnType<
  typeof createCollaborationObservability
>;
