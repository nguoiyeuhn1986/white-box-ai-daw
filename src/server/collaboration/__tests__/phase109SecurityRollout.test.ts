/**
 * Phase 10.9 — Production security and rollout hardening gate.
 *
 * Run: npx vitest run src/server/collaboration/__tests__/phase109SecurityRollout.test.ts
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  COLLABORATION_PROTOCOL_VERSION,
  serializeCollaborationFrame,
} from "@/lib/collaboration";
import { PROJECT_ID, SESSION_A } from "@/lib/collaboration/__tests__/phase8CollaborationHarness";
import {
  COLLABORATION_ROLLOUT_STAGES,
  advanceCollaborationRolloutStage,
  createBoundedCollaborationHandshakeRegistry,
  createBoundedCollaborationMessageQueue,
  createCollaborationHandshakeRateLimiter,
  createCollaborationProductionSecurityPolicy,
  createCollaborationReplayPolicy,
  createCollaborationRolloutPlan,
  decideCollaborationRollback,
  enforceCollaborationStrictOriginAllowlist,
  evaluateCollaborationClockSkew,
  evaluateCollaborationProductionReadiness,
  normalizeCollaborationTrustedProxyHeaders,
  projectCollaborationRolloutStatus,
  redactCollaborationProductionSecurityValue,
  rejectMalformedCollaborationFrame,
  scanCollaborationProductionSecurityProjection,
} from "@/server/collaboration";

const NOW = 1_860_000_000_000;
const ALLOWED = ["https://app.example.com"];

function allGateResults(passed: boolean) {
  return [
    { id: "schema.compatible" as const, passed },
    { id: "repository.reachable" as const, passed },
    { id: "auth.keys.usable" as const, passed },
    { id: "signing.keys.usable" as const, passed },
    { id: "fanout.subscription.ready" as const, passed },
    { id: "recovery.smoke.passed" as const, passed },
    { id: "backup.drill.passed" as const, passed },
    { id: "invite.flow.passed" as const, passed },
    { id: "multi.node.passed" as const, passed },
    { id: "reconnect.passed" as const, passed },
    { id: "key.rotation.passed" as const, passed },
    { id: "failure.injection.passed" as const, passed },
  ];
}

function readiness(passed: boolean) {
  return evaluateCollaborationProductionReadiness({
    schemaCompatible: passed,
    authKeysUsable: passed,
    signingKeysUsable: passed,
    repositoryReachable: passed,
    fanoutSubscriptionReady: passed,
    recoverySmokePassed: passed,
  });
}

describe("Phase 10.9 production security and rollout", () => {
  it("1. Enforces strict origin allowlist", () => {
    expect(
      enforceCollaborationStrictOriginAllowlist({
        origin: "https://app.example.com",
        allowedOrigins: ALLOWED,
      }).allowed
    ).toBe(true);
    expect(
      enforceCollaborationStrictOriginAllowlist({
        origin: "https://evil.example.com",
        allowedOrigins: ALLOWED,
      }).allowed
    ).toBe(false);
    expect(
      enforceCollaborationStrictOriginAllowlist({
        origin: undefined,
        allowedOrigins: ALLOWED,
      }).allowed
    ).toBe(false);
  });

  it("2. Normalizes trusted proxy headers", () => {
    const direct = normalizeCollaborationTrustedProxyHeaders({
      headers: {
        origin: "https://app.example.com",
        authorization: "Bearer direct-token",
      },
      trustedProxyHops: 0,
    });
    expect(direct.clientIp).toBeUndefined();
    expect(direct.authorization).toBe("Bearer direct-token");

    const proxied = normalizeCollaborationTrustedProxyHeaders({
      headers: {
        "x-forwarded-for": "203.0.113.10, 198.51.100.2",
        origin: "https://app.example.com",
      },
      trustedProxyHops: 1,
    });
    expect(proxied.clientIp).toBe("203.0.113.10");
  });

  it("3. Redacts JWT-like strings, connection strings, cookies, and Authorization values", () => {
    const redacted = redactCollaborationProductionSecurityValue(
      "Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig postgresql://user:pw@db/app session=abc"
    );
    expect(redacted).not.toContain("postgresql://");
    expect(redacted).not.toContain("Bearer ");
    expect(redacted).not.toContain("eyJ");
    expect(redacted).toContain("[REDACTED");
  });

  it("4. Bounds caches, handshakes, and message queues", () => {
    const policy = createCollaborationProductionSecurityPolicy({
      maxPendingHandshakes: 2,
      maxMessageQueueSize: 2,
    });
    const registry = createBoundedCollaborationHandshakeRegistry(
      policy.maxPendingHandshakes
    );
    expect(registry.begin("a", NOW).allowed).toBe(true);
    expect(registry.begin("b", NOW).allowed).toBe(true);
    expect(registry.begin("c", NOW).allowed).toBe(false);
    registry.complete("a");
    expect(registry.begin("c", NOW).allowed).toBe(true);

    const queue = createBoundedCollaborationMessageQueue<number>(
      policy.maxMessageQueueSize
    );
    queue.enqueue(1);
    queue.enqueue(2);
    queue.enqueue(3);
    expect(queue.drain()).toEqual([2, 3]);
  });

  it("5. Applies per-account, per-project, and per-IP handshake rate limits", () => {
    const limiter = createCollaborationHandshakeRateLimiter({
      policy: createCollaborationProductionSecurityPolicy({
        handshakeRateLimits: {
          perAccount: { limit: 1, windowMs: 60_000 },
          perProject: { limit: 10, windowMs: 60_000 },
          perIp: { limit: 1, windowMs: 60_000 },
        },
      }),
    });
    const first = limiter.evaluate({
      nowUnixMs: NOW,
      accountId: "acct-1",
      projectId: "proj-1",
      clientIp: "203.0.113.10",
    });
    const blocked = limiter.evaluate({
      nowUnixMs: NOW + 1,
      accountId: "acct-1",
      projectId: "proj-1",
      clientIp: "203.0.113.10",
    });
    expect(first.allowed).toBe(true);
    expect(blocked.allowed).toBe(false);
    expect(blocked.scope).toBe("account");
  });

  it("6. Enforces clock-skew and replay policy", () => {
    const skew = evaluateCollaborationClockSkew({
      clientTimestampUnixMs: NOW + 120_000,
      serverNowUnixMs: NOW,
      maxSkewMs: 60_000,
    });
    expect(skew.allowed).toBe(false);
    const replay = createCollaborationReplayPolicy(4);
    expect(replay.evaluate("evt-1").duplicate).toBe(false);
    expect(replay.evaluate("evt-1").duplicate).toBe(true);
  });

  it("7. Rejects fuzz and malformed frames", () => {
    expect(rejectMalformedCollaborationFrame("{broken", 1024).accepted).toBe(
      false
    );
    expect(rejectMalformedCollaborationFrame("[]", 1024).accepted).toBe(false);
    expect(
      rejectMalformedCollaborationFrame("not-json", 1024).code
    ).toMatch(/COLLAB_|FRAME_/);
    const valid = serializeCollaborationFrame({
      type: "hello",
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      lastServerSequence: 0,
    });
    expect(rejectMalformedCollaborationFrame(valid, 1024).accepted).toBe(true);
  });

  it("8. Requires full readiness before traffic is considered ready", () => {
    const partial = evaluateCollaborationProductionReadiness({
      schemaCompatible: true,
      authKeysUsable: true,
      signingKeysUsable: true,
      repositoryReachable: true,
      fanoutSubscriptionReady: false,
      recoverySmokePassed: true,
    });
    expect(partial.ready).toBe(false);
    expect(readiness(true).ready).toBe(true);
  });

  it("9. Models staged rollout and deterministic rollback decisions", () => {
    expect(COLLABORATION_ROLLOUT_STAGES).toEqual([
      "migration",
      "single-node",
      "backup-drill",
      "invites",
      "two-nodes",
      "reconnect",
      "key-rotation",
      "failure-injection",
      "wider-rollout",
    ]);
    const failed = decideCollaborationRollback({
      stage: "migration",
      gateResults: allGateResults(false),
    });
    expect(failed.rollback).toBe(true);
    expect(failed.reasonCode).toBe("ROLLOUT_GATE_FAILED");
    expect(failed.failedGateId).toBe("schema.compatible");

    const advanced = advanceCollaborationRolloutStage({
      currentStage: "migration",
      gateResults: allGateResults(true),
      readiness: readiness(true),
    });
    expect(advanced.advanced).toBe(true);
    expect(advanced.nextStage).toBe("single-node");
    expect(advanced.rollback.rollback).toBe(false);
  });

  it("10. Projects rollout status without sensitive content", () => {
    const status = projectCollaborationRolloutStatus({
      stage: "single-node",
      gateResults: allGateResults(true),
      readiness: readiness(true),
    });
    expect(Object.isFrozen(status)).toBe(true);
    expect(status.readyForTraffic).toBe(true);
    expect(scanCollaborationProductionSecurityProjection(status)).toEqual([]);
    expect(JSON.stringify(status)).not.toMatch(
      /postgresql:\/\/|bearer |private_key|invitation_token/i
    );
  });

  it("11. Starts rollout plan at migration with readiness false", () => {
    const plan = createCollaborationRolloutPlan();
    expect(plan.stage).toBe("migration");
    expect(plan.readyForTraffic).toBe(false);
  });

  it("12. Does not add React, Next.js, or admin mutation UI code", () => {
    const securitySource = readFileSync(
      resolve(process.cwd(), "src/server/collaboration/productionSecurity.ts"),
      "utf8"
    );
    const rolloutSource = readFileSync(
      resolve(process.cwd(), "src/server/collaboration/rollout.ts"),
      "utf8"
    );
    for (const source of [securitySource, rolloutSource]) {
      expect(source).not.toMatch(/from ['"]react['"]|from ['"]next\//);
      expect(source).not.toMatch(/useState|admin/i);
    }
  });
});
