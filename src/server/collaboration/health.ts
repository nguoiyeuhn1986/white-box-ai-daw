/**
 * Phase 10.1 / 10.8 — Collaboration deployment health states and snapshots.
 */

import type { CollaborationDeploymentConfig } from "./deploymentConfig";

export type CollaborationHealthState =
  | "starting"
  | "ready"
  | "degraded"
  | "draining"
  | "stopped";

export type CollaborationHealthCheckStatus = "pass" | "warn" | "fail";

export type CollaborationHealthCheck = {
  readonly id: string;
  readonly status: CollaborationHealthCheckStatus;
  readonly message: string;
};

export type CollaborationHealthSnapshot = {
  readonly state: CollaborationHealthState;
  readonly nodeId: string;
  readonly environment: CollaborationDeploymentConfig["environment"];
  readonly checks: readonly CollaborationHealthCheck[];
  readonly updatedAt: string;
};

export type CollaborationHealthController = {
  readonly getSnapshot: () => CollaborationHealthSnapshot;
  readonly setState: (
    state: CollaborationHealthState
  ) => CollaborationHealthSnapshot;
  readonly upsertCheck: (
    id: string,
    status: CollaborationHealthCheckStatus,
    message: string
  ) => CollaborationHealthSnapshot;
  readonly removeCheck: (id: string) => CollaborationHealthSnapshot;
};

const HEALTH_MESSAGE_URL =
  /(postgresql?:\/\/|redis:\/\/|mongodb:\/\/)[^\s]+/gi;

export function sanitizeCollaborationHealthCheckMessage(message: string): string {
  return message
    .replace(HEALTH_MESSAGE_URL, "[redacted-url]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
}

export function extractCollaborationDegradedDependencies(
  checks: readonly CollaborationHealthCheck[]
): readonly CollaborationHealthCheck[] {
  return Object.freeze(
    checks
      .filter((check) => check.status === "warn" || check.status === "fail")
      .map((check) =>
        Object.freeze({
          id: check.id,
          status: check.status,
          message: sanitizeCollaborationHealthCheckMessage(check.message),
        })
      )
  );
}

export type CollaborationOperationsHealthView = Readonly<{
  state: CollaborationHealthState;
  nodeId: string;
  environment: CollaborationDeploymentConfig["environment"];
  updatedAt: string;
  checks: readonly CollaborationHealthCheck[];
}>;

export function projectCollaborationHealthForOperations(
  snapshot: CollaborationHealthSnapshot
): CollaborationOperationsHealthView {
  return Object.freeze({
    state: snapshot.state,
    nodeId: snapshot.nodeId,
    environment: snapshot.environment,
    updatedAt: snapshot.updatedAt,
    checks: Object.freeze(
      snapshot.checks.map((check) =>
        Object.freeze({
          id: check.id,
          status: check.status,
          message: sanitizeCollaborationHealthCheckMessage(check.message),
        })
      )
    ),
  });
}

type MutableHealthState = {
  state: CollaborationHealthState;
  checks: Map<string, CollaborationHealthCheck>;
  updatedAt: string;
};

function freezeSnapshot(
  config: CollaborationDeploymentConfig,
  mutable: MutableHealthState
): CollaborationHealthSnapshot {
  return Object.freeze({
    state: mutable.state,
    nodeId: config.nodeId,
    environment: config.environment,
    checks: Object.freeze(
      [...mutable.checks.values()].map((check) =>
        Object.freeze({
          id: check.id,
          status: check.status,
          message: check.message,
        })
      )
    ),
    updatedAt: mutable.updatedAt,
  });
}

export function buildDeploymentHealthChecks(
  config: CollaborationDeploymentConfig
): readonly CollaborationHealthCheck[] {
  return Object.freeze([
    Object.freeze({
      id: "config.node",
      status: "pass" as const,
      message: `Node ${config.nodeId} configured`,
    }),
    Object.freeze({
      id: "config.database",
      status: config.database.present ? ("pass" as const) : ("fail" as const),
      message: config.database.present
        ? `PostgreSQL configured (${config.database.scheme})`
        : "PostgreSQL is not configured",
    }),
    Object.freeze({
      id: "config.redis",
      status: config.redis.present ? ("pass" as const) : ("fail" as const),
      message: config.redis.present
        ? `Redis configured (${config.redis.scheme})`
        : "Redis is not configured",
    }),
    Object.freeze({
      id: "config.oidc",
      status: "pass" as const,
      message: "OIDC issuer and audience configured",
    }),
    Object.freeze({
      id: "config.public-ws",
      status: "pass" as const,
      message: "Public WebSocket endpoint configured",
    }),
  ]);
}

export function createCollaborationHealthController(input: {
  readonly config: CollaborationDeploymentConfig;
  readonly initialState?: CollaborationHealthState;
  readonly now?: () => string;
}): CollaborationHealthController {
  const now = input.now ?? (() => new Date().toISOString());
  const mutable: MutableHealthState = {
    state: input.initialState ?? "starting",
    checks: new Map(
      buildDeploymentHealthChecks(input.config).map((check) => [
        check.id,
        check,
      ])
    ),
    updatedAt: now(),
  };

  const getSnapshot = () => freezeSnapshot(input.config, mutable);

  return Object.freeze({
    getSnapshot,
    setState(state) {
      mutable.state = state;
      mutable.updatedAt = now();
      return getSnapshot();
    },
    upsertCheck(id, status, message) {
      mutable.checks.set(
        id,
        Object.freeze({
          id,
          status,
          message: sanitizeCollaborationHealthCheckMessage(message),
        })
      );
      mutable.updatedAt = now();
      return getSnapshot();
    },
    removeCheck(id) {
      mutable.checks.delete(id);
      mutable.updatedAt = now();
      return getSnapshot();
    },
  });
}

export function deriveHealthStateFromChecks(
  checks: readonly CollaborationHealthCheck[]
): CollaborationHealthState {
  if (checks.some((check) => check.status === "fail")) {
    return "degraded";
  }
  if (checks.some((check) => check.status === "warn")) {
    return "degraded";
  }
  return "ready";
}
