/**
 * Phase 10.1 — Production deployment configuration gate.
 *
 * Run: npx vitest run src/server/collaboration/__tests__/phase101DeploymentConfig.test.ts
 */

import { describe, expect, it } from "vitest";
import {
  COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES,
  COLLABORATION_DEPLOYMENT_ENV_KEYS,
  buildDeploymentHealthChecks,
  createCollaborationHealthController,
  deriveHealthStateFromChecks,
  parseDeploymentConfig,
  runDeploymentPreflight,
} from "@/server/collaboration";

const KEYS = COLLABORATION_DEPLOYMENT_ENV_KEYS;

function developmentEnv(
  overrides: Record<string, string | undefined> = {}
): Record<string, string | undefined> {
  return {
    [KEYS.NODE_ID]: "node-dev-1",
    [KEYS.ENVIRONMENT]: "development",
    [KEYS.ALLOWED_ORIGINS]: "http://localhost:3000",
    [KEYS.PUBLIC_WS_URL]: "ws://localhost:8787/ws",
    [KEYS.DATABASE_URL]:
      "postgresql://collab:local-secret@localhost:5432/collab",
    [KEYS.REDIS_URL]: "redis://localhost:6379",
    [KEYS.OIDC_ISSUER]: "http://localhost/oidc",
    [KEYS.OIDC_AUDIENCE]: "collaboration-dev",
    ...overrides,
  };
}

function productionEnv(
  overrides: Record<string, string | undefined> = {}
): Record<string, string | undefined> {
  return {
    [KEYS.NODE_ID]: "node-prod-1",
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
    ...overrides,
  };
}

describe("Phase 10.1 — Production deployment configuration gate", () => {
  it("1. Accepts valid development configuration", () => {
    const result = parseDeploymentConfig(developmentEnv());
    expect(result.ok).toBe(true);
    expect(result.config?.environment).toBe("development");
    expect(result.config?.publicWebSocketUrl).toBe("ws://localhost:8787/ws");
  });

  it("2. Accepts valid production configuration", () => {
    const result = parseDeploymentConfig(productionEnv());
    expect(result.ok).toBe(true);
    expect(result.config?.timeouts.operationTimeoutMs).toBe(45_000);
    expect(result.config?.capacity.maxConnections).toBe(2048);
  });

  it("3. Requires nodeId", () => {
    const result = runDeploymentPreflight(developmentEnv({ [KEYS.NODE_ID]: "" }));
    expect(result.ok).toBe(false);
    expect(
      result.diagnostics.some(
        (entry) =>
          entry.code ===
          COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_NODE_ID_MISSING
      )
    ).toBe(true);
  });

  it("4. Requires environment", () => {
    const result = runDeploymentPreflight(
      developmentEnv({ [KEYS.ENVIRONMENT]: "" })
    );
    expect(result.ok).toBe(false);
    expect(
      result.diagnostics.some(
        (entry) =>
          entry.code ===
          COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_ENVIRONMENT_MISSING
      )
    ).toBe(true);
  });

  it("5. Rejects unknown environment", () => {
    const result = runDeploymentPreflight(
      developmentEnv({ [KEYS.ENVIRONMENT]: "qa" })
    );
    expect(result.ok).toBe(false);
    expect(
      result.diagnostics.some(
        (entry) =>
          entry.code ===
          COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_ENVIRONMENT_INVALID
      )
    ).toBe(true);
  });

  it("6. Requires allowed origins", () => {
    const result = runDeploymentPreflight(
      developmentEnv({ [KEYS.ALLOWED_ORIGINS]: "" })
    );
    expect(result.ok).toBe(false);
    expect(
      result.diagnostics.some(
        (entry) =>
          entry.code ===
          COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_ALLOWED_ORIGINS_MISSING
      )
    ).toBe(true);
  });

  it("7. Production requires https origins", () => {
    const result = runDeploymentPreflight(
      productionEnv({ [KEYS.ALLOWED_ORIGINS]: "http://app.example.com" })
    );
    expect(result.ok).toBe(false);
    expect(
      result.diagnostics.some(
        (entry) =>
          entry.code ===
          COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_ALLOWED_ORIGIN_INSECURE
      )
    ).toBe(true);
  });

  it("8. Production requires wss public WebSocket URL", () => {
    const result = runDeploymentPreflight(
      productionEnv({ [KEYS.PUBLIC_WS_URL]: "ws://collab.example.com/ws" })
    );
    expect(result.ok).toBe(false);
    expect(
      result.diagnostics.some(
        (entry) =>
          entry.code ===
          COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_PUBLIC_WS_URL_INSECURE
      )
    ).toBe(true);
  });

  it("9. ws:// is allowed only for localhost", () => {
    const allowed = runDeploymentPreflight(
      developmentEnv({ [KEYS.PUBLIC_WS_URL]: "ws://127.0.0.1:8787/ws" })
    );
    const rejected = runDeploymentPreflight(
      developmentEnv({ [KEYS.PUBLIC_WS_URL]: "ws://remote.example.com/ws" })
    );
    expect(allowed.ok).toBe(true);
    expect(rejected.ok).toBe(false);
  });

  it("10. Validates PostgreSQL presence without leaking secrets", () => {
    const result = runDeploymentPreflight(
      productionEnv({ [KEYS.DATABASE_URL]: "" })
    );
    expect(result.ok).toBe(false);
    const serialized = JSON.stringify(result.diagnostics);
    expect(serialized).not.toContain("prod-secret");
    expect(
      result.diagnostics.some(
        (entry) =>
          entry.code ===
          COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_DATABASE_URL_MISSING
      )
    ).toBe(true);
  });

  it("11. Validates Redis presence in production", () => {
    const result = runDeploymentPreflight(
      productionEnv({ [KEYS.REDIS_URL]: "redis://redis.example.com:6379" })
    );
    expect(result.ok).toBe(false);
    expect(
      result.diagnostics.some(
        (entry) =>
          entry.code ===
          COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_REDIS_URL_INVALID
      )
    ).toBe(true);
  });

  it("12. Requires OIDC issuer and audience for staging", () => {
    const result = runDeploymentPreflight(
      productionEnv({
        [KEYS.ENVIRONMENT]: "staging",
        [KEYS.OIDC_ISSUER]: "",
        [KEYS.OIDC_AUDIENCE]: "",
        [KEYS.REDIS_URL]: "rediss://redis.staging.example.com:6379",
      })
    );
    expect(result.ok).toBe(false);
    expect(
      result.diagnostics.some(
        (entry) =>
          entry.code ===
          COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_OIDC_ISSUER_MISSING
      )
    ).toBe(true);
    expect(
      result.diagnostics.some(
        (entry) =>
          entry.code ===
          COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_OIDC_AUDIENCE_MISSING
      )
    ).toBe(true);
  });

  it("13. Validates timeout and capacity policies", () => {
    const result = runDeploymentPreflight(
      productionEnv({
        [KEYS.OPERATION_TIMEOUT_MS]: "0",
        [KEYS.MAX_CONNECTIONS]: "-1",
      })
    );
    expect(result.ok).toBe(false);
    expect(
      result.diagnostics.some(
        (entry) =>
          entry.code ===
          COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_TIMEOUT_INVALID
      )
    ).toBe(true);
    expect(
      result.diagnostics.some(
        (entry) =>
          entry.code ===
          COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_CAPACITY_INVALID
      )
    ).toBe(true);
  });

  it("14. Deployment preflight does not throw for configuration errors", () => {
    expect(() => runDeploymentPreflight({})).not.toThrow();
    expect(runDeploymentPreflight({}).ok).toBe(false);
  });

  it("15. Preflight result objects are immutable", () => {
    const result = runDeploymentPreflight(developmentEnv());
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.diagnostics)).toBe(true);
    expect(() => {
      (result as { ok: boolean }).ok = false;
    }).toThrow();
  });

  it("16. Config objects are immutable", () => {
    const result = parseDeploymentConfig(developmentEnv());
    expect(Object.isFrozen(result.config)).toBe(true);
    expect(Object.isFrozen(result.config?.allowedOrigins)).toBe(true);
    expect(Object.isFrozen(result.config?.timeouts)).toBe(true);
    expect(Object.isFrozen(result.config?.capacity)).toBe(true);
  });

  it("17. Health controller exposes lifecycle states", () => {
    const config = parseDeploymentConfig(developmentEnv()).config!;
    const controller = createCollaborationHealthController({
      config,
      initialState: "starting",
    });
    expect(controller.getSnapshot().state).toBe("starting");
    expect(controller.setState("ready").state).toBe("ready");
    expect(controller.setState("draining").state).toBe("draining");
    expect(controller.setState("stopped").state).toBe("stopped");
  });

  it("18. Health snapshot omits secrets", () => {
    const config = parseDeploymentConfig(productionEnv()).config!;
    const snapshot = createCollaborationHealthController({ config }).getSnapshot();
    const serialized = JSON.stringify(snapshot);
    expect(serialized).not.toContain("prod-secret");
    expect(serialized).not.toContain("postgresql://collab");
    expect(
      snapshot.checks.some((check) => check.id === "config.database")
    ).toBe(true);
  });

  it("19. Failed checks degrade health state", () => {
    const checks = buildDeploymentHealthChecks(
      parseDeploymentConfig(developmentEnv()).config!
    );
    const degraded = deriveHealthStateFromChecks([
      ...checks,
      { id: "runtime.redis", status: "fail", message: "Redis unreachable" },
    ]);
    expect(degraded).toBe("degraded");
  });

  it("20. Health snapshots are immutable", () => {
    const config = parseDeploymentConfig(developmentEnv()).config!;
    const snapshot = createCollaborationHealthController({ config }).getSnapshot();
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.checks)).toBe(true);
  });
});
