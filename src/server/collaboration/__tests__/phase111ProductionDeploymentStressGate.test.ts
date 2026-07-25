/**
 * Phase 10.11 — Optional production collaboration deployment stress gate.
 *
 * Run: npm run test:collaboration-deployment-stress
 */

import { describe, expect, it } from "vitest";
import {
  COLLABORATION_PROTOCOL_VERSION,
  asCollaborationCheckpointId,
  asCollaborationSessionId,
  createCollaborationCommentState,
  createCollaborationOperation,
  serializeCollaborationFrame,
} from "@/lib/collaboration";
import {
  ACTOR_A,
  PROJECT_ID,
  SESSION_A,
  operation,
} from "@/lib/collaboration/__tests__/phase8CollaborationHarness";
import {
  HISTORY_COMMAND_VERSION,
  HISTORY_NOOP_TYPE,
  asEditCommandId,
  asEditTransactionId,
  createEditCommandEnvelope,
  createEditTransaction,
} from "@/lib/editing/commandBus";
import {
  createBoundedFanoutEventIdCache,
  createCollaborationFanoutDeliveryCoordinator,
  createInMemoryCollaborationFanoutRegistry,
  type CollaborationFanoutEvent,
} from "@/server/collaboration/fanout";
import {
  OPERATION_INTEGRITY_GENESIS_DIGEST,
  asCollaborationAuditEventId,
  collectCollaborationBackupSnapshot,
  createCollaborationBackupBundle,
  createCollaborationNodeWebSocketRuntime,
  createCollaborationRealtimeGateway,
  createCollaborationRecoveryDrillReport,
  createCollaborationSessionTicketKeyRing,
  createDurableCollaborationCheckpoint,
  createInMemoryCollaborationSessionRevocationStore,
  createSessionTicketCollaborationAuthenticationProvider,
  createTestOperationIntegrityService,
  durableOperationFrom,
  generateSessionTicketKeyPair,
  validateCollaborationBackupBundle,
  withPostgresTransaction,
  type CollaborationNodeWebSocket,
  type CollaborationNodeWebSocketMessage,
  type CollaborationNodeWebSocketRequest,
  type CollaborationRuntimeTimer,
  type CollaborationServerPolicy,
  type PostgresPool,
  type PostgresPoolClient,
  type PostgresQueryResult,
} from "@/server/collaboration";
import {
  PHASE10_ALLOWED_ORIGIN,
  PHASE10_NOW,
  createPhase10ServerHarness,
  phase10Audit,
  phase10Principal,
} from "./phase10ServerHarness";

const STRESS_POLICY: CollaborationServerPolicy = {
  maxProjectNameLength: 160,
  maxMembersPerProject: 200,
  maxPendingInvitesPerProject: 100,
  inviteTtlMs: 7 * 24 * 60 * 60 * 1_000,
  maxReplayOperations: 25_000,
  maxConnectionsPerAccount: 250,
  maxConnectionsPerProject: 250,
  maxOperationsPerWindow: 25_000,
  operationRateWindowMs: 60_000,
  maxFrameBytes: 1024 * 1024,
};

function flushAsyncWork() {
  return new Promise<void>((resolve) => setImmediate(resolve));
}

async function flushRuntimeWork() {
  for (let index = 0; index < 8; index += 1) {
    await flushAsyncWork();
  }
}

class NoopRuntimeTimer implements CollaborationRuntimeTimer {
  schedule(delayMs: number, callback: () => void) {
    void delayMs;
    void callback;
    return () => undefined;
  }
}

class StressFakeNodeWebSocket implements CollaborationNodeWebSocket {
  bufferedAmount = 0;
  readyState = 1;
  readonly sent: string[] = [];
  readonly closes: Array<{ code?: number; reason?: string }> = [];
  private readonly listeners = {
    message: new Set<(message: CollaborationNodeWebSocketMessage) => void>(),
    close: new Set<() => void>(),
    error: new Set<(error: Error) => void>(),
  };

  send(data: string) {
    this.sent.push(data);
  }

  close(code?: number, reason?: string) {
    this.readyState = 3;
    this.closes.push({ code, reason });
    for (const listener of this.listeners.close) listener();
  }

  on(
    event: "message" | "close" | "error",
    listener:
      | ((message: CollaborationNodeWebSocketMessage) => void)
      | (() => void)
      | ((error: Error) => void)
  ) {
    if (event === "message") {
      this.listeners.message.add(
        listener as (message: CollaborationNodeWebSocketMessage) => void
      );
      return;
    }
    if (event === "close") {
      this.listeners.close.add(listener as () => void);
      return;
    }
    this.listeners.error.add(listener as (error: Error) => void);
  }

  emitMessage(message: CollaborationNodeWebSocketMessage) {
    for (const listener of this.listeners.message) listener(message);
  }
}

function authorizedRequest(): CollaborationNodeWebSocketRequest {
  return {
    headers: {
      origin: PHASE10_ALLOWED_ORIGIN,
      authorization: "Bearer phase10-token-a",
    },
  };
}

function helloFrame(sessionId: string) {
  return serializeCollaborationFrame({
    type: "hello",
    protocolVersion: COLLABORATION_PROTOCOL_VERSION,
    projectId: PROJECT_ID,
    sessionId: asCollaborationSessionId(sessionId),
    lastServerSequence: 0,
  });
}

function noopOperation(sequence: number) {
  return createCollaborationOperation({
    projectId: PROJECT_ID,
    sessionId: SESSION_A,
    actorId: ACTOR_A,
    clientSequence: sequence,
    baseRevision: 0,
    lamport: sequence,
    vectorClock: { [String(ACTOR_A)]: sequence },
    kind: "edit",
    scope: {
      kind: "note",
      entityIds: [`stress-note-${String(sequence)}`],
      measureIds: [`stress-measure-${String(Math.ceil(sequence / 4))}`],
      mutation: "update",
    },
    transaction: createEditTransaction({
      id: asEditTransactionId(`stress-noop-tx-${String(sequence)}`),
      commands: [
        createEditCommandEnvelope({
          id: asEditCommandId(`stress-noop-cmd-${String(sequence)}`),
          type: HISTORY_NOOP_TYPE,
          version: HISTORY_COMMAND_VERSION,
          source: "currentPart",
          payload: {},
        }),
      ],
    }),
    createdAtUnixMs: PHASE10_NOW + sequence,
  });
}

function stressDurableOperation(serverSequence: number) {
  return durableOperationFrom(
    PROJECT_ID,
    serverSequence,
    operation({ sequence: serverSequence }),
    {
      disposition: "applied",
      resultingRevision: serverSequence,
      resultingFingerprint: `stress-fp-${serverSequence}`,
      committedAtUnixMs: PHASE10_NOW + serverSequence,
    }
  );
}

class FakePostgresPool implements PostgresPool {
  transactionCount = 0;

  async connect(): Promise<PostgresPoolClient> {
    return {
      query: async (sql, values) => this.query(sql, values),
      release: () => undefined,
    };
  }

  async query<TRow extends Record<string, unknown>>(
    sql: string,
    values?: readonly unknown[]
  ): Promise<PostgresQueryResult<TRow>> {
    void values;
    const normalized = sql.trim();
    if (normalized === "BEGIN") {
      this.transactionCount += 1;
    }
    return { rows: [], rowCount: 1 } as PostgresQueryResult<TRow>;
  }
}

describe("Phase 10.11 — production deployment stress", () => {
  it(
    "1. Verifies 10,000 signed session tickets",
    async () => {
      const { privateKey, publicKey } = await generateSessionTicketKeyPair();
      const keyRing = await createCollaborationSessionTicketKeyRing({
        keys: [{ kid: "stress-ticket-key", state: "active", privateKey, publicKey }],
      });
      const provider = createSessionTicketCollaborationAuthenticationProvider({
        keyRing,
        revocationStore: createInMemoryCollaborationSessionRevocationStore(),
      });
      const principal = phase10Principal("a");
      let verified = 0;
      for (let index = 0; index < 10_000; index += 1) {
        const issued = await keyRing.issueTicket({
          principal,
          nowUnixMs: PHASE10_NOW,
          tokenId: `stress-ticket-${index}`,
          ttlMs: 60_000,
        });
        if (!issued.ok) throw new Error(issued.error.message);
        const result = await provider.verify({
          credential: { scheme: "session", value: issued.value },
          nowUnixMs: PHASE10_NOW + index,
        });
        if (result.ok) verified += 1;
      }
      expect(verified).toBe(10_000);
    },
    60_000
  );

  it(
    "2. Signs 5,000 operation receipts and verifies the full chain",
    async () => {
      const integrity = await createTestOperationIntegrityService(
        "stress-integrity",
        PHASE10_NOW
      );
      const receipts = [];
      let previousDigest: string = OPERATION_INTEGRITY_GENESIS_DIGEST;
      for (let sequence = 1; sequence <= 5_000; sequence += 1) {
        const receipt = await integrity.signCommitReceipt({
          operation: stressDurableOperation(sequence),
          previousReceiptDigest: previousDigest,
        });
        receipts.push(receipt);
        previousDigest = receipt.payloadDigest;
      }
      expect(receipts).toHaveLength(5_000);
      const chain = await integrity.verifyChain({
        projectId: PROJECT_ID,
        receipts,
      });
      expect(chain.ok).toBe(true);
    },
    60_000
  );

  it(
    "3. Executes 1,000 transactional commits through a fake PostgreSQL pool",
    async () => {
      const pool = new FakePostgresPool();
      let writes = 0;
      for (let index = 1; index <= 1_000; index += 1) {
        await withPostgresTransaction(pool, async (client) => {
          await client.query(
            "INSERT INTO collaboration_operations (project_id, server_sequence) VALUES ($1, $2)",
            [String(PROJECT_ID), index]
          );
          writes += 1;
        });
      }
      expect(writes).toBe(1_000);
      expect(pool.transactionCount).toBe(1_000);
    },
    30_000
  );

  it(
    "4. Delivers 5,000 fan-out events across four nodes with duplicates and gaps",
    async () => {
      const harness = await createPhase10ServerHarness({
        auth: "memory",
        policy: STRESS_POLICY,
      });
      for (let sequence = 1; sequence <= 100; sequence += 1) {
        await harness.sequencer.sequence({
          principal: harness.owner,
          operation: operation({ sequence }),
          nowUnixMs: PHASE10_NOW + sequence,
          auditEventId: phase10Audit(100_000 + sequence),
        });
      }
      const registry = createInMemoryCollaborationFanoutRegistry();
      const nodes = ["node-a", "node-b", "node-c", "node-d"].map((nodeId) =>
        registry.createBus(nodeId)
      );
      const dedupe = createBoundedFanoutEventIdCache(8_192);
      const deliveredByNode = new Map<string, number>(
        nodes.map((node) => [node.originNodeId, 0])
      );
      const coordinators = nodes.map((node) =>
        createCollaborationFanoutDeliveryCoordinator({
          originNodeId: node.originNodeId,
          repository: harness.repositoryHarness.repository,
          maxFrameBytes: STRESS_POLICY.maxFrameBytes,
          deliverSerializedFrame: async () => {
            deliveredByNode.set(
              node.originNodeId,
              (deliveredByNode.get(node.originNodeId) ?? 0) + 1
            );
          },
        })
      );
      let acceptedEvents = 0;
      let duplicateEvents = 0;
      for (let index = 0; index < 5_000; index += 1) {
        const originNodeIndex = index % 4;
        const targetNodeIndex = (originNodeIndex + 1) % 4;
        const serverSequence = 1 + (index % 100);
        const eventId = `stress-fanout-${index % 4_750}`;
        if (!dedupe.remember(eventId)) {
          duplicateEvents += 1;
          continue;
        }
        acceptedEvents += 1;
        const event: CollaborationFanoutEvent = {
          eventId,
          originNodeId: nodes[originNodeIndex]!.originNodeId,
          projectId: PROJECT_ID,
          kind: "operation",
          timestampUnixMs: PHASE10_NOW + index,
          serverSequence,
          serializedFrame: serializeCollaborationFrame({
            type: "operation",
            protocolVersion: COLLABORATION_PROTOCOL_VERSION,
            operation: operation({ sequence: serverSequence }),
            serverSequence,
          }),
        };
        await coordinators[targetNodeIndex]!.handleRemoteEvent(event);
      }
      expect(acceptedEvents + duplicateEvents).toBe(5_000);
      expect(duplicateEvents).toBeGreaterThan(0);
      expect(
        [...deliveredByNode.values()].reduce((sum, count) => sum + count, 0)
      ).toBeGreaterThan(0);
      for (const node of nodes) {
        await node.close();
      }
    },
    60_000
  );

  it(
    "5. Opens 200 sockets with reconnect replacement and graceful drain",
    async () => {
      const harness = await createPhase10ServerHarness({
        auth: "memory",
        policy: STRESS_POLICY,
      });
      const gateway = createCollaborationRealtimeGateway({
        authentication: harness.authentication,
        repository: harness.repositoryHarness.repository,
        sequencer: harness.sequencer,
        policy: STRESS_POLICY,
        healthController: harness.health,
      });
      const runtime = createCollaborationNodeWebSocketRuntime({
        gateway,
        allowedOrigins: [PHASE10_ALLOWED_ORIGIN],
        maxFrameBytes: STRESS_POLICY.maxFrameBytes,
        helloTimeoutMs: 60_000,
        timer: new NoopRuntimeTimer(),
        nowUnixMs: () => PHASE10_NOW,
        createAuditEventId: (label) =>
          asCollaborationAuditEventId(`stress-runtime-${label}`),
      });
      const sockets: StressFakeNodeWebSocket[] = [];
      for (let index = 0; index < 200; index += 1) {
        const socket = new StressFakeNodeWebSocket();
        sockets.push(socket);
        runtime.handleConnection(socket, authorizedRequest());
        socket.emitMessage({
          data: helloFrame(`stress-session-${index}`),
          isBinary: false,
        });
      }
      await flushRuntimeWork();
      expect(gateway.connections()).toHaveLength(200);
      let replaced = 0;
      for (let index = 0; index < 50; index += 1) {
        const previous = sockets[index]!;
        const replacement = new StressFakeNodeWebSocket();
        sockets.push(replacement);
        runtime.handleConnection(replacement, authorizedRequest());
        replacement.emitMessage({
          data: helloFrame(`stress-session-${index}`),
          isBinary: false,
        });
        await flushRuntimeWork();
        if (
          previous.closes.some((entry) =>
            entry.reason?.includes("reconnect")
          )
        ) {
          replaced += 1;
        }
      }
      expect(replaced).toBe(50);
      expect(gateway.connections()).toHaveLength(200);
      harness.health.setState("draining");
      expect(harness.health.getSnapshot().state).toBe("draining");
      for (const socket of sockets) {
        socket.close(1000, "stress drain");
      }
      await flushRuntimeWork();
      expect(gateway.connections()).toHaveLength(0);
      harness.health.setState("stopped");
      expect(harness.health.getSnapshot().state).toBe("stopped");
    },
    45_000
  );

  it(
    "6. Validates checkpoint, backup, and recovery across 20,000 operation records",
    async () => {
      const harness = await createPhase10ServerHarness({
        auth: "memory",
        policy: STRESS_POLICY,
      });
      for (let sequence = 1; sequence <= 19_000; sequence += 1) {
        const sequenced = await harness.sequencer.sequence({
          principal: harness.owner,
          operation: noopOperation(sequence),
          nowUnixMs: PHASE10_NOW + sequence,
          auditEventId: phase10Audit(300_000 + sequence),
        });
        if (!sequenced.ok) throw new Error(sequenced.error.message);
      }
      const checkpoint = await createDurableCollaborationCheckpoint({
        repository: harness.repositoryHarness.repository,
        projection: harness.projection,
        principal: harness.owner,
        projectId: PROJECT_ID,
        checkpointId: asCollaborationCheckpointId("stress-backup-checkpoint"),
        comments: createCollaborationCommentState(),
        nowUnixMs: PHASE10_NOW + 19_001,
        auditEventId: phase10Audit(320_000),
      });
      expect(checkpoint.ok).toBe(true);
      for (let sequence = 19_001; sequence <= 20_000; sequence += 1) {
        const sequenced = await harness.sequencer.sequence({
          principal: harness.owner,
          operation: noopOperation(sequence),
          nowUnixMs: PHASE10_NOW + sequence,
          auditEventId: phase10Audit(300_000 + sequence),
        });
        if (!sequenced.ok) throw new Error(sequenced.error.message);
      }
      expect(harness.repositoryHarness.snapshot().operations).toHaveLength(1_000);
      const snapshot = await collectCollaborationBackupSnapshot({
        repository: harness.repositoryHarness.repository,
        projectIds: [PROJECT_ID],
      });
      expect(snapshot.operations).toHaveLength(1_000);
      expect(snapshot.integrityReceipts).toHaveLength(20_000);
      const bundle = createCollaborationBackupBundle({
        createdAtUnixMs: PHASE10_NOW + 20_010,
        payload: snapshot,
      });
      const validated = await validateCollaborationBackupBundle({
        bundle,
        integrity: harness.integrity,
      });
      expect(validated.ok).toBe(true);
      const report = await createCollaborationRecoveryDrillReport({
        drillId: "stress-recovery-drill",
        completedAtUnixMs: PHASE10_NOW + 20_020,
        bundle,
        integrity: harness.integrity,
      });
      expect(report.projects).toHaveLength(1);
      expect(report.overallStatus).toBe("passed");
      expect(report.projects[0]?.lastServerSequence).toBe(20_000);
      expect(report.projects[0]?.checkpointServerSequence).toBe(19_000);
      expect(bundle.manifest.projects[0]?.lastServerSequence).toBe(20_000);
      expect(JSON.stringify(report)).not.toMatch(/bearer|postgresql:\/\//i);
    },
    180_000
  );
});
