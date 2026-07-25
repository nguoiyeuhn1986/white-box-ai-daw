/**
 * Phase 10.5 — Multi-instance collaboration fan-out gate.
 *
 * Run: npx vitest run src/server/collaboration/__tests__/phase105MultiInstanceFanout.test.ts
 */

import { describe, expect, it } from "vitest";
import {
  COLLABORATION_PROTOCOL_VERSION,
  serializeCollaborationFrame,
} from "@/lib/collaboration";
import {
  ACTOR_A,
  PROJECT_ID,
  SESSION_A,
  SESSION_B,
  operation,
} from "@/lib/collaboration/__tests__/phase8CollaborationHarness";
import {
  assertFanoutSerializedFrame,
  createBoundedFanoutEventIdCache,
  createCollaborationFanoutDeliveryCoordinator,
  createInMemoryCollaborationFanoutRegistry,
  parseCollaborationFanoutEvent,
  serializeCollaborationFanoutEvent,
  type CollaborationFanoutEvent,
} from "@/server/collaboration/fanout";
import { createRedisCollaborationFanoutBus } from "@/server/collaboration/redisFanout";
import {
  createAuthoritativeCollaborationSequencer,
  createCollaborationHealthController,
  createCollaborationRealtimeGateway,
  COLLABORATION_DEPLOYMENT_ENV_KEYS,
  createDurableCollaborationProject,
  createHeadlessCommandBusCollaborationProjection,
  createInMemoryCollaborationAuthenticationProvider,
  createInMemoryCollaborationDurableRepository,
  createTestOperationIntegrityService,
  durableOperationFrom,
  parseDeploymentConfig,
  type CollaborationGatewayPeer,
} from "@/server/collaboration";
import { commandBridgeFixture } from "@/lib/collaboration/__tests__/phase8CollaborationHarness";
import { buildCollaborationBootstrapSnapshot } from "@/lib/collaboration";
import {
  asCollaborationAccountId,
  asCollaborationAuditEventId,
} from "@/server/collaboration";

const NOW = 1_820_000_200_000;
const ACCOUNT = asCollaborationAccountId("phase105-account");

function audit(index: number) {
  return asCollaborationAuditEventId(`phase105-audit-${index}`);
}

function peer(id: string) {
  const serialized: string[] = [];
  const peerImpl: CollaborationGatewayPeer = {
    id,
    async send(frame) {
      serialized.push(frame);
    },
    async close() {},
  };
  return {
    peer: peerImpl,
    frames: () =>
      serialized.map((item) => JSON.parse(item) as { type: string }),
  };
}

async function gatewayFixture(input?: {
  fanoutRegistry?: ReturnType<typeof createInMemoryCollaborationFanoutRegistry>;
  nodeId?: string;
}) {
  const integrity = await createTestOperationIntegrityService("phase105-key", NOW);
  const repositoryHarness = createInMemoryCollaborationDurableRepository({
    integrity,
  });
  const command = commandBridgeFixture();
  const initial = buildCollaborationBootstrapSnapshot({
    projectId: PROJECT_ID,
    state: command.state,
  });
  const owner = {
    accountId: ACCOUNT,
    actorId: ACTOR_A,
    authSessionId: "phase105-auth" as never,
    displayName: "Phase 105",
    authenticatedAtUnixMs: NOW - 1_000,
    expiresAtUnixMs: NOW + 60_000,
  };
  const created = await createDurableCollaborationProject({
    repository: repositoryHarness.repository,
    principal: owner,
    projectId: PROJECT_ID,
    name: "Phase 105 Fanout",
    initialFingerprint: initial.sourceFingerprint,
    nowUnixMs: NOW,
    auditEventId: audit(1),
  });
  if (!created.ok) throw new Error(created.error.message);
  const projection = createHeadlessCommandBusCollaborationProjection({
    projects: [{ projectId: PROJECT_ID, state: command.state }],
    registry: command.registry,
    contextFor: ({ state }) => ({
      ...command.context,
      currentRevision: state.editRevision,
    }),
  });
  const sequencer = createAuthoritativeCollaborationSequencer({
    repository: repositoryHarness.repository,
    projection,
  });
  const authentication = createInMemoryCollaborationAuthenticationProvider([
    { credential: { scheme: "bearer", value: "phase105-token" }, principal: owner },
  ]);
  const registry =
    input?.fanoutRegistry ?? createInMemoryCollaborationFanoutRegistry();
  const fanout = registry.createBus(input?.nodeId ?? "node-a");
  const gateway = createCollaborationRealtimeGateway({
    authentication,
    repository: repositoryHarness.repository,
    sequencer,
    fanout,
  });
  return { repositoryHarness, gateway, registry, fanout, owner, authentication };
}

describe("Phase 10.5 multi-instance fan-out", () => {
  it("1. Skips self-echo on the in-memory fan-out bus", async () => {
    const registry = createInMemoryCollaborationFanoutRegistry();
    const bus = registry.createBus("node-a");
    const received: CollaborationFanoutEvent[] = [];
    bus.subscribe((event) => {
      received.push(event);
    });
    const frame = serializeCollaborationFrame({
      type: "operation",
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      operation: operation(),
      serverSequence: 1,
    });
    await bus.publish({
      projectId: PROJECT_ID,
      kind: "operation",
      timestampUnixMs: NOW,
      serverSequence: 1,
      serializedFrame: frame,
    });
    expect(received).toHaveLength(0);
    expect(registry.publishedEvents()).toHaveLength(1);
  });

  it("2. Delivers fan-out events to peer nodes only", async () => {
    const registry = createInMemoryCollaborationFanoutRegistry();
    const nodeA = registry.createBus("node-a");
    const nodeB = registry.createBus("node-b");
    const receivedOnB: CollaborationFanoutEvent[] = [];
    nodeB.subscribe((event) => {
      receivedOnB.push(event);
    });
    const frame = serializeCollaborationFrame({
      type: "operation",
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      operation: operation(),
      serverSequence: 1,
    });
    await nodeA.publish({
      projectId: PROJECT_ID,
      kind: "operation",
      timestampUnixMs: NOW,
      serverSequence: 1,
      serializedFrame: frame,
    });
    expect(receivedOnB).toHaveLength(1);
    expect(receivedOnB[0]?.originNodeId).toBe("node-a");
  });

  it("3. Uses a bounded event-id dedupe cache", () => {
    const cache = createBoundedFanoutEventIdCache(2);
    expect(cache.remember("a")).toBe(true);
    expect(cache.remember("a")).toBe(false);
    expect(cache.remember("b")).toBe(true);
    expect(cache.remember("c")).toBe(true);
    expect(cache.has("a")).toBe(false);
    expect(cache.has("b")).toBe(true);
    expect(cache.has("c")).toBe(true);
  });

  it("4. Recovers sequence gaps from the durable repository before live delivery", async () => {
    const integrity = await createTestOperationIntegrityService("gap-key", NOW);
    const repositoryHarness = createInMemoryCollaborationDurableRepository({
      integrity,
    });
    const command = commandBridgeFixture();
    const initial = buildCollaborationBootstrapSnapshot({
      projectId: PROJECT_ID,
      state: command.state,
    });
    const owner = {
      accountId: ACCOUNT,
      actorId: ACTOR_A,
      authSessionId: "phase105-gap-auth" as never,
      displayName: "Gap",
      authenticatedAtUnixMs: NOW - 1_000,
      expiresAtUnixMs: NOW + 60_000,
    };
    const created = await createDurableCollaborationProject({
      repository: repositoryHarness.repository,
      principal: owner,
      projectId: PROJECT_ID,
      name: "Gap Recovery",
      initialFingerprint: initial.sourceFingerprint,
      nowUnixMs: NOW,
      auditEventId: audit(10),
    });
    if (!created.ok) throw new Error(created.error.message);

    const delivered: number[] = [];
    const coordinator = createCollaborationFanoutDeliveryCoordinator({
      originNodeId: "node-b",
      repository: repositoryHarness.repository,
      maxFrameBytes: 1024 * 1024,
      deliverSerializedFrame: async (delivery) => {
        const parsed = JSON.parse(delivery.serializedFrame) as {
          serverSequence?: number;
        };
        if (parsed.serverSequence) delivered.push(parsed.serverSequence);
      },
    });

    for (const sequence of [1, 2]) {
      const durable = durableOperationFrom(
        PROJECT_ID,
        sequence,
        operation({ sequence }),
        {
          disposition: "applied",
          resultingRevision: sequence,
          resultingFingerprint: `fp-${sequence}`,
          committedAtUnixMs: NOW + sequence,
        }
      );
      const project = await repositoryHarness.repository.getProject(PROJECT_ID);
      if (!project) throw new Error("missing project");
      await repositoryHarness.repository.commitOperation({
        expectedProjectVersion: project.version,
        expectedLastServerSequence: project.lastServerSequence,
        operation: durable,
        nextProject: {
          ...project,
          headRevision: sequence,
          headFingerprint: `fp-${sequence}`,
          lastServerSequence: sequence,
          updatedAtUnixMs: NOW + sequence,
          version: project.version + 1,
        },
        auditEvent: {
          id: audit(10 + sequence),
          projectId: PROJECT_ID,
          actorAccountId: ACCOUNT,
          action: "operation.committed",
          occurredAtUnixMs: NOW + sequence,
          metadata: {},
        },
      });
    }

    const frame3 = serializeCollaborationFrame({
      type: "operation",
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      operation: operation({ sequence: 3 }),
      serverSequence: 3,
    });
    await coordinator.handleRemoteEvent({
      eventId: "evt-gap-3",
      originNodeId: "node-a",
      projectId: PROJECT_ID,
      kind: "operation",
      timestampUnixMs: NOW + 3,
      serverSequence: 3,
      serializedFrame: frame3,
    });

    expect(delivered).toEqual([1, 2, 3]);
  });

  it("5. Delivers presence best-effort without repository recovery", async () => {
    const delivered: string[] = [];
    const coordinator = createCollaborationFanoutDeliveryCoordinator({
      originNodeId: "node-b",
      repository: createInMemoryCollaborationDurableRepository().repository,
      maxFrameBytes: 1024 * 1024,
      deliverSerializedFrame: async (delivery) => {
        delivered.push(delivery.serializedFrame);
      },
    });
    const frame = serializeCollaborationFrame({
      type: "presence",
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      presence: {
        actorId: ACTOR_A,
        sessionId: SESSION_A,
        displayName: "A",
        color: "#3366ff",
        surface: "fullScore",
        selection: {
          noteIds: [],
          measureIds: [],
          staffIds: [],
        },
        heartbeatAtUnixMs: NOW,
        expiresAtUnixMs: NOW + 30_000,
      },
    });
    await coordinator.handleRemoteEvent({
      eventId: "evt-presence-1",
      originNodeId: "node-a",
      projectId: PROJECT_ID,
      kind: "presence",
      timestampUnixMs: NOW,
      serializedFrame: frame,
    });
    expect(delivered).toEqual([frame]);
  });

  it("6. Rejects credentials, keys, and snapshot frames from fan-out", () => {
    const operationFrame = serializeCollaborationFrame({
      type: "operation",
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      operation: operation(),
      serverSequence: 1,
    });
    expect(() =>
      assertFanoutSerializedFrame(operationFrame, 1024 * 1024)
    ).not.toThrow();
    expect(() =>
      assertFanoutSerializedFrame(
        serializeCollaborationFrame({
          type: "snapshot",
          protocolVersion: COLLABORATION_PROTOCOL_VERSION,
          snapshot: buildCollaborationBootstrapSnapshot({
            projectId: PROJECT_ID,
            state: commandBridgeFixture().state,
          }),
          serverSequence: 1,
        }),
        1024 * 1024
      )
    ).toThrow();
    expect(() =>
      assertFanoutSerializedFrame('{"type":"ack","secret":"token"}', 1024)
    ).toThrow();
  });

  it("7. Uses separate Redis publisher and subscriber clients", async () => {
    const published: Array<{ channel: string; message: string }> = [];
    const publisher = {
      async publish(channel: string, message: string) {
        published.push({ channel, message });
        for (const listener of subscriberListeners) {
          listener(message);
        }
        return 1;
      },
      async quit() {},
    };
    const subscriberListeners: Array<(message: string) => void> = [];
    const subscriber = {
      async subscribe(_channel: string, listener: (message: string) => void) {
        subscriberListeners.push(listener);
      },
      async unsubscribe() {},
      async quit() {},
    };
    const received: CollaborationFanoutEvent[] = [];
    const bus = createRedisCollaborationFanoutBus({
      originNodeId: "redis-node-a",
      publisher,
      subscriber,
      maxFrameBytes: 1024 * 1024,
    });
    bus.subscribe((event) => {
      received.push(event);
    });
    const frame = serializeCollaborationFrame({
      type: "operation",
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      operation: operation(),
      serverSequence: 1,
    });
    await bus.publish({
      projectId: PROJECT_ID,
      kind: "operation",
      timestampUnixMs: NOW,
      serverSequence: 1,
      serializedFrame: frame,
    });
    expect(published).toHaveLength(1);
    expect(received).toHaveLength(0);
    await bus.close();
  });

  it("8. Marks health degraded when Redis fan-out disconnects", async () => {
    const KEYS = COLLABORATION_DEPLOYMENT_ENV_KEYS;
    const config = parseDeploymentConfig({
      [KEYS.NODE_ID]: "node-health",
      [KEYS.ENVIRONMENT]: "staging",
      [KEYS.ALLOWED_ORIGINS]: "https://app.example.com",
      [KEYS.PUBLIC_WS_URL]: "wss://collab.example.com/ws",
      [KEYS.DATABASE_URL]: "postgresql://collab:secret@db.example.com:5432/collab",
      [KEYS.REDIS_URL]: "rediss://redis.example.com:6379",
      [KEYS.OIDC_ISSUER]: "https://issuer.example.com",
      [KEYS.OIDC_AUDIENCE]: "collaboration",
    });
    if (!config.ok || !config.config) {
      throw new Error("deployment config failed");
    }
    const health = createCollaborationHealthController({
      config: config.config,
      initialState: "ready",
    });
    const publisher = {
      async publish() {
        throw new Error("redis disconnected");
      },
      async quit() {},
    };
    const subscriber = {
      async subscribe() {
        throw new Error("redis disconnected");
      },
      async unsubscribe() {},
      async quit() {},
    };
    const bus = createRedisCollaborationFanoutBus({
      originNodeId: "redis-node-health",
      publisher,
      subscriber,
      maxFrameBytes: 1024 * 1024,
      healthController: health,
    });
    const frame = serializeCollaborationFrame({
      type: "operation",
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      operation: operation(),
      serverSequence: 1,
    });
    await bus.publish({
      projectId: PROJECT_ID,
      kind: "operation",
      timestampUnixMs: NOW,
      serverSequence: 1,
      serializedFrame: frame,
    });
    expect(bus.health().degraded).toBe(true);
    expect(health.getSnapshot().state).toBe("degraded");
    await bus.close();
  });

  it("9. ACKs after durable commit without waiting for fan-out publish", async () => {
    const integrity = await createTestOperationIntegrityService("delay-key", NOW);
    const repositoryHarness = createInMemoryCollaborationDurableRepository({
      integrity,
    });
    const command = commandBridgeFixture();
    const initial = buildCollaborationBootstrapSnapshot({
      projectId: PROJECT_ID,
      state: command.state,
    });
    const owner = {
      accountId: ACCOUNT,
      actorId: ACTOR_A,
      authSessionId: "phase105-delay-auth" as never,
      displayName: "Delay",
      authenticatedAtUnixMs: NOW - 1_000,
      expiresAtUnixMs: NOW + 60_000,
    };
    await createDurableCollaborationProject({
      repository: repositoryHarness.repository,
      principal: owner,
      projectId: PROJECT_ID,
      name: "Delay Fanout",
      initialFingerprint: initial.sourceFingerprint,
      nowUnixMs: NOW,
      auditEventId: audit(20),
    });
    const projection = createHeadlessCommandBusCollaborationProjection({
      projects: [{ projectId: PROJECT_ID, state: command.state }],
      registry: command.registry,
      contextFor: ({ state }) => ({
        ...command.context,
        currentRevision: state.editRevision,
      }),
    });
    const sequencer = createAuthoritativeCollaborationSequencer({
      repository: repositoryHarness.repository,
      projection,
    });
    const authentication = createInMemoryCollaborationAuthenticationProvider([
      { credential: { scheme: "bearer", value: "phase105-token" }, principal: owner },
    ]);
    const registry = createInMemoryCollaborationFanoutRegistry();
    const baseBus = registry.createBus("node-delay");
    let publishCompleted = false;
    const delayedBus = {
      originNodeId: baseBus.originNodeId,
      subscribe: baseBus.subscribe.bind(baseBus),
      close: baseBus.close.bind(baseBus),
      health: baseBus.health.bind(baseBus),
      async publish(
        input: Parameters<typeof baseBus.publish>[0]
      ): Promise<void> {
        await new Promise((resolve) => setTimeout(resolve, 25));
        publishCompleted = true;
        return baseBus.publish(input);
      },
    };
    const gateway = createCollaborationRealtimeGateway({
      authentication,
      repository: repositoryHarness.repository,
      sequencer,
      fanout: delayedBus,
    });
    const socket = peer("peer-a");
    await gateway.open({
      peer: socket.peer,
      credential: { scheme: "bearer", value: "phase105-token" },
      hello: {
        type: "hello",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        projectId: PROJECT_ID,
        sessionId: SESSION_A,
        lastServerSequence: 0,
      },
      nowUnixMs: NOW,
      auditEventId: audit(21),
    });
    const result = await gateway.receive({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      serializedFrame: serializeCollaborationFrame({
        type: "operation",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        operation: operation(),
      }),
      nowUnixMs: NOW + 1,
      auditEventId: audit(22),
    });
    expect(result.ok).toBe(true);
    expect(socket.frames().map((frame) => frame.type)).toEqual([
      "operation",
      "ack",
    ]);
    expect(publishCompleted).toBe(false);
    await gateway.closeFanout();
  });

  it("10. deliverRemoteFanout broadcasts locally without republishing", async () => {
    const registry = createInMemoryCollaborationFanoutRegistry();
    const nodeA = await gatewayFixture({
      fanoutRegistry: registry,
      nodeId: "node-a",
    });
    const nodeB = await gatewayFixture({
      fanoutRegistry: registry,
      nodeId: "node-b",
    });
    const socketB = peer("peer-b");
    await nodeB.gateway.open({
      peer: socketB.peer,
      credential: { scheme: "bearer", value: "phase105-token" },
      hello: {
        type: "hello",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        projectId: PROJECT_ID,
        sessionId: SESSION_B,
        lastServerSequence: 0,
      },
      nowUnixMs: NOW,
      auditEventId: audit(30),
    });
    const frame = serializeCollaborationFrame({
      type: "operation",
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      operation: operation(),
      serverSequence: 1,
    });
    const event: CollaborationFanoutEvent = {
      eventId: "evt-remote-1",
      originNodeId: "node-a",
      projectId: PROJECT_ID,
      kind: "operation",
      timestampUnixMs: NOW,
      serverSequence: 1,
      serializedFrame: frame,
    };
    const publishedBefore = registry.publishedEvents().length;
    await nodeB.gateway.deliverRemoteFanout(event);
    expect(registry.publishedEvents().length).toBe(publishedBefore);
    expect(socketB.frames().some((item) => item.type === "operation")).toBe(
      true
    );
    await nodeA.gateway.closeFanout();
    await nodeB.gateway.closeFanout();
  });

  it("11. Keeps single-node gateway behavior when fan-out is not configured", async () => {
    const integrity = await createTestOperationIntegrityService("single-node", NOW);
    const repositoryHarness = createInMemoryCollaborationDurableRepository({
      integrity,
    });
    const command = commandBridgeFixture();
    const initial = buildCollaborationBootstrapSnapshot({
      projectId: PROJECT_ID,
      state: command.state,
    });
    const owner = {
      accountId: ACCOUNT,
      actorId: ACTOR_A,
      authSessionId: "phase105-single-auth" as never,
      displayName: "Single",
      authenticatedAtUnixMs: NOW - 1_000,
      expiresAtUnixMs: NOW + 60_000,
    };
    await createDurableCollaborationProject({
      repository: repositoryHarness.repository,
      principal: owner,
      projectId: PROJECT_ID,
      name: "Single Node",
      initialFingerprint: initial.sourceFingerprint,
      nowUnixMs: NOW,
      auditEventId: audit(40),
    });
    const projection = createHeadlessCommandBusCollaborationProjection({
      projects: [{ projectId: PROJECT_ID, state: command.state }],
      registry: command.registry,
      contextFor: ({ state }) => ({
        ...command.context,
        currentRevision: state.editRevision,
      }),
    });
    const sequencer = createAuthoritativeCollaborationSequencer({
      repository: repositoryHarness.repository,
      projection,
    });
    const authentication = createInMemoryCollaborationAuthenticationProvider([
      { credential: { scheme: "bearer", value: "phase105-token" }, principal: owner },
    ]);
    const gateway = createCollaborationRealtimeGateway({
      authentication,
      repository: repositoryHarness.repository,
      sequencer,
    });
    const socket = peer("peer-single");
    await gateway.open({
      peer: socket.peer,
      credential: { scheme: "bearer", value: "phase105-token" },
      hello: {
        type: "hello",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        projectId: PROJECT_ID,
        sessionId: SESSION_A,
        lastServerSequence: 0,
      },
      nowUnixMs: NOW,
      auditEventId: audit(41),
    });
    await gateway.receive({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      serializedFrame: serializeCollaborationFrame({
        type: "operation",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        operation: operation(),
      }),
      nowUnixMs: NOW + 1,
      auditEventId: audit(42),
    });
    expect(socket.frames().map((frame) => frame.type)).toEqual([
      "operation",
      "ack",
    ]);
    expect(gateway.fanoutHealth()).toBeUndefined();
  });

  it("12. Serializes and parses fan-out events for Redis transport", () => {
    const event: CollaborationFanoutEvent = {
      eventId: "evt-serialize",
      originNodeId: "node-a",
      projectId: PROJECT_ID,
      kind: "operation",
      timestampUnixMs: NOW,
      serverSequence: 9,
      serializedFrame: serializeCollaborationFrame({
        type: "operation",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        operation: operation({ sequence: 9 }),
        serverSequence: 9,
      }),
    };
    const roundTrip = parseCollaborationFanoutEvent(
      serializeCollaborationFanoutEvent(event)
    );
    expect(roundTrip).toEqual(event);
  });
});
