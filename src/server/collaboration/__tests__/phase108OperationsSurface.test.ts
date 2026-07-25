/**
 * Phase 10.8 — Production operations surface gate.
 *
 * Run: npx vitest run src/server/collaboration/__tests__/phase108OperationsSurface.test.ts
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  COLLABORATION_DEPLOYMENT_ENV_KEYS,
  COLLABORATION_POSTGRES_SCHEMA_VERSION,
  createCollaborationHealthController,
  createCollaborationObservability,
  createCollaborationProductionOperationsCollector,
  extractCollaborationDegradedDependencies,
  parseDeploymentConfig,
  projectCollaborationProductionOperationsSurface,
  sanitizeCollaborationHealthCheckMessage,
  scanCollaborationProductionOperationsSurface,
} from "@/server/collaboration";

const KEYS = COLLABORATION_DEPLOYMENT_ENV_KEYS;
const NOW = 1_850_000_000_000;

function deploymentConfig() {
  const result = parseDeploymentConfig({
    [KEYS.NODE_ID]: "node-ops-1",
    [KEYS.ENVIRONMENT]: "production",
    [KEYS.ALLOWED_ORIGINS]: "https://app.example.com",
    [KEYS.PUBLIC_WS_URL]: "wss://collab.example.com/ws",
    [KEYS.DATABASE_URL]:
      "postgresql://collab:prod-secret@db.example.com:5432/collab",
    [KEYS.REDIS_URL]: "rediss://redis.example.com:6379",
    [KEYS.OIDC_ISSUER]: "https://issuer.example.com",
    [KEYS.OIDC_AUDIENCE]: "collaboration",
    [KEYS.OPERATION_TIMEOUT_MS]: "45000",
    [KEYS.CONNECTION_TIMEOUT_MS]: "15000",
    [KEYS.MAX_CONNECTIONS]: "2048",
    [KEYS.MAX_ROOMS]: "512",
    [KEYS.MAX_CLIENTS_PER_ROOM]: "64",
  });
  if (!result.config) throw new Error("deployment config fixture invalid");
  return result.config;
}

describe("Phase 10.8 production operations surface", () => {
  it("1. Projects deployment health, node ID, and runtime counters immutably", () => {
    const config = deploymentConfig();
    const health = createCollaborationHealthController({
      config,
      initialState: "ready",
      now: () => "2026-07-25T02:00:00.000Z",
    });
    const observability = createCollaborationObservability({ maxRecentEvents: 5 });
    observability.increment("operations.rejected", 2);
    observability.increment("rate_limits.triggered", 3);
    observability.increment("operations.quarantined", 1);
    const surface = projectCollaborationProductionOperationsSurface({
      nowUnixMs: NOW,
      health: health.getSnapshot(),
      observability: observability.snapshot(),
      expectedSchemaVersion: COLLABORATION_POSTGRES_SCHEMA_VERSION,
      actualSchemaVersion: COLLABORATION_POSTGRES_SCHEMA_VERSION,
      runtime: {
        connectionOpen: 12,
        replayLagMs: 250,
        latestCheckpointCommittedAtUnixMs: NOW - 4_000,
        fanoutGapCount: 2,
      },
      maxRecentEvents: 3,
    });
    expect(Object.isFrozen(surface)).toBe(true);
    expect(surface.nodeId).toBe("node-ops-1");
    expect(surface.deploymentHealth.state).toBe("ready");
    expect(surface.connectionCounts.open).toBe(12);
    expect(surface.replayLagMs).toBe(250);
    expect(surface.latestCheckpointAgeMs).toBe(4_000);
    expect(surface.fanoutGapCount).toBe(2);
    expect(surface.rejectionCounts).toEqual({
      rejected: 2,
      rateLimited: 3,
      quarantined: 1,
    });
    expect(surface.schemaCompatibility.compatible).toBe(true);
  });

  it("2. Lists degraded dependencies without exposing connection URLs", () => {
    const config = deploymentConfig();
    const health = createCollaborationHealthController({
      config,
      now: () => "2026-07-25T02:00:00.000Z",
    });
    health.upsertCheck(
      "runtime.fanout.redis",
      "warn",
      "Redis disconnected at redis://cache.example.test:6379"
    );
    health.setState("degraded");
    const degraded = extractCollaborationDegradedDependencies(
      health.getSnapshot().checks
    );
    expect(degraded.length).toBeGreaterThan(0);
    expect(JSON.stringify(degraded)).not.toContain("redis://");
    expect(sanitizeCollaborationHealthCheckMessage(
      "Redis disconnected at redis://cache.example.test:6379"
    )).toContain("[redacted-url]");
  });

  it("3. Redacts sensitive operational event metadata before storage", () => {
    const observability = createCollaborationObservability();
    observability.event({
      name: "rejected",
      severity: "warning",
      occurredAtUnixMs: NOW,
      metadata: {
        notationPayload: "private-score",
        databaseUrl: "postgresql://user:secret@db.example.test/app",
        operationId: "op-safe",
      },
    });
    const snapshot = observability.snapshot();
    const serialized = JSON.stringify(snapshot);
    expect(serialized).not.toContain("private-score");
    expect(serialized).not.toContain("postgresql://");
    expect(snapshot.recentEvents[0]?.metadata.operationId).toBe("op-safe");
  });

  it("4. Bounds recent events in the operations surface projection", () => {
    const observability = createCollaborationObservability({ maxRecentEvents: 20 });
    for (let index = 0; index < 10; index += 1) {
      observability.event({
        name: `event-${index}`,
        severity: "info",
        occurredAtUnixMs: NOW + index,
        metadata: { index },
      });
    }
    const surface = projectCollaborationProductionOperationsSurface({
      nowUnixMs: NOW,
      health: createCollaborationHealthController({
        config: deploymentConfig(),
        now: () => "2026-07-25T02:00:00.000Z",
      }).getSnapshot(),
      observability: observability.snapshot(),
      expectedSchemaVersion: COLLABORATION_POSTGRES_SCHEMA_VERSION,
      actualSchemaVersion: COLLABORATION_POSTGRES_SCHEMA_VERSION,
      maxRecentEvents: 4,
    });
    expect(surface.recentEvents).toHaveLength(4);
    expect(surface.recentEvents[0]?.name).toBe("event-6");
  });

  it("5. Exposes drain status and schema incompatibility", () => {
    const health = createCollaborationHealthController({
      config: deploymentConfig(),
      initialState: "draining",
      now: () => "2026-07-25T02:00:00.000Z",
    });
    const surface = projectCollaborationProductionOperationsSurface({
      nowUnixMs: NOW,
      health: health.getSnapshot(),
      observability: createCollaborationObservability().snapshot(),
      expectedSchemaVersion: 3,
      actualSchemaVersion: 2,
    });
    expect(surface.drainStatus).toBe("draining");
    expect(surface.schemaCompatibility.compatible).toBe(false);
  });

  it("6. Rejects forbidden content in the projected surface", () => {
    const config = deploymentConfig();
    const health = createCollaborationHealthController({
      config,
      now: () => "2026-07-25T02:00:00.000Z",
    });
    const observability = createCollaborationObservability();
    const surface = projectCollaborationProductionOperationsSurface({
      nowUnixMs: NOW,
      health: health.getSnapshot(),
      observability: observability.snapshot(),
      expectedSchemaVersion: COLLABORATION_POSTGRES_SCHEMA_VERSION,
      actualSchemaVersion: COLLABORATION_POSTGRES_SCHEMA_VERSION,
    });
    expect(scanCollaborationProductionOperationsSurface(surface)).toEqual([]);
    expect(JSON.stringify(surface)).not.toMatch(
      /postgresql:\/\/|redis:\/\/|bearer |invitation_token|private_key/i
    );
  });

  it("7. Collector updates runtime stats without mutation endpoints", () => {
    const config = deploymentConfig();
    const health = createCollaborationHealthController({
      config,
      now: () => "2026-07-25T02:00:00.000Z",
    });
    const observability = createCollaborationObservability();
    const collector = createCollaborationProductionOperationsCollector({
      healthController: health,
      observability,
      expectedSchemaVersion: COLLABORATION_POSTGRES_SCHEMA_VERSION,
      actualSchemaVersion: COLLABORATION_POSTGRES_SCHEMA_VERSION,
    });
    collector.setRuntimeStats({ connectionOpen: 7, fanoutGapCount: 1 });
    const surface = collector.snapshot(NOW);
    expect(surface.connectionCounts.open).toBe(7);
    expect(surface.fanoutGapCount).toBe(1);
    expect(collector).not.toHaveProperty("mutate");
    expect(collector).not.toHaveProperty("admin");
  });

  it("8. Does not add React or Next.js code to the operations surface", () => {
    const source = readFileSync(
      resolve(
        process.cwd(),
        "src/server/collaboration/productionOperationsSurface.ts"
      ),
      "utf8"
    );
    expect(source).not.toMatch(/from ['"]react['"]|from ['"]next\//);
    expect(source).not.toMatch(/useState|useEffect|Route Handler/i);
  });
});
