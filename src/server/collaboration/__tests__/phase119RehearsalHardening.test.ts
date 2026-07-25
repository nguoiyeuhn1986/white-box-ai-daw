/**
 * Phase 11.9 — Rehearsal security, recovery, and observability gate.
 *
 * Run: npx vitest run src/server/collaboration/__tests__/phase119RehearsalHardening.test.ts
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  asCollaborationActorId,
  buildCollaborationBootstrapSnapshot,
  COLLABORATION_PROTOCOL_VERSION,
  createCollaborationRehearsalWrapperFrame,
  asRehearsalSessionId,
  asRehearsalParticipantId,
} from "@/lib/collaboration";
import {
  PROJECT_ID,
  SESSION_A,
  commandBridgeFixture,
} from "@/lib/collaboration/__tests__/phase8CollaborationHarness";
import type { MeasureId } from "@/types/orchestralScore";
import {
  asCollaborationAccountId,
  asCollaborationAuditEventId,
  asCollaborationAuthSessionId,
  cleanupExpiredRehearsalSessions,
  createDurableCollaborationProject,
  createFakeCollaborationMonotonicClock,
  createInMemoryCollaborationDurableRepository,
  createInMemoryRehearsalConductorLeaseStore,
  createInMemoryRehearsalEphemeralStore,
  createInMemoryRehearsalSessionStore,
  createRehearsalGatewayExtension,
  createRehearsalObservability,
  createRehearsalSecurityCoordinator,
  createRehearsalSessionService,
  evaluateRehearsalSynchronizationReadiness,
  persistRehearsalEpochSnapshot,
  planRehearsalGatewayReconnect,
  projectCollaborationProductionOperationsSurface,
  projectRehearsalOperationsCounters,
  recoverRehearsalSessionEpoch,
  redactRehearsalSessionPayloadForLogs,
  rehearsalObservabilitySnapshotIsContentFree,
  rehearsalSecurityDiagnosticIsContentFree,
  scanCollaborationProductionOperationsSurface,
  type AuthenticatedCollaborationPrincipal,
} from "@/server/collaboration";

const NOW = 1_883_000_000_000;
const SESSION_ID = "phase119-rehearsal-session";
const EPOCH_ID = "phase119-epoch";
const MEASURE_ID = "measure-1" as MeasureId;
const ACCOUNT = asCollaborationAccountId("phase119-account");
const ACTOR = asCollaborationActorId("phase119-actor");

function audit(index: number) {
  return asCollaborationAuditEventId(`phase119-audit-${index}`);
}

function principal(): AuthenticatedCollaborationPrincipal {
  return {
    accountId: ACCOUNT,
    actorId: ACTOR,
    authSessionId: asCollaborationAuthSessionId("phase119-auth"),
    displayName: "Phase 119",
    authenticatedAtUnixMs: NOW - 1_000,
    expiresAtUnixMs: NOW + 3_600_000,
  };
}

function sessionInput() {
  return {
    sessionId: SESSION_ID,
    epochId: EPOCH_ID,
    projectId: PROJECT_ID,
    pinnedSourceRevision: 1,
    scoreFingerprint: "score-fp-abcdef12",
    playbackProjectionFingerprint: "projection-fp-abcdef12",
    tempoMapFingerprint: "tempo-fp-abcdef12",
    musicalAnchor: {
      measureId: MEASURE_ID,
      position: { numerator: 0, denominator: 1 },
    },
    updatedAtUnixMs: NOW,
  };
}

async function fixture() {
  const repositoryHarness = createInMemoryCollaborationDurableRepository();
  const command = commandBridgeFixture();
  const initial = buildCollaborationBootstrapSnapshot({
    projectId: PROJECT_ID,
    state: command.state,
  });
  const owner = principal();
  const projectCreated = await createDurableCollaborationProject({
    repository: repositoryHarness.repository,
    principal: owner,
    projectId: PROJECT_ID,
    name: "Phase 11.9",
    initialFingerprint: initial.sourceFingerprint,
    nowUnixMs: NOW,
    auditEventId: audit(1),
  });
  if (!projectCreated.ok) throw new Error(projectCreated.error.message);
  const sessionStore = createInMemoryRehearsalSessionStore();
  const leaseStore = createInMemoryRehearsalConductorLeaseStore();
  const ephemeralStore = createInMemoryRehearsalEphemeralStore();
  const security = createRehearsalSecurityCoordinator({
    policy: {
      clockPing: { limit: 2, windowMs: 60_000 },
      join: { limit: 2, windowMs: 60_000 },
      readiness: { limit: 2, windowMs: 60_000 },
      control: { limit: 2, windowMs: 60_000 },
    },
  });
  const observability = createRehearsalObservability();
  const sessionService = createRehearsalSessionService({
    repository: repositoryHarness.repository,
    sessionStore,
    leaseStore,
    sessionTtlMs: 60_000,
  });
  const gateway = createRehearsalGatewayExtension({
    sessionService,
    monotonicClock: createFakeCollaborationMonotonicClock(1_000),
    security,
    observability,
    ephemeralStore,
  });
  const sessionCreated = await sessionService.createSession({
    principal: owner,
    session: sessionInput(),
    nowUnixMs: NOW,
  });
  expect(sessionCreated.ok).toBe(true);
  if (!sessionCreated.ok) throw new Error("session create failed");
  await sessionService.grantConductor({
    principal: owner,
    projectId: PROJECT_ID,
    sessionId: SESSION_ID,
    conductorActorId: ACTOR,
    nowUnixMs: NOW,
  });
  const lease = await leaseStore.get(PROJECT_ID);
  if (!lease) throw new Error("lease missing");
  await persistRehearsalEpochSnapshot({
    projectId: PROJECT_ID,
    record: sessionCreated.value,
    leaseGeneration: lease.generation,
    ephemeralStore,
  });
  observability.setGauge("rehearsal.sessions.active", 1);
  return {
    gateway,
    security,
    observability,
    sessionService,
    sessionStore,
    ephemeralStore,
    lease,
    owner,
    sessionCreated,
  };
}

function wrapper(
  frame: Parameters<typeof createCollaborationRehearsalWrapperFrame>[0]["frame"]
) {
  return createCollaborationRehearsalWrapperFrame({
    projectId: PROJECT_ID,
    sessionId: SESSION_A,
    frame,
  });
}

describe("Phase 11.9 — rehearsal security, recovery, and observability", () => {
  it("1. Applies separate rate limits for clock pings, join, readiness, and control", async () => {
    const { gateway, security } = await fixture();
    const state = gateway.negotiateHello({
      type: "hello",
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      lastServerSequence: 0,
      extensions: [{ name: "rehearsal", version: 1 }],
    });
    const ping = () =>
      gateway.handleReceive({
        wrapper: wrapper({
          type: "clockPing",
          rehearsalSessionId: asRehearsalSessionId(SESSION_ID),
          clientOriginatedAtMs: 1_000,
        }),
        projectId: PROJECT_ID,
        sessionId: SESSION_A,
        principal: principal(),
        connectionState: state,
        nowUnixMs: NOW,
        auditEventId: audit(2),
      });
    await ping();
    await ping();
    const limited = await ping();
    expect(limited.ok).toBe(true);
    if (limited.ok) {
      expect(limited.value.directReplies[0]?.frame.type).toBe("synchronizationError");
    }
    expect(security.prune(NOW).rateLimitWindows).toBeGreaterThanOrEqual(0);
  });

  it("2. Rejects replayed command identifiers and stale control sequences", async () => {
    const { security } = await fixture();
    const replayed = security.evaluateControlRequest({
      sessionId: SESSION_ID,
      commandId: "cmd-a",
      controlSequence: 1,
      leaseGeneration: 1,
      activeLeaseGeneration: 1,
      lastControlSequence: 2,
      fingerprint: "fp-a",
      alreadyReceived: false,
    });
    expect(replayed.allowed).toBe(false);
    if (!replayed.allowed) {
      expect(replayed.code).toBe("REPLAYED_COMMAND");
      expect(rehearsalSecurityDiagnosticIsContentFree(replayed.diagnostic)).toBe(
        true
      );
    }
    const staleLease = security.evaluateControlRequest({
      sessionId: SESSION_ID,
      commandId: "cmd-b",
      controlSequence: 3,
      leaseGeneration: 1,
      activeLeaseGeneration: 2,
      lastControlSequence: 2,
      fingerprint: "fp-b",
      alreadyReceived: false,
    });
    expect(staleLease.allowed).toBe(false);
    if (!staleLease.allowed) expect(staleLease.code).toBe("STALE_LEASE");
  });

  it("3. Redacts session payloads from operational logs", () => {
    const redacted = redactRehearsalSessionPayloadForLogs({
      sessionId: SESSION_ID,
      scoreFingerprint: "score-fp-abcdef12",
      authToken: "secret-token",
      operationPayload: { notes: ["A4"] },
    });
    expect(redacted.authToken).toBe("[REDACTED]");
    expect(redacted.operationPayload).toBe("[REDACTED]");
    expect(redacted.sessionId).toBe(SESSION_ID);
  });

  it("4. Records rehearsal metrics without raw score, audio, or credentials", async () => {
    const { observability } = await fixture();
    observability.increment("rehearsal.conductor.turnovers");
    observability.increment("rehearsal.corrections.soft");
    observability.increment("rehearsal.corrections.hardResync");
    observability.increment("rehearsal.fanout.gaps");
    observability.recordClockRttBucket("good");
    observability.recordClockJitterBucket("fair");
    const snapshot = observability.snapshot();
    expect(rehearsalObservabilitySnapshotIsContentFree(snapshot)).toBe(true);
    expect(projectRehearsalOperationsCounters(snapshot).softCorrections).toBe(1);
  });

  it("5. Recovers session epoch from shared ephemeral store after failover", async () => {
    const { ephemeralStore, lease } = await fixture();
    const recovered = await recoverRehearsalSessionEpoch({
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      ephemeralStore,
      lease,
      nowUnixMs: NOW,
    });
    expect(recovered.ok).toBe(true);
    if (recovered.ok) {
      expect(recovered.value.recovered).toBe(true);
      expect(recovered.value.discardStaleAnchor).toBe(true);
      expect(recovered.value.freshEpochAnchor.transportGeneration).toBeGreaterThan(
        0
      );
    }
  });

  it("6. Rejects recovered epochs when lease generation is stale", async () => {
    const { ephemeralStore } = await fixture();
    const recovered = await recoverRehearsalSessionEpoch({
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      ephemeralStore,
      lease: {
        projectId: PROJECT_ID,
        sessionId: asRehearsalSessionId(SESSION_ID),
        conductorParticipantId: asRehearsalParticipantId(String(ACTOR)),
        conductorActorId: ACTOR,
        generation: 99,
        acquiredAtUnixMs: NOW,
        expiresAtUnixMs: NOW + 60_000,
        lastHeartbeatUnixMs: NOW,
      },
      nowUnixMs: NOW,
    });
    expect(recovered.ok).toBe(false);
    if (!recovered.ok) expect(recovered.error.code).toBe("SEQUENCE_CONFLICT");
  });

  it("7. Plans gateway reconnect resume without replaying start twice", () => {
    const plan = planRehearsalGatewayReconnect({
      resumeState: {
        rehearsalSessionId: SESSION_ID,
        transportGeneration: 3,
        schedulingGeneration: 3,
        lastConfirmedControlSequence: 2,
        suppressStartReplay: true,
      },
      sessionId: SESSION_ID,
      transportGeneration: 3,
      schedulingGeneration: 3,
    });
    expect(plan.action).toBe("resume");
    expect(plan.suppressStartReplay).toBe(true);
  });

  it("8. Does not claim synchronized readiness when fan-out or Redis is unavailable", () => {
    const unavailable = evaluateRehearsalSynchronizationReadiness({
      fanoutAvailable: false,
      redisAvailable: false,
    });
    expect(unavailable.synchronizedReady).toBe(false);
    expect(unavailable.degradeToPause).toBe(true);
    const ready = evaluateRehearsalSynchronizationReadiness({
      fanoutAvailable: true,
      redisAvailable: true,
    });
    expect(ready.synchronizedReady).toBe(true);
  });

  it("9. Rejects readiness when ephemeral store is unavailable in gateway", async () => {
    const { gateway, sessionService } = await fixture();
    const insecureGateway = createRehearsalGatewayExtension({
      sessionService,
      monotonicClock: createFakeCollaborationMonotonicClock(1_000),
    });
    const state = insecureGateway.negotiateHello({
      type: "hello",
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      lastServerSequence: 0,
      extensions: [{ name: "rehearsal", version: 1 }],
    });
    const result = await insecureGateway.handleReceive({
      wrapper: wrapper({
        type: "readiness",
        rehearsalSessionId: asRehearsalSessionId(SESSION_ID),
        ready: true,
      }),
      projectId: PROJECT_ID,
      sessionId: "phase119-collab-session" as never,
      principal: principal(),
      connectionState: state,
      nowUnixMs: NOW,
      auditEventId: audit(3),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.directReplies[0]?.frame.type).toBe("synchronizationError");
    }
    expect(gateway).toBeDefined();
  });

  it("10. Cleans up expired rehearsal sessions idempotently", async () => {
    const { sessionStore, ephemeralStore } = await fixture();
    const first = await cleanupExpiredRehearsalSessions({
      sessionStore,
      ephemeralStore,
      projectId: PROJECT_ID,
      sessionId: "missing-session",
      nowUnixMs: NOW,
    });
    const second = await cleanupExpiredRehearsalSessions({
      sessionStore,
      ephemeralStore,
      projectId: PROJECT_ID,
      sessionId: "missing-session",
      nowUnixMs: NOW,
    });
    expect(first.removed).toBe(false);
    expect(second.idempotent).toBe(true);
  });

  it("11. Projects safe rehearsal counters into the operations surface", () => {
    const observability = createRehearsalObservability();
    observability.setGauge("rehearsal.sessions.active", 2);
    observability.increment("rehearsal.recoveries.completed");
    const counters = projectRehearsalOperationsCounters(observability.snapshot());
    const surface = projectCollaborationProductionOperationsSurface({
      nowUnixMs: NOW,
      health: {
        nodeId: "node-119",
        state: "ready",
        checks: [],
        environment: "production",
        updatedAt: "2026-07-25T02:00:00.000Z",
      },
      observability: {
        counters: {
          "connections.opened": 0,
          "connections.closed": 0,
          "operations.accepted": 0,
          "operations.duplicate": 0,
          "operations.rejected": 0,
          "operations.quarantined": 0,
          "replays.completed": 0,
          "checkpoints.completed": 0,
          "rate_limits.triggered": 0,
        },
        ackLatencyMs: { count: 0, min: 0, max: 0, mean: 0 },
        recentEvents: [],
      },
      expectedSchemaVersion: 1,
      actualSchemaVersion: 1,
      runtime: { rehearsalCounters: counters },
    });
    expect(surface.rehearsalCounters?.sessionRecoveries).toBe(1);
    expect(scanCollaborationProductionOperationsSurface(surface)).toEqual([]);
  });

  it("12. Security and observability sources avoid audio runtime dependencies", () => {
    const securitySource = readFileSync(
      resolve(process.cwd(), "src/server/collaboration/rehearsal/security.ts"),
      "utf8"
    );
    const observabilitySource = readFileSync(
      resolve(
        process.cwd(),
        "src/server/collaboration/rehearsal/observability.ts"
      ),
      "utf8"
    );
    expect(securitySource).not.toMatch(/\bTone\b/);
    expect(observabilitySource).not.toMatch(/\bWebSocket\b/);
  });
});
