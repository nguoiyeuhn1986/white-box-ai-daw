/**
 * Phase 10.8 — Production operations surface for collaboration services.
 *
 * Immutable, redacted operational projection. No admin mutation UI or React code.
 */

import { deepFreezeCanonical, stableJsonStringify } from "@/lib/collaboration";
import type { CollaborationHealthSnapshot, CollaborationHealthState } from "./health";
import {
  extractCollaborationDegradedDependencies,
  projectCollaborationHealthForOperations,
} from "./health";
import type {
  CollaborationObservabilitySnapshot,
  CollaborationOperationalEvent,
} from "./observability";
import { boundCollaborationOperationalEvents } from "./observability";
import { projectRehearsalOperationsCounters } from "./rehearsal/observability";

export const DEFAULT_COLLABORATION_OPERATIONS_SURFACE_MAX_EVENTS = 100 as const;

const FORBIDDEN_SURFACE_SUBSTRINGS = [
  "postgresql://",
  "postgres://",
  "redis://",
  "bearer ",
  "authorization:",
  "set-cookie",
  "jwt",
  "eyj",
  '"d":',
  "private_key",
  "public_key",
  "invitation_token",
  "token_digest",
  "notationpayload",
  "scorepayload",
] as const;

export type CollaborationProductionConnectionCounts = Readonly<{
  open: number;
}>;

export type CollaborationProductionRejectionCounts = Readonly<{
  rejected: number;
  rateLimited: number;
  quarantined: number;
}>;

export type CollaborationProductionSchemaCompatibility = Readonly<{
  expectedVersion: number;
  actualVersion: number;
  compatible: boolean;
}>;

export type CollaborationProductionDegradedDependency = Readonly<{
  id: string;
  status: "warn" | "fail";
  message: string;
}>;

export type CollaborationProductionOperationsSurface = Readonly<{
  generatedAtUnixMs: number;
  nodeId: string;
  deploymentHealth: ReturnType<typeof projectCollaborationHealthForOperations>;
  connectionCounts: CollaborationProductionConnectionCounts;
  degradedDependencies: readonly CollaborationProductionDegradedDependency[];
  replayLagMs: number;
  latestCheckpointAgeMs: number | null;
  rejectionCounts: CollaborationProductionRejectionCounts;
  fanoutGapCount: number;
  rehearsalCounters?: ReturnType<typeof projectRehearsalOperationsCounters>;
  drainStatus: CollaborationHealthState;
  schemaCompatibility: CollaborationProductionSchemaCompatibility;
  recentEvents: readonly CollaborationOperationalEvent[];
}>;

export type CollaborationProductionOperationsRuntimeStats = Readonly<{
  connectionOpen?: number;
  replayLagMs?: number;
  latestCheckpointCommittedAtUnixMs?: number | null;
  fanoutGapCount?: number;
  rehearsalCounters?: ReturnType<typeof projectRehearsalOperationsCounters>;
}>;

export function projectCollaborationRejectionCounts(
  observability: CollaborationObservabilitySnapshot
): CollaborationProductionRejectionCounts {
  return Object.freeze({
    rejected: observability.counters["operations.rejected"],
    rateLimited: observability.counters["rate_limits.triggered"],
    quarantined: observability.counters["operations.quarantined"],
  });
}

export function projectCollaborationSchemaCompatibility(input: {
  expectedVersion: number;
  actualVersion: number;
}): CollaborationProductionSchemaCompatibility {
  return Object.freeze({
    expectedVersion: input.expectedVersion,
    actualVersion: input.actualVersion,
    compatible: input.expectedVersion === input.actualVersion,
  });
}

export function projectCollaborationProductionOperationsSurface(input: {
  nowUnixMs: number;
  health: CollaborationHealthSnapshot;
  observability: CollaborationObservabilitySnapshot;
  expectedSchemaVersion: number;
  actualSchemaVersion: number;
  runtime?: CollaborationProductionOperationsRuntimeStats;
  maxRecentEvents?: number;
}): CollaborationProductionOperationsSurface {
  const maxRecentEvents =
    input.maxRecentEvents ?? DEFAULT_COLLABORATION_OPERATIONS_SURFACE_MAX_EVENTS;
  const runtime = input.runtime ?? {};
  const connectionOpen = runtime.connectionOpen ?? 0;
  if (!Number.isSafeInteger(connectionOpen) || connectionOpen < 0) {
    throw new TypeError("connectionOpen must be a non-negative integer");
  }
  const replayLagMs = runtime.replayLagMs ?? 0;
  if (!Number.isFinite(replayLagMs) || replayLagMs < 0) {
    throw new TypeError("replayLagMs must be finite and non-negative");
  }
  const fanoutGapCount = runtime.fanoutGapCount ?? 0;
  if (!Number.isSafeInteger(fanoutGapCount) || fanoutGapCount < 0) {
    throw new TypeError("fanoutGapCount must be a non-negative integer");
  }
  const latestCheckpointCommittedAtUnixMs =
    runtime.latestCheckpointCommittedAtUnixMs ?? null;
  const latestCheckpointAgeMs =
    latestCheckpointCommittedAtUnixMs === null
      ? null
      : Math.max(0, input.nowUnixMs - latestCheckpointCommittedAtUnixMs);

  const degradedDependencies = extractCollaborationDegradedDependencies(
    input.health.checks
  ).map((check) =>
    Object.freeze({
      id: check.id,
      status: check.status === "fail" ? ("fail" as const) : ("warn" as const),
      message: check.message,
    })
  );

  return deepFreezeCanonical({
    generatedAtUnixMs: input.nowUnixMs,
    nodeId: input.health.nodeId,
    deploymentHealth: projectCollaborationHealthForOperations(input.health),
    connectionCounts: Object.freeze({ open: connectionOpen }),
    degradedDependencies: Object.freeze(degradedDependencies),
    replayLagMs,
    latestCheckpointAgeMs,
    rejectionCounts: projectCollaborationRejectionCounts(input.observability),
    fanoutGapCount,
    ...(runtime.rehearsalCounters
      ? { rehearsalCounters: runtime.rehearsalCounters }
      : {}),
    drainStatus: input.health.state,
    schemaCompatibility: projectCollaborationSchemaCompatibility({
      expectedVersion: input.expectedSchemaVersion,
      actualVersion: input.actualSchemaVersion,
    }),
    recentEvents: boundCollaborationOperationalEvents(
      input.observability.recentEvents,
      maxRecentEvents
    ),
  });
}

export function scanCollaborationProductionOperationsSurface(
  surface: CollaborationProductionOperationsSurface
): readonly string[] {
  const serialized = stableJsonStringify(surface).toLowerCase();
  const issues: string[] = [];
  for (const token of FORBIDDEN_SURFACE_SUBSTRINGS) {
    if (serialized.includes(token)) {
      issues.push(`Forbidden operations surface content detected: ${token}`);
    }
  }
  return Object.freeze(issues);
}

export function createCollaborationProductionOperationsCollector(input: {
  healthController: {
    getSnapshot: () => CollaborationHealthSnapshot;
  };
  observability: {
    snapshot: () => CollaborationObservabilitySnapshot;
  };
  expectedSchemaVersion: number;
  actualSchemaVersion: number;
  maxRecentEvents?: number;
}) {
  let runtimeStats: CollaborationProductionOperationsRuntimeStats =
    Object.freeze({});

  return Object.freeze({
    setRuntimeStats(stats: CollaborationProductionOperationsRuntimeStats) {
      runtimeStats = Object.freeze({ ...stats });
    },
    snapshot(nowUnixMs: number): CollaborationProductionOperationsSurface {
      return projectCollaborationProductionOperationsSurface({
        nowUnixMs,
        health: input.healthController.getSnapshot(),
        observability: input.observability.snapshot(),
        expectedSchemaVersion: input.expectedSchemaVersion,
        actualSchemaVersion: input.actualSchemaVersion,
        runtime: runtimeStats,
        maxRecentEvents: input.maxRecentEvents,
      });
    },
  });
}
