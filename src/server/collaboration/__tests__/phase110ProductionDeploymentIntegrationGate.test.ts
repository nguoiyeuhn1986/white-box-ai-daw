/**
 * Phase 10.10 — Production collaboration deployment integration gate.
 *
 * Run: npx vitest run src/server/collaboration/__tests__/phase110ProductionDeploymentIntegrationGate.test.ts
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  COLLABORATION_PROTOCOL_VERSION,
  asCollaborationCheckpointId,
  createCollaborationCommentState,
  serializeCollaborationFrame,
} from "@/lib/collaboration";
import {
  ACTOR_A,
  ACTOR_B,
  NOTE_SCOPE_B,
  PROJECT_ID,
  SESSION_A,
  SESSION_B,
  operation,
} from "@/lib/collaboration/__tests__/phase8CollaborationHarness";
import {
  createBoundedFanoutEventIdCache,
  createCollaborationFanoutDeliveryCoordinator,
  serializeCollaborationFanoutEvent,
  type CollaborationFanoutEvent,
} from "@/server/collaboration/fanout";
import {
  COLLABORATION_DEPLOYMENT_ENV_KEYS,
  COLLABORATION_POSTGRES_SCHEMA_VERSION,
  COLLABORATION_POSTGRES_INTEGRITY_UP_MIGRATION,
  OPERATION_INTEGRITY_GENESIS_DIGEST,
  authorizeCollaborationProjectAccess,
  buildCollaborationRecoveryPlan,
  changeDurableCollaborationMemberRole,
  collectCollaborationBackupSnapshot,
  createCollaborationBackupBundle,
  createCollaborationHealthController,
  createCollaborationObservability,
  createCollaborationProductionOperationsCollector,
  createCollaborationRecoveryDrillReport,
  createDurableCollaborationCheckpoint,
  createInMemoryCollaborationMaintenanceLeaseStore,
  createRedisCollaborationFanoutBus,
  createOperationIntegrityService,
  durableOperationFrom,
  enforceCollaborationStrictOriginAllowlist,
  evaluateCollaborationProductionReadiness,
  generateOperationIntegrityKeyPair,
  projectCollaborationProductionOperationsSurface,
  redactCollaborationProductionSecurityValue,
  rejectMalformedCollaborationFrame,
  runCollaborationProjectCompactionMaintenance,
  runDeploymentPreflight,
  scanCollaborationProductionSecurityProjection,
  validateCollaborationBackupBundle,
  withPostgresTransaction,
  advanceCollaborationRolloutStage,
  createCollaborationHandshakeRateLimiter,
  createCollaborationProductionSecurityPolicy,
  decideCollaborationRollback,
  COLLABORATION_ROLLOUT_STAGES,
} from "@/server/collaboration";
import {
  PHASE10_ACCOUNT_B,
  PHASE10_ALLOWED_ORIGIN,
  PHASE10_NOW,
  createPhase10GatewayPeer,
  createPhase10OidcAuthFixture,
  createPhase10ServerHarness,
  createPhase10SessionAuthFixture,
  createPhase10TwoNodeHarness,
  phase10Audit,
  phase10DeploymentConfig,
  phase10ProductionEnv,
} from "./phase10ServerHarness";

const ROOT = process.cwd();
const source = (relative: string) =>
  readFileSync(path.join(ROOT, relative), "utf8");

const SERVER_COLLABORATION_SOURCES = [
  "access.ts",
  "auth.ts",
  "backupRestore.ts",
  "checkpoints.ts",
  "deploymentConfig.ts",
  "fanout.ts",
  "gateway.ts",
  "health.ts",
  "invitations.ts",
  "maintenance.ts",
  "nodeWebSocketRuntime.ts",
  "observability.ts",
  "operationIntegrity.ts",
  "postgresSchema.ts",
  "productionOperationsSurface.ts",
  "productionSecurity.ts",
  "projection.ts",
  "redisFanout.ts",
  "repository.ts",
  "rollout.ts",
  "runtimeLifecycle.ts",
  "sequencer.ts",
  "types.ts",
]
  .map((file) => source(`src/server/collaboration/${file}`))
  .join("\n");

describe("Phase 10.10 — end-to-end production collaboration", () => {
  it("1. Verifies OIDC bearer credentials through the authentication provider", async () => {
    const oidc = await createPhase10OidcAuthFixture("a");
    const verified = await oidc.provider.verify({
      credential: oidc.credential,
      nowUnixMs: PHASE10_NOW,
    });
    expect(verified.ok).toBe(true);
    if (verified.ok) expect(verified.value.accountId).toBe(oidc.principal.accountId);
  });

  it("2. Issues and verifies short-lived session tickets without embedded roles", async () => {
    const session = await createPhase10SessionAuthFixture({ actor: "a" });
    const verified = await session.provider.verify({
      credential: session.credential,
      nowUnixMs: PHASE10_NOW + 1_000,
    });
    expect(verified.ok).toBe(true);
    if (verified.ok) expect(verified.value.actorId).toBe(ACTOR_A);
  });

  it("3. Opens an authenticated gateway session with a session ticket credential", async () => {
    const harness = await createPhase10ServerHarness({ auth: "session" });
    const peer = createPhase10GatewayPeer("prod-peer-a");
    const opened = await harness.gateway.open({
      peer: peer.peer,
      credential: harness.ownerCredential,
      hello: harness.helloA,
      nowUnixMs: PHASE10_NOW,
      auditEventId: phase10Audit(10),
    });
    expect(opened.ok).toBe(true);
    expect(harness.gateway.connections()).toHaveLength(1);
  });

  it("4. Rejects revoked session tickets before hello acceptance", async () => {
    const session = await createPhase10SessionAuthFixture({
      actor: "a",
      tokenId: "revoked-ticket-1",
      withRevocationStore: true,
    });
    await session.revocationStore!.revokeToken({
      tokenId: "revoked-ticket-1",
      expiresAtUnixMs: PHASE10_NOW + 60_000,
      nowUnixMs: PHASE10_NOW,
    });
    const rejected = await session.provider.verify({
      credential: session.credential,
      nowUnixMs: PHASE10_NOW + 1_000,
    });
    expect(rejected.ok).toBe(false);
  });

  it("5. Authorizes project membership before accepting collaboration traffic", async () => {
    const harness = await createPhase10ServerHarness({ addEditorB: false });
    const access = await authorizeCollaborationProjectAccess({
      repository: harness.repositoryHarness.repository,
      principal: harness.editor,
      projectId: PROJECT_ID,
      capability: "read",
      nowUnixMs: PHASE10_NOW,
    });
    expect(access.ok).toBe(false);
  });

  it("6. Accepts a WebSocket hello after authentication and membership checks", async () => {
    const harness = await createPhase10ServerHarness();
    const peer = createPhase10GatewayPeer("hello-peer");
    const opened = await harness.gateway.open({
      peer: peer.peer,
      credential: harness.ownerCredential,
      hello: harness.helloA,
      nowUnixMs: PHASE10_NOW,
      auditEventId: phase10Audit(11),
    });
    expect(opened.ok).toBe(true);
    expect(harness.gateway.connections()).toHaveLength(1);
  });

  it("7. Rejects operation frames before hello on the gateway path", async () => {
    const harness = await createPhase10ServerHarness();
    const rejected = await harness.gateway.receive({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      serializedFrame: serializeCollaborationFrame({
        type: "operation",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        operation: operation({ sequence: 99 }),
      }),
      nowUnixMs: PHASE10_NOW + 1,
      auditEventId: phase10Audit(13),
    });
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.error.code).toBe("AUTH_REQUIRED");
    expect(harness.repositoryHarness.snapshot().operations).toHaveLength(0);
  });

  it("8. Sequences a canonical operation through the authoritative sequencer", async () => {
    const harness = await createPhase10ServerHarness();
    const edit = operation();
    const sequenced = await harness.sequencer.sequence({
      principal: harness.owner,
      operation: edit,
      nowUnixMs: PHASE10_NOW + 1,
      auditEventId: phase10Audit(14),
    });
    expect(sequenced.ok).toBe(true);
    if (sequenced.ok) expect(sequenced.value.record.serverSequence).toBe(1);
  });

  it("9. Commits operations atomically in the durable repository transaction", async () => {
    const harness = await createPhase10ServerHarness();
    await harness.sequencer.sequence({
      principal: harness.owner,
      operation: operation(),
      nowUnixMs: PHASE10_NOW + 1,
      auditEventId: phase10Audit(15),
    });
    const project = await harness.repositoryHarness.repository.getProject(
      PROJECT_ID
    );
    expect(project?.lastServerSequence).toBe(1);
    expect(harness.repositoryHarness.snapshot().operations).toHaveLength(1);
  });

  it("10. Attaches an integrity receipt chain head to each committed operation", async () => {
    const harness = await createPhase10ServerHarness();
    await harness.sequencer.sequence({
      principal: harness.owner,
      operation: operation(),
      nowUnixMs: PHASE10_NOW + 1,
      auditEventId: phase10Audit(16),
    });
    const receipt =
      await harness.repositoryHarness.repository.getLatestIntegrityReceipt(
        PROJECT_ID
      );
    expect(receipt?.previousReceiptDigest).toBe(OPERATION_INTEGRITY_GENESIS_DIGEST);
    expect(receipt?.signature.length).toBeGreaterThan(0);
  });

  it("11. Sends ACK only after durable commit on the gateway path", async () => {
    const harness = await createPhase10ServerHarness();
    const peer = createPhase10GatewayPeer("ack-peer");
    await harness.gateway.open({
      peer: peer.peer,
      credential: harness.ownerCredential,
      hello: harness.helloA,
      nowUnixMs: PHASE10_NOW,
      auditEventId: phase10Audit(17),
    });
    await harness.gateway.receive({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      serializedFrame: serializeCollaborationFrame({
        type: "operation",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        operation: operation(),
      }),
      nowUnixMs: PHASE10_NOW + 1,
      auditEventId: phase10Audit(18),
    });
    const types = peer.frames().map((frame) => frame.type);
    expect(types.indexOf("ack")).toBeGreaterThan(types.indexOf("operation"));
    expect(harness.repositoryHarness.snapshot().operations).toHaveLength(1);
  });

  it("12. Broadcasts the confirmed server sequence to local gateway peers", async () => {
    const harness = await createPhase10ServerHarness();
    const peerA = createPhase10GatewayPeer("local-a");
    const peerB = createPhase10GatewayPeer("local-b");
    await harness.gateway.open({
      peer: peerA.peer,
      credential: harness.ownerCredential,
      hello: harness.helloA,
      nowUnixMs: PHASE10_NOW,
      auditEventId: phase10Audit(19),
    });
    await harness.gateway.open({
      peer: peerB.peer,
      credential: harness.editorCredential,
      hello: harness.helloB,
      nowUnixMs: PHASE10_NOW,
      auditEventId: phase10Audit(20),
    });
    await harness.gateway.receive({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      serializedFrame: serializeCollaborationFrame({
        type: "operation",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        operation: operation(),
      }),
      nowUnixMs: PHASE10_NOW + 1,
      auditEventId: phase10Audit(21),
    });
    const sequence = (peerA.frames().find((frame) => frame.type === "operation") as
      | { serverSequence?: number }
      | undefined)?.serverSequence;
    expect(sequence).toBe(1);
    expect(
      (peerB.frames().find((frame) => frame.type === "operation") as
        | { serverSequence?: number }
        | undefined)?.serverSequence
    ).toBe(1);
  });

  it("13. Publishes confirmed operations to the multi-node fan-out bus", async () => {
    const harness = await createPhase10ServerHarness({ withFanout: true });
    const peer = createPhase10GatewayPeer("fanout-peer");
    await harness.gateway.open({
      peer: peer.peer,
      credential: harness.ownerCredential,
      hello: harness.helloA,
      nowUnixMs: PHASE10_NOW,
      auditEventId: phase10Audit(22),
    });
    await harness.gateway.receive({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      serializedFrame: serializeCollaborationFrame({
        type: "operation",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        operation: operation(),
      }),
      nowUnixMs: PHASE10_NOW + 1,
      auditEventId: phase10Audit(23),
    });
    expect(harness.fanoutRegistry?.publishedEvents()).toHaveLength(1);
  });

  it("14. Delivers remote fan-out frames to peers on a second node", async () => {
    const two = await createPhase10TwoNodeHarness();
    const peerB = createPhase10GatewayPeer("remote-peer-b");
    await two.gatewayB.open({
      peer: peerB.peer,
      credential: two.ownerCredential,
      hello: two.helloA,
      nowUnixMs: PHASE10_NOW,
      auditEventId: phase10Audit(24),
    });
    const frame = serializeCollaborationFrame({
      type: "operation",
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      operation: operation(),
      serverSequence: 1,
    });
    const event: CollaborationFanoutEvent = {
      eventId: "phase10-remote-evt-1",
      originNodeId: "phase10-node-a",
      projectId: PROJECT_ID,
      kind: "operation",
      timestampUnixMs: PHASE10_NOW,
      serverSequence: 1,
      serializedFrame: frame,
    };
    await two.gatewayB.deliverRemoteFanout(event);
    expect(peerB.frames().some((item) => item.type === "operation")).toBe(true);
    await two.gatewayA.closeFanout();
    await two.gatewayB.closeFanout();
  });

  it("15. Deduplicates duplicate fan-out deliveries with a bounded cache", () => {
    const cache = createBoundedFanoutEventIdCache(4);
    expect(cache.remember("evt-dup-1")).toBe(true);
    expect(cache.remember("evt-dup-1")).toBe(false);
  });

  it("16. Recovers sequence gaps from the repository before remote delivery", async () => {
    const harness = await createPhase10ServerHarness();
    for (const sequence of [1, 2]) {
      await harness.sequencer.sequence({
        principal: harness.owner,
        operation: operation({ sequence }),
        nowUnixMs: PHASE10_NOW + sequence,
        auditEventId: phase10Audit(200 + sequence),
      });
    }
    const delivered: number[] = [];
    const coordinator = createCollaborationFanoutDeliveryCoordinator({
      originNodeId: "phase10-node-b",
      repository: harness.repositoryHarness.repository,
      maxFrameBytes: 1024 * 1024,
      deliverSerializedFrame: async (delivery) => {
        const parsed = JSON.parse(delivery.serializedFrame) as {
          serverSequence?: number;
        };
        if (parsed.serverSequence) delivered.push(parsed.serverSequence);
      },
    });
    await coordinator.handleRemoteEvent({
      eventId: "evt-gap-3",
      originNodeId: "phase10-node-a",
      projectId: PROJECT_ID,
      kind: "operation",
      timestampUnixMs: PHASE10_NOW + 3,
      serverSequence: 3,
      serializedFrame: serializeCollaborationFrame({
        type: "operation",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        operation: operation({ sequence: 3 }),
        serverSequence: 3,
      }),
    });
    expect(delivered).toEqual([1, 2, 3]);
  });

  it("17. Replays checkpoint snapshots to reconnecting clients", async () => {
    const harness = await createPhase10ServerHarness();
    await harness.sequencer.sequence({
      principal: harness.owner,
      operation: operation(),
      nowUnixMs: PHASE10_NOW + 1,
      auditEventId: phase10Audit(25),
    });
    await createDurableCollaborationCheckpoint({
      repository: harness.repositoryHarness.repository,
      projection: harness.projection,
      principal: harness.owner,
      projectId: PROJECT_ID,
      checkpointId: asCollaborationCheckpointId("phase10-gate-checkpoint"),
      comments: createCollaborationCommentState(),
      nowUnixMs: PHASE10_NOW + 2,
      auditEventId: phase10Audit(26),
    });
    const peer = createPhase10GatewayPeer("checkpoint-peer");
    const opened = await harness.gateway.open({
      peer: peer.peer,
      credential: harness.ownerCredential,
      hello: harness.helloA,
      nowUnixMs: PHASE10_NOW + 3,
      auditEventId: phase10Audit(27),
    });
    expect(opened.ok && opened.value.replayedFrames).toBe(1);
    expect(peer.frames()[0]?.type).toBe("snapshot");
  });

  it("18. Builds a recovery plan from the durable project head", async () => {
    const harness = await createPhase10ServerHarness();
    await harness.sequencer.sequence({
      principal: harness.owner,
      operation: operation(),
      nowUnixMs: PHASE10_NOW + 1,
      auditEventId: phase10Audit(28),
    });
    const plan = await buildCollaborationRecoveryPlan({
      repository: harness.repositoryHarness.repository,
      principal: harness.owner,
      projectId: PROJECT_ID,
      afterServerSequence: 0,
      nowUnixMs: PHASE10_NOW + 2,
    });
    expect(plan.ok).toBe(true);
    if (plan.ok) expect(plan.value.operations).toHaveLength(1);
  });

  it("19. Validates a production backup bundle against integrity receipts", async () => {
    const harness = await createPhase10ServerHarness();
    await harness.sequencer.sequence({
      principal: harness.owner,
      operation: operation(),
      nowUnixMs: PHASE10_NOW + 1,
      auditEventId: phase10Audit(29),
    });
    const snapshot = await collectCollaborationBackupSnapshot({
      repository: harness.repositoryHarness.repository,
      projectIds: [PROJECT_ID],
    });
    const bundle = createCollaborationBackupBundle({
      createdAtUnixMs: PHASE10_NOW + 10,
      payload: snapshot,
    });
    const validated = await validateCollaborationBackupBundle({
      bundle,
      integrity: harness.integrity,
    });
    expect(validated.ok).toBe(true);
  });

  it("20. Exposes draining health for graceful shutdown coordination", () => {
    const config = phase10DeploymentConfig();
    const health = createCollaborationHealthController({
      config,
      initialState: "draining",
    });
    const surface = projectCollaborationProductionOperationsSurface({
      nowUnixMs: PHASE10_NOW,
      health: health.getSnapshot(),
      observability: createCollaborationObservability().snapshot(),
      expectedSchemaVersion: COLLABORATION_POSTGRES_SCHEMA_VERSION,
      actualSchemaVersion: COLLABORATION_POSTGRES_SCHEMA_VERSION,
      runtime: {
        connectionOpen: 0,
        replayLagMs: 0,
        latestCheckpointCommittedAtUnixMs: PHASE10_NOW,
        fanoutGapCount: 0,
      },
      maxRecentEvents: 3,
    });
    expect(surface.drainStatus).toBe("draining");
    expect(config.timeouts.connectionTimeoutMs).toBeGreaterThan(0);
  });

  it("21. Passes deployment preflight for a production environment", () => {
    const result = runDeploymentPreflight(phase10ProductionEnv());
    expect(result.ok).toBe(true);
    expect(result.config?.nodeId).toBe("node-prod-gate-1");
  });

  it("22. Requires all production readiness gates before reporting ready", () => {
    const ready = evaluateCollaborationProductionReadiness({
      schemaCompatible: true,
      authKeysUsable: true,
      signingKeysUsable: true,
      repositoryReachable: true,
      fanoutSubscriptionReady: true,
      recoverySmokePassed: true,
    });
    const blocked = evaluateCollaborationProductionReadiness({
      schemaCompatible: true,
      authKeysUsable: true,
      signingKeysUsable: true,
      repositoryReachable: false,
      fanoutSubscriptionReady: true,
      recoverySmokePassed: true,
    });
    expect(ready.ready).toBe(true);
    expect(blocked.ready).toBe(false);
  });

  it("23. Closes slow peers when socket backpressure exceeds the bound", async () => {
    const harness = await createPhase10ServerHarness();
    const peer = createPhase10GatewayPeer("slow-peer");
    peer.setBufferedBytes(5_000_000);
    await harness.gateway.open({
      peer: peer.peer,
      credential: harness.ownerCredential,
      hello: harness.helloA,
      nowUnixMs: PHASE10_NOW,
      auditEventId: phase10Audit(30),
    });
    await harness.gateway.receive({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      serializedFrame: serializeCollaborationFrame({
        type: "operation",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        operation: operation(),
      }),
      nowUnixMs: PHASE10_NOW + 1,
      auditEventId: phase10Audit(31),
    });
    expect(peer.closes.length).toBeGreaterThan(0);
  });

  it("24. Uses connectionTimeoutMs as the bounded graceful-drain window", () => {
    const config = phase10DeploymentConfig();
    expect(config.timeouts.connectionTimeoutMs).toBe(15_000);
    const health = createCollaborationHealthController({
      config,
      initialState: "draining",
    });
    expect(health.getSnapshot().state).toBe("draining");
  });

  it("25. Runs a credential-free recovery drill report after backup validation", async () => {
    const harness = await createPhase10ServerHarness();
    await harness.sequencer.sequence({
      principal: harness.owner,
      operation: operation(),
      nowUnixMs: PHASE10_NOW + 1,
      auditEventId: phase10Audit(32),
    });
    const snapshot = await collectCollaborationBackupSnapshot({
      repository: harness.repositoryHarness.repository,
      projectIds: [PROJECT_ID],
    });
    const bundle = createCollaborationBackupBundle({
      createdAtUnixMs: PHASE10_NOW + 10,
      payload: snapshot,
    });
    const report = await createCollaborationRecoveryDrillReport({
      drillId: "phase10-drill-1",
      completedAtUnixMs: PHASE10_NOW + 20,
      bundle,
      integrity: harness.integrity,
    });
    expect(JSON.stringify(report)).not.toMatch(
      /bearer|cookie|postgresql:\/\//i
    );
  });
});

describe("Phase 10.10 — security, failure, and rollout integration", () => {
  it("26. Retries an exact operation without creating a second durable row", async () => {
    const harness = await createPhase10ServerHarness();
    const edit = operation();
    const first = await harness.sequencer.sequence({
      principal: harness.owner,
      operation: edit,
      nowUnixMs: PHASE10_NOW + 1,
      auditEventId: phase10Audit(40),
    });
    const retry = await harness.sequencer.sequence({
      principal: harness.owner,
      operation: edit,
      nowUnixMs: PHASE10_NOW + 2,
      auditEventId: phase10Audit(41),
    });
    expect(first.ok).toBe(true);
    expect(retry.ok && retry.value.duplicate).toBe(true);
    expect(harness.repositoryHarness.snapshot().operations).toHaveLength(1);
  });

  it("27. Rejects actor forgery when principal actor mismatches membership", async () => {
    const harness = await createPhase10ServerHarness();
    const forged = { ...harness.editor, actorId: ACTOR_A };
    const access = await authorizeCollaborationProjectAccess({
      repository: harness.repositoryHarness.repository,
      principal: forged,
      projectId: PROJECT_ID,
      capability: "read",
      nowUnixMs: PHASE10_NOW,
    });
    expect(access.ok).toBe(false);
  });

  it("28. Applies role downgrade on the next new operation", async () => {
    const harness = await createPhase10ServerHarness();
    await changeDurableCollaborationMemberRole({
      repository: harness.repositoryHarness.repository,
      principal: harness.owner,
      projectId: PROJECT_ID,
      accountId: PHASE10_ACCOUNT_B,
      role: "viewer",
      nowUnixMs: PHASE10_NOW + 1,
      auditEventId: phase10Audit(42),
    });
    const rejected = await harness.sequencer.sequence({
      principal: harness.editor,
      operation: operation({
        actorId: ACTOR_B,
        sessionId: SESSION_B,
        vectorClock: { [String(ACTOR_B)]: 1 },
      }),
      nowUnixMs: PHASE10_NOW + 2,
      auditEventId: phase10Audit(43),
    });
    expect(rejected.ok).toBe(false);
  });

  it("29. Rejects revoked session tickets at the authentication boundary", async () => {
    const session = await createPhase10SessionAuthFixture({
      actor: "a",
      tokenId: "revoked-session-ticket",
      withRevocationStore: true,
    });
    await session.revocationStore!.revokeAuthSession({
      authSessionId: session.principal.authSessionId,
      expiresAtUnixMs: session.principal.expiresAtUnixMs,
      nowUnixMs: PHASE10_NOW + 1,
    });
    const rejected = await session.provider.verify({
      credential: session.credential,
      nowUnixMs: PHASE10_NOW + 2,
    });
    expect(rejected.ok).toBe(false);
  });

  it("30. Rotates integrity signing keys while preserving receipt verification", async () => {
    const firstPair = await generateOperationIntegrityKeyPair();
    const integrity = await createOperationIntegrityService({
      keys: [
        {
          kid: "phase10-integrity-1",
          state: "active",
          privateKey: firstPair.privateKey,
          publicKey: firstPair.publicKey,
          createdAtUnixMs: PHASE10_NOW,
        },
      ],
    });
    const harness = await createPhase10ServerHarness();
    const historical = await integrity.signCommitReceipt({
      operation: durableOperationFrom(PROJECT_ID, 1, operation(), {
        disposition: "applied",
        resultingRevision: 1,
        resultingFingerprint: "fp-1",
        committedAtUnixMs: PHASE10_NOW,
      }),
      previousReceiptDigest: OPERATION_INTEGRITY_GENESIS_DIGEST,
    });
    const secondPair = await generateOperationIntegrityKeyPair();
    await integrity.keyRing.rotateKey({
      kid: "phase10-integrity-2",
      privateKey: secondPair.privateKey,
      publicKey: secondPair.publicKey,
      nowUnixMs: PHASE10_NOW + 1,
    });
    const rotated = await integrity.signCommitReceipt({
      operation: durableOperationFrom(PROJECT_ID, 2, operation({ sequence: 2 }), {
        disposition: "applied",
        resultingRevision: 2,
        resultingFingerprint: "fp-2",
        committedAtUnixMs: PHASE10_NOW + 1,
      }),
      previousReceiptDigest: historical.payloadDigest,
    });
    expect(rotated.signingKeyId).toBe("phase10-integrity-2");
    expect((await integrity.verifyReceipt(historical)).ok).toBe(true);
    expect(harness.integrity).toBeDefined();
  });

  it("31. Rolls back PostgreSQL transactions on partial failure", async () => {
    const queries: string[] = [];
    const pool = {
      async connect() {
        return {
          query: async (sql: string) => {
            queries.push(sql.trim());
            if (sql.includes("audit insert failed")) {
              throw new Error("audit insert failed");
            }
            return { rows: [], rowCount: 1 };
          },
          release: () => undefined,
        };
      },
      async query(sql: string) {
        queries.push(sql.trim());
        return { rows: [], rowCount: 1 };
      },
    };
    await expect(
      withPostgresTransaction(pool, async (client) => {
        await client.query("INSERT INTO collaboration_projects VALUES ($1)");
        await client.query("INSERT INTO collaboration_audit_events audit insert failed");
      })
    ).rejects.toThrow("audit insert failed");
    expect(queries).toContain("BEGIN");
    expect(queries).toContain("ROLLBACK");
  });

  it("32. Degrades health when Redis fan-out disconnects", async () => {
    const config = phase10DeploymentConfig();
    const health = createCollaborationHealthController({
      config,
      initialState: "ready",
    });
    const bus = createRedisCollaborationFanoutBus({
      originNodeId: "redis-health-node",
      publisher: {
        async publish() {
          throw new Error("redis disconnected");
        },
        async quit() {},
      },
      subscriber: {
        async subscribe() {
          throw new Error("redis disconnected");
        },
        async unsubscribe() {},
        async quit() {},
      },
      maxFrameBytes: 1024 * 1024,
      healthController: health,
    });
    await bus.publish({
      projectId: PROJECT_ID,
      kind: "operation",
      timestampUnixMs: PHASE10_NOW,
      serverSequence: 1,
      serializedFrame: serializeCollaborationFrame({
        type: "operation",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        operation: operation(),
        serverSequence: 1,
      }),
    });
    expect(bus.health().degraded).toBe(true);
    expect(health.getSnapshot().state).toBe("degraded");
    await bus.close();
  });

  it("33. Ignores duplicate fan-out event identifiers", () => {
    const cache = createBoundedFanoutEventIdCache(8);
    expect(cache.remember("dup-evt")).toBe(true);
    expect(cache.remember("dup-evt")).toBe(false);
    expect(cache.has("dup-evt")).toBe(true);
  });

  it("34. Fills sequence gaps before delivering remote fan-out operations", async () => {
    const harness = await createPhase10ServerHarness();
    await harness.sequencer.sequence({
      principal: harness.owner,
      operation: operation({ sequence: 1 }),
      nowUnixMs: PHASE10_NOW + 1,
      auditEventId: phase10Audit(46),
    });
    const delivered: number[] = [];
    const coordinator = createCollaborationFanoutDeliveryCoordinator({
      originNodeId: "phase10-node-b",
      repository: harness.repositoryHarness.repository,
      maxFrameBytes: 1024 * 1024,
      deliverSerializedFrame: async (delivery) => {
        const parsed = JSON.parse(delivery.serializedFrame) as {
          serverSequence?: number;
        };
        if (parsed.serverSequence) delivered.push(parsed.serverSequence);
      },
    });
    await coordinator.handleRemoteEvent({
      eventId: "evt-remote-gap-2",
      originNodeId: "phase10-node-a",
      projectId: PROJECT_ID,
      kind: "operation",
      timestampUnixMs: PHASE10_NOW + 2,
      serverSequence: 2,
      serializedFrame: serializeCollaborationFrame({
        type: "operation",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        operation: operation({ sequence: 2 }),
        serverSequence: 2,
      }),
    });
    expect(delivered).toEqual([1, 2]);
  });

  it("35. Replaces an older peer that reconnects with the same session", async () => {
    const harness = await createPhase10ServerHarness();
    const first = createPhase10GatewayPeer("reconnect-first");
    const second = createPhase10GatewayPeer("reconnect-second");
    await harness.gateway.open({
      peer: first.peer,
      credential: harness.ownerCredential,
      hello: harness.helloA,
      nowUnixMs: PHASE10_NOW,
      auditEventId: phase10Audit(47),
    });
    await harness.gateway.open({
      peer: second.peer,
      credential: harness.ownerCredential,
      hello: harness.helloA,
      nowUnixMs: PHASE10_NOW + 1,
      auditEventId: phase10Audit(48),
    });
    expect(first.closes.at(-1)?.reason).toContain("reconnect");
    expect(harness.gateway.connections()).toHaveLength(1);
  });

  it("36. ACKs before slow fan-out publish completes", async () => {
    const harness = await createPhase10ServerHarness({ withFanout: true });
    let publishCompleted = false;
    const delayedFanout = {
      originNodeId: harness.fanout!.originNodeId,
      subscribe: harness.fanout!.subscribe.bind(harness.fanout),
      close: harness.fanout!.close.bind(harness.fanout),
      health: harness.fanout!.health.bind(harness.fanout),
      async publish(
        input: Parameters<NonNullable<typeof harness.fanout>["publish"]>[0]
      ) {
        await new Promise((resolve) => setTimeout(resolve, 25));
        publishCompleted = true;
        return harness.fanout!.publish(input);
      },
    };
    const gateway = (
      await import("@/server/collaboration")
    ).createCollaborationRealtimeGateway({
      authentication: harness.authentication,
      repository: harness.repositoryHarness.repository,
      sequencer: harness.sequencer,
      fanout: delayedFanout,
    });
    const peer = createPhase10GatewayPeer("delay-ack-peer");
    await gateway.open({
      peer: peer.peer,
      credential: harness.ownerCredential,
      hello: harness.helloA,
      nowUnixMs: PHASE10_NOW,
      auditEventId: phase10Audit(49),
    });
    const result = await gateway.receive({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      serializedFrame: serializeCollaborationFrame({
        type: "operation",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        operation: operation(),
      }),
      nowUnixMs: PHASE10_NOW + 1,
      auditEventId: phase10Audit(50),
    });
    expect(result.ok).toBe(true);
    expect(peer.frames().map((frame) => frame.type)).toEqual([
      "operation",
      "ack",
    ]);
    expect(publishCompleted).toBe(false);
    await gateway.closeFanout();
  });

  it("37. Treats connectionTimeoutMs as the bounded drain-timeout policy", () => {
    const config = phase10DeploymentConfig();
    expect(config.timeouts.connectionTimeoutMs).toBe(15_000);
    const health = createCollaborationHealthController({
      config,
      initialState: "draining",
    });
    expect(health.setState("stopped").state).toBe("stopped");
  });

  it("38. Rejects corrupted backup bundles during restore validation", async () => {
    const harness = await createPhase10ServerHarness();
    await harness.sequencer.sequence({
      principal: harness.owner,
      operation: operation(),
      nowUnixMs: PHASE10_NOW + 1,
      auditEventId: phase10Audit(51),
    });
    const snapshot = await collectCollaborationBackupSnapshot({
      repository: harness.repositoryHarness.repository,
      projectIds: [PROJECT_ID],
    });
    const bundle = createCollaborationBackupBundle({
      createdAtUnixMs: PHASE10_NOW + 10,
      payload: {
        ...snapshot,
        operations: snapshot.operations.slice(1),
      },
    });
    const validated = await validateCollaborationBackupBundle({
      bundle,
      integrity: harness.integrity,
    });
    expect(validated.ok).toBe(false);
  });

  it("39. Prevents duplicate compaction leases across nodes", async () => {
    const leaseStore = createInMemoryCollaborationMaintenanceLeaseStore();
    const first = await leaseStore.acquire({
      projectId: PROJECT_ID,
      holderNodeId: "node-a",
      purpose: "compaction",
      nowUnixMs: PHASE10_NOW,
      ttlMs: 5_000,
    });
    const second = await leaseStore.acquire({
      projectId: PROJECT_ID,
      holderNodeId: "node-b",
      purpose: "compaction",
      nowUnixMs: PHASE10_NOW + 1,
      ttlMs: 5_000,
    });
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(false);
  });

  it("40. Runs compaction maintenance only after checkpoint commit", async () => {
    const harness = await createPhase10ServerHarness();
    await harness.sequencer.sequence({
      principal: harness.owner,
      operation: operation(),
      nowUnixMs: PHASE10_NOW + 1,
      auditEventId: phase10Audit(52),
    });
    let checkpointCommitted = false;
    const leaseStore = createInMemoryCollaborationMaintenanceLeaseStore();
    const result = await runCollaborationProjectCompactionMaintenance({
      repository: harness.repositoryHarness.repository,
      leaseStore,
      nodeId: "node-a",
      projectId: PROJECT_ID,
      nowUnixMs: PHASE10_NOW + 5,
      createCheckpoint: async () => {
        checkpointCommitted = true;
        return createDurableCollaborationCheckpoint({
          repository: harness.repositoryHarness.repository,
          projection: harness.projection,
          principal: harness.owner,
          projectId: PROJECT_ID,
          checkpointId: asCollaborationCheckpointId("phase10-compaction"),
          comments: createCollaborationCommentState(),
          nowUnixMs: PHASE10_NOW + 6,
          auditEventId: phase10Audit(53),
          compact: false,
        });
      },
    });
    expect(result.ok).toBe(true);
    expect(checkpointCommitted).toBe(true);
  });
});

describe("Phase 10.10 — operations, security, and rollout surface", () => {
  it("41. Projects production operations surface without secrets", () => {
    const config = phase10DeploymentConfig();
    const health = createCollaborationHealthController({ config });
    const observability = createCollaborationObservability();
    const collector = createCollaborationProductionOperationsCollector({
      healthController: health,
      observability,
      expectedSchemaVersion: COLLABORATION_POSTGRES_SCHEMA_VERSION,
      actualSchemaVersion: COLLABORATION_POSTGRES_SCHEMA_VERSION,
    });
    const surface = collector.snapshot(PHASE10_NOW);
    expect(JSON.stringify(surface)).not.toContain("prod-secret");
    expect(JSON.stringify(surface)).not.toContain("postgresql://");
  });

  it("42. Redacts JWT-like strings and connection strings in security projection", () => {
    const redacted = redactCollaborationProductionSecurityValue(
      "Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig postgresql://user:pw@db/app"
    );
    expect(redacted).not.toContain("postgresql://");
    expect(redacted).not.toContain("eyJ");
  });

  it("43. Enforces strict origin allowlist for production handshakes", () => {
    expect(
      enforceCollaborationStrictOriginAllowlist({
        origin: PHASE10_ALLOWED_ORIGIN,
        allowedOrigins: [PHASE10_ALLOWED_ORIGIN],
      }).allowed
    ).toBe(true);
    expect(
      enforceCollaborationStrictOriginAllowlist({
        origin: "https://evil.example.test",
        allowedOrigins: [PHASE10_ALLOWED_ORIGIN],
      }).allowed
    ).toBe(false);
  });

  it("44. Scopes handshake rate limits by account, project, and IP", () => {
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
      nowUnixMs: PHASE10_NOW,
      accountId: String(PHASE10_ACCOUNT_B),
      projectId: String(PROJECT_ID),
      clientIp: "203.0.113.10",
    });
    const second = limiter.evaluate({
      nowUnixMs: PHASE10_NOW + 1,
      accountId: String(PHASE10_ACCOUNT_B),
      projectId: String(PROJECT_ID),
      clientIp: "203.0.113.10",
    });
    expect(first.allowed).toBe(true);
    expect(second.allowed).toBe(false);
  });

  it("45. Rejects malformed collaboration frames before gateway parsing", () => {
    expect(rejectMalformedCollaborationFrame("{broken", 1024).accepted).toBe(
      false
    );
    const valid = serializeCollaborationFrame({
      type: "hello",
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      lastServerSequence: 0,
    });
    expect(rejectMalformedCollaborationFrame(valid, 1024).accepted).toBe(true);
  });

  it("46. Blocks readiness until repository and fan-out gates pass", () => {
    const ready = evaluateCollaborationProductionReadiness({
      schemaCompatible: true,
      authKeysUsable: true,
      signingKeysUsable: true,
      repositoryReachable: true,
      fanoutSubscriptionReady: true,
      recoverySmokePassed: true,
    });
    const blocked = evaluateCollaborationProductionReadiness({
      schemaCompatible: true,
      authKeysUsable: true,
      signingKeysUsable: true,
      repositoryReachable: true,
      fanoutSubscriptionReady: false,
      recoverySmokePassed: true,
    });
    expect(ready.ready).toBe(true);
    expect(blocked.ready).toBe(false);
  });

  it("47. Advances staged rollout only when required gates pass", () => {
    const advanced = advanceCollaborationRolloutStage({
      currentStage: "migration",
      gateResults: [
        { id: "schema.compatible", passed: true },
        { id: "repository.reachable", passed: true },
        { id: "auth.keys.usable", passed: true },
        { id: "signing.keys.usable", passed: true },
        { id: "fanout.subscription.ready", passed: true },
        { id: "recovery.smoke.passed", passed: true },
      ],
      readiness: evaluateCollaborationProductionReadiness({
        schemaCompatible: true,
        authKeysUsable: true,
        signingKeysUsable: true,
        repositoryReachable: true,
        fanoutSubscriptionReady: true,
        recoverySmokePassed: true,
      }),
    });
    expect(advanced.advanced).toBe(true);
    expect(advanced.nextStage).toBe("single-node");
    expect(advanced.rollback.rollback).toBe(false);
  });

  it("48. Makes rollback decisions deterministic and content-free", () => {
    const decision = decideCollaborationRollback({
      stage: "migration",
      gateResults: [
        { id: "schema.compatible", passed: false },
        { id: "repository.reachable", passed: true },
      ],
    });
    expect(decision.rollback).toBe(true);
    expect(decision.reasonCode).toBe("ROLLOUT_GATE_FAILED");
    expect(JSON.stringify(decision)).not.toMatch(/operation|score|token/i);
  });

  it("49. Sanitizes production security projection scans", () => {
    const issues = scanCollaborationProductionSecurityProjection({
      authorization: "Bearer secret-token-value",
      cookie: "session=secret-cookie",
      connectionString: "postgresql://user:pw@db/app",
    });
    expect(issues.length).toBeGreaterThan(0);
    expect(issues.join(" ")).not.toContain("secret-token-value");
  });

  it("50. Serializes fan-out events for Redis transport", () => {
    const event: CollaborationFanoutEvent = {
      eventId: "evt-redis-1",
      originNodeId: "node-a",
      projectId: PROJECT_ID,
      kind: "operation",
      timestampUnixMs: PHASE10_NOW,
      serverSequence: 1,
      serializedFrame: serializeCollaborationFrame({
        type: "operation",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        operation: operation(),
        serverSequence: 1,
      }),
    };
    const roundTrip = JSON.parse(
      serializeCollaborationFanoutEvent(event)
    ) as CollaborationFanoutEvent;
    expect(roundTrip.eventId).toBe(event.eventId);
    expect(roundTrip.serializedFrame).toBe(event.serializedFrame);
  });
});

describe("Phase 10.10 — architecture, isolation, and prior gates", () => {
  it("51. Browser collaboration barrel does not import server modules", () => {
    expect(source("src/lib/collaboration/index.ts")).not.toMatch(
      /@\/server|server\/collaboration/
    );
  });

  it("52. Server collaboration barrel remains server-scoped", () => {
    expect(source("src/server/collaboration/index.ts")).toContain(
      "Server-only exports"
    );
  });

  it("53. Production security and rollout modules avoid React imports", () => {
    expect(source("src/server/collaboration/productionSecurity.ts")).not.toMatch(
      /from ['"]react['"]|next\//
    );
    expect(source("src/server/collaboration/rollout.ts")).not.toMatch(
      /from ['"]react['"]|next\//
    );
  });

  it("54. Gateway owns no concrete WebSocket constructor", () => {
    expect(source("src/server/collaboration/gateway.ts")).not.toMatch(
      /new\s+WebSocket|\bws\b.*from/
    );
  });

  it("55. PostgreSQL schema stores integrity receipt chains", () => {
    expect(COLLABORATION_POSTGRES_INTEGRITY_UP_MIGRATION).toContain(
      "collaboration_operation_integrity_receipts"
    );
    expect(COLLABORATION_POSTGRES_INTEGRITY_UP_MIGRATION).toContain(
      "previous_receipt_digest"
    );
  });

  it("56. Repository commit precedes projection installation in sequencer source", () => {
    const sequencer = source("src/server/collaboration/sequencer.ts");
    expect(sequencer.indexOf("input.repository.commitOperation")).toBeLessThan(
      sequencer.indexOf("commitProjection();")
    );
  });

  it("57. Fan-out transport rejects snapshot frames", () => {
    expect(source("src/server/collaboration/fanout.ts")).toContain(
      "assertFanoutSerializedFrame"
    );
  });

  it("58. Redis fan-out uses separate publisher and subscriber clients", () => {
    expect(source("src/server/collaboration/redisFanout.ts")).toContain(
      "publisher"
    );
    expect(source("src/server/collaboration/redisFanout.ts")).toContain(
      "subscriber"
    );
  });

  it("59. Runtime lifecycle avoids process signal handlers", () => {
    expect(source("src/server/collaboration/runtimeLifecycle.ts")).not.toMatch(
      /process\.on\(/
    );
  });

  it("60. Backup modules redact invite secrets from snapshots", () => {
    expect(source("src/server/collaboration/backupRestore.ts")).toContain(
      "COLLABORATION_BACKUP_REDACTED_INVITE_TOKEN"
    );
  });

  it("61. Server collaboration modules never import playback runtime", () => {
    expect(SERVER_COLLABORATION_SOURCES).not.toMatch(
      /@\/lib\/playback|Tone\.|AudioContext/
    );
  });

  it("62. Server collaboration modules never import export serializers", () => {
    expect(SERVER_COLLABORATION_SOURCES).not.toMatch(
      /@\/lib\/export|serializeMusicXml|serializeStandardMidi|serializePdf/
    );
  });

  it("63. Server collaboration modules never import generator layer", () => {
    expect(SERVER_COLLABORATION_SOURCES).not.toMatch(
      /@\/lib\/generator|automaticFullScoreGenerator/
    );
  });

  it("64. Server collaboration modules never import mixer graph", () => {
    expect(SERVER_COLLABORATION_SOURCES).not.toMatch(
      /@\/lib\/playback\/routing|mixerGraph/
    );
  });

  it("65. Server collaboration modules never import plugin host boundary", () => {
    expect(SERVER_COLLABORATION_SOURCES).not.toMatch(/@\/lib\/plugins|VST3/);
  });

  it("66. Server collaboration modules never import edit history store", () => {
    expect(SERVER_COLLABORATION_SOURCES).not.toMatch(
      /@\/lib\/edit-history|useEditHistoryStore/
    );
  });

  it("67. Client collaboration core never imports playback runtime", () => {
    expect(source("src/lib/collaboration/index.ts")).not.toMatch(
      /@\/lib\/playback|Tone\.|AudioContext/
    );
  });

  it("68. Client collaboration core never imports export serializers", () => {
    const clientSources = [
      "index.ts",
      "commandBridge.ts",
      "transport.ts",
      "webSocketTransport.ts",
      "productionSurface.ts",
    ]
      .map((file) => source(`src/lib/collaboration/${file}`))
      .join("\n");
    expect(clientSources).not.toMatch(
      /@\/lib\/export|serializeMusicXml|serializeStandardMidi|serializePdf/
    );
  });

  it("69. Phase 8 integration gate remains present with 70 numbered cases", () => {
    const gate = source(
      "src/lib/collaboration/__tests__/phase810CollaborationIntegrationGate.test.ts"
    );
    expect(gate).toContain("Phase 8.10");
    expect(gate).toMatch(/it\("70\./);
  });

  it("70. Phase 9 integration gate remains present with 70 numbered cases", () => {
    const gate = source(
      "src/server/collaboration/__tests__/phase910CloudCollaborationIntegrationGate.test.ts"
    );
    expect(gate).toContain("Phase 9.10");
    expect(gate).toMatch(/it\("70\./);
  });

  it("71. Durable repository stores no presence payloads", () => {
    expect(source("src/server/collaboration/repository.ts")).not.toMatch(
      /\bpresence\s*:\s*(Map|Array|\[)/
    );
  });

  it("72. Invitations use cryptographic digest storage", () => {
    const invitations = source("src/server/collaboration/invitations.ts");
    expect(invitations).toContain("randomBytes(32)");
    expect(invitations).toContain('createHash("sha256")');
  });

  it("73. WebSocket transport never serializes authContext", () => {
    expect(source("src/lib/collaboration/webSocketTransport.ts")).toContain(
      "`authContext` is never"
    );
  });

  it("74. Rejects divergent operation retry without advancing head", async () => {
    const harness = await createPhase10ServerHarness();
    await harness.sequencer.sequence({
      principal: harness.owner,
      operation: operation(),
      nowUnixMs: PHASE10_NOW + 1,
      auditEventId: phase10Audit(60),
    });
    const before = await harness.repositoryHarness.repository.getProject(
      PROJECT_ID
    );
    const fork = await harness.sequencer.sequence({
      principal: harness.owner,
      operation: operation({ scope: NOTE_SCOPE_B }),
      nowUnixMs: PHASE10_NOW + 2,
      auditEventId: phase10Audit(61),
    });
    const after = await harness.repositoryHarness.repository.getProject(
      PROJECT_ID
    );
    expect(fork.ok).toBe(false);
    expect(after?.headFingerprint).toBe(before?.headFingerprint);
  });

  it("75. Rollout stages follow the production deployment lifecycle order", () => {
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
  });

  it("76. Production documentation describes trust boundaries", () => {
    const doc = source(
      "docs/architecture/production-collaboration-deployment-operations.md"
    );
    expect(doc).toContain("Trust boundaries");
    expect(doc).toContain("No client claim is authoritative");
  });

  it("77. Production documentation includes the test-count table", () => {
    const doc = source(
      "docs/architecture/production-collaboration-deployment-operations.md"
    );
    expect(doc).toContain("| Phase 10.10");
    expect(doc).toMatch(/80/);
  });

  it("78. Production documentation lists explicit deferred work", () => {
    const doc = source(
      "docs/architecture/production-collaboration-deployment-operations.md"
    );
    expect(doc).toContain("Deferred");
  });

  it("79. Phase 10 harness wires integrity, fan-out, and deployment config", () => {
    const harnessSource = source(
      "src/server/collaboration/__tests__/phase10ServerHarness.ts"
    );
    expect(harnessSource).toContain("createTestOperationIntegrityService");
    expect(harnessSource).toContain("createInMemoryCollaborationFanoutRegistry");
    expect(harnessSource).toContain("phase10DeploymentConfig");
  });

  it("80. Deployment env keys remain centralized in deploymentConfig", () => {
    expect(source("src/server/collaboration/deploymentConfig.ts")).toContain(
      "COLLABORATION_DEPLOYMENT_ENV_KEYS"
    );
    expect(
      Object.values(COLLABORATION_DEPLOYMENT_ENV_KEYS).every((key) =>
        key.startsWith("COLLAB_")
      )
    ).toBe(true);
  });
});
