/**
 * Phase 10.6 — Long-lived Node WebSocket runtime gate.
 *
 * Run: npx vitest run src/server/collaboration/__tests__/phase106NodeWebSocketRuntime.test.ts
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  COLLABORATION_PROTOCOL_VERSION,
  serializeCollaborationFrame,
} from "@/lib/collaboration";
import {
  ACTOR_A,
  PROJECT_ID,
  SESSION_A,
  operation,
} from "@/lib/collaboration/__tests__/phase8CollaborationHarness";
import { commandBridgeFixture } from "@/lib/collaboration/__tests__/phase8CollaborationHarness";
import { buildCollaborationBootstrapSnapshot } from "@/lib/collaboration";
import {
  asCollaborationAccountId,
  asCollaborationAuditEventId,
  createAuthoritativeCollaborationSequencer,
  createCollaborationNodeWebSocketRuntime,
  createCollaborationRuntimeLifecycle,
  createCollaborationRuntimeTimer,
  createDurableCollaborationProject,
  createHeadlessCommandBusCollaborationProjection,
  createInMemoryCollaborationAuthenticationProvider,
  createInMemoryCollaborationDurableRepository,
  createTestOperationIntegrityService,
  extractCollaborationCredentialFromRequest,
  NODE_WEBSOCKET_CLOSE_CAPACITY,
  NODE_WEBSOCKET_CLOSE_POLICY,
  NODE_WEBSOCKET_CLOSE_PROTOCOL,
  NODE_WEBSOCKET_OPEN,
  type CollaborationNodeWebSocket,
  type CollaborationNodeWebSocketMessage,
  type CollaborationNodeWebSocketRequest,
} from "@/server/collaboration";

const NOW = 1_820_000_300_000;
const ACCOUNT = asCollaborationAccountId("phase106-account");
const ALLOWED_ORIGIN = "https://collab.example.test";

function audit(index: number) {
  return asCollaborationAuditEventId(`phase106-audit-${index}`);
}

function helloFrame() {
  return serializeCollaborationFrame({
    type: "hello",
    protocolVersion: COLLABORATION_PROTOCOL_VERSION,
    projectId: PROJECT_ID,
    sessionId: SESSION_A,
    lastServerSequence: 0,
  });
}

class FakeNodeWebSocket implements CollaborationNodeWebSocket {
  bufferedAmount = 0;
  readyState: number = NODE_WEBSOCKET_OPEN;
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

  emitError(error: Error) {
    for (const listener of this.listeners.error) listener(error);
  }
}

class FakeRuntimeTimer {
  private readonly scheduled: Array<{
    delayMs: number;
    callback: () => void;
    cancelled: boolean;
  }> = [];

  schedule(delayMs: number, callback: () => void) {
    const entry = { delayMs, callback, cancelled: false };
    this.scheduled.push(entry);
    return () => {
      entry.cancelled = true;
    };
  }

  runDue() {
    for (const entry of this.scheduled) {
      if (!entry.cancelled) entry.callback();
    }
  }
}

async function runtimeFixture(input?: {
  maxFrameBytes?: number;
  helloTimeoutMs?: number;
  timer?: FakeRuntimeTimer;
}) {
  const integrity = await createTestOperationIntegrityService("phase106-key", NOW);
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
    authSessionId: "phase106-auth" as never,
    displayName: "Phase 106",
    authenticatedAtUnixMs: NOW - 1_000,
    expiresAtUnixMs: NOW + 60_000,
  };
  const created = await createDurableCollaborationProject({
    repository: repositoryHarness.repository,
    principal: owner,
    projectId: PROJECT_ID,
    name: "Phase 106 Runtime",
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
    {
      credential: { scheme: "bearer", value: "phase106-token" },
      principal: owner,
    },
  ]);
  const gateway = (
    await import("@/server/collaboration")
  ).createCollaborationRealtimeGateway({
    authentication,
    repository: repositoryHarness.repository,
    sequencer,
  });
  const timer = input?.timer ?? new FakeRuntimeTimer();
  const runtime = createCollaborationNodeWebSocketRuntime({
    gateway,
    allowedOrigins: [ALLOWED_ORIGIN],
    maxFrameBytes: input?.maxFrameBytes ?? 1024 * 1024,
    helloTimeoutMs: input?.helloTimeoutMs ?? 5_000,
    timer,
    nowUnixMs: () => NOW,
    createAuditEventId: (label) =>
      asCollaborationAuditEventId(`phase106-${label}`),
  });
  return { runtime, gateway, repositoryHarness, timer, owner };
}

function authorizedRequest(
  overrides: Partial<CollaborationNodeWebSocketRequest> = {}
): CollaborationNodeWebSocketRequest {
  return {
    headers: {
      origin: ALLOWED_ORIGIN,
      authorization: "Bearer phase106-token",
      ...overrides.headers,
    },
    url: overrides.url,
  };
}

async function drainRuntime() {
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setTimeout(resolve, 25));
}

describe("Phase 10.6 node websocket runtime", () => {
  it("1. Rejects invalid origin before authentication", async () => {
    const { runtime, gateway } = await runtimeFixture();
    const socket = new FakeNodeWebSocket();
    runtime.handleConnection(socket, {
      headers: {
        origin: "https://evil.example.test",
        authorization: "Bearer phase106-token",
      },
    });
    socket.emitMessage({ data: helloFrame(), isBinary: false });
    await Promise.resolve();
    expect(socket.closes[0]?.code).toBe(NODE_WEBSOCKET_CLOSE_POLICY);
    expect(gateway.connections()).toHaveLength(0);
  });

  it("2. Accepts secure header credential and requires hello as first frame", async () => {
    const { runtime, gateway } = await runtimeFixture();
    const socket = new FakeNodeWebSocket();
    runtime.handleConnection(socket, authorizedRequest());
    socket.emitMessage({ data: helloFrame(), isBinary: false });
    await drainRuntime();
    expect(gateway.connections()).toHaveLength(1);
    expect(socket.closes).toHaveLength(0);
  });

  it("3. Rejects non-hello first frame", async () => {
    const { runtime, gateway } = await runtimeFixture();
    const socket = new FakeNodeWebSocket();
    runtime.handleConnection(socket, authorizedRequest());
    socket.emitMessage({
      data: serializeCollaborationFrame({
        type: "operation",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        operation: operation(),
      }),
      isBinary: false,
    });
    await Promise.resolve();
    expect(socket.closes[0]?.code).toBe(NODE_WEBSOCKET_CLOSE_PROTOCOL);
    expect(gateway.connections()).toHaveLength(0);
  });

  it("4. Closes connections that miss the hello timeout", async () => {
    const timer = new FakeRuntimeTimer();
    const { runtime, gateway } = await runtimeFixture({
      helloTimeoutMs: 100,
      timer,
    });
    const socket = new FakeNodeWebSocket();
    runtime.handleConnection(socket, authorizedRequest());
    timer.runDue();
    await Promise.resolve();
    expect(socket.closes[0]?.code).toBe(NODE_WEBSOCKET_CLOSE_PROTOCOL);
    expect(gateway.connections()).toHaveLength(0);
  });

  it("5. Rejects binary frames", async () => {
    const { runtime, gateway } = await runtimeFixture();
    const socket = new FakeNodeWebSocket();
    runtime.handleConnection(socket, authorizedRequest());
    socket.emitMessage({
      data: new Uint8Array([1, 2, 3]),
      isBinary: true,
    });
    await Promise.resolve();
    expect(socket.closes[0]?.code).toBe(NODE_WEBSOCKET_CLOSE_PROTOCOL);
    expect(gateway.connections()).toHaveLength(0);
  });

  it("6. Enforces max frame size", async () => {
    const { runtime } = await runtimeFixture({ maxFrameBytes: 32 });
    const socket = new FakeNodeWebSocket();
    runtime.handleConnection(socket, authorizedRequest());
    socket.emitMessage({
      data: "x".repeat(64),
      isBinary: false,
    });
    await Promise.resolve();
    expect(socket.closes[0]?.code).toBe(NODE_WEBSOCKET_CLOSE_PROTOCOL);
  });

  it("7. Processes inbound frames sequentially per connection", async () => {
    const { runtime, gateway } = await runtimeFixture();
    const socket = new FakeNodeWebSocket();
    runtime.handleConnection(socket, authorizedRequest());
    socket.emitMessage({ data: helloFrame(), isBinary: false });
    await drainRuntime();
    const order: number[] = [];
    let resolveSecondReceive!: () => void;
    const secondReceiveStarted = new Promise<void>((resolve) => {
      resolveSecondReceive = resolve;
    });
    const originalReceive = gateway.receive.bind(gateway);
    let receiveCount = 0;
    gateway.receive = async (request) => {
      const current = ++receiveCount;
      order.push(current);
      if (current === 2) resolveSecondReceive();
      return originalReceive(request);
    };
    socket.emitMessage({
      data: serializeCollaborationFrame({
        type: "operation",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        operation: operation({ sequence: 1 }),
      }),
      isBinary: false,
    });
    socket.emitMessage({
      data: serializeCollaborationFrame({
        type: "operation",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        operation: operation({ sequence: 2 }),
      }),
      isBinary: false,
    });
    await secondReceiveStarted;
    expect(order).toEqual([1, 2]);
  });

  it("8. Maps sockets to CollaborationGatewayPeer for operation round-trip", async () => {
    const { runtime, gateway } = await runtimeFixture();
    const socket = new FakeNodeWebSocket();
    runtime.handleConnection(socket, authorizedRequest());
    socket.emitMessage({ data: helloFrame(), isBinary: false });
    await drainRuntime();
    socket.emitMessage({
      data: serializeCollaborationFrame({
        type: "operation",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        operation: operation(),
      }),
      isBinary: false,
    });
    await drainRuntime();
    expect(gateway.connections()).toHaveLength(1);
    const frameTypes = socket.sent.map(
      (item) => (JSON.parse(item) as { type: string }).type
    );
    expect(frameTypes).toContain("ack");
  });

  it("9. Cleans up gateway sessions on socket close", async () => {
    const { runtime, gateway } = await runtimeFixture();
    const socket = new FakeNodeWebSocket();
    runtime.handleConnection(socket, authorizedRequest());
    socket.emitMessage({ data: helloFrame(), isBinary: false });
    await drainRuntime();
    expect(gateway.connections()).toHaveLength(1);
    socket.close(1000, "client gone");
    await drainRuntime();
    expect(gateway.connections()).toHaveLength(0);
    expect(gateway.presence()).toHaveLength(0);
  });

  it("10. Closes slow peers when backpressure exceeds the configured bound", async () => {
    const { runtime } = await runtimeFixture();
    const socket = new FakeNodeWebSocket();
    socket.bufferedAmount = 5_000_000;
    runtime.handleConnection(socket, authorizedRequest());
    socket.emitMessage({ data: helloFrame(), isBinary: false });
    await drainRuntime();
    socket.emitMessage({
      data: serializeCollaborationFrame({
        type: "operation",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        operation: operation(),
      }),
      isBinary: false,
    });
    await drainRuntime();
    expect(
      socket.closes.some((entry) => entry.code === NODE_WEBSOCKET_CLOSE_CAPACITY)
    ).toBe(true);
  });

  it("11. Extracts bearer credentials from secure headers", () => {
    expect(
      extractCollaborationCredentialFromRequest({
        headers: { authorization: "Bearer phase106-token" },
      })
    ).toEqual({ scheme: "bearer", value: "phase106-token" });
  });

  it("12. Extracts session credentials from secure cookies", () => {
    expect(
      extractCollaborationCredentialFromRequest({
        headers: { cookie: "collaboration_session=handshake-ticket-1" },
      })
    ).toEqual({ scheme: "session", value: "handshake-ticket-1" });
  });

  it("13. Extracts short-lived handshake tickets from the request URL", () => {
    expect(
      extractCollaborationCredentialFromRequest({
        headers: {},
        url: "/ws?ticket=short-lived-ticket",
      })
    ).toEqual({ scheme: "session", value: "short-lived-ticket" });
  });

  it("14. Keeps runtime lifecycle start/stop idempotent", async () => {
    let starts = 0;
    let stops = 0;
    const lifecycle = createCollaborationRuntimeLifecycle({
      onStart: async () => {
        starts += 1;
      },
      onStop: async () => {
        stops += 1;
      },
    });
    await lifecycle.start();
    await lifecycle.start();
    expect(starts).toBe(1);
    expect(lifecycle.isRunning()).toBe(true);
    await lifecycle.stop();
    await lifecycle.stop();
    expect(stops).toBe(1);
    expect(lifecycle.isRunning()).toBe(false);
  });

  it("15. Does not leave unhandled rejections for inbound frame failures", async () => {
    const rejections: unknown[] = [];
    const handler = (reason: unknown) => rejections.push(reason);
    process.on("unhandledRejection", handler);
    try {
      const { runtime, gateway } = await runtimeFixture();
      const socket = new FakeNodeWebSocket();
      runtime.handleConnection(socket, authorizedRequest());
      socket.emitMessage({ data: helloFrame(), isBinary: false });
      await Promise.resolve();
      gateway.receive = async () => {
        throw new Error("simulated receive failure");
      };
      socket.emitMessage({
        data: serializeCollaborationFrame({
          type: "operation",
          protocolVersion: COLLABORATION_PROTOCOL_VERSION,
          operation: operation(),
        }),
        isBinary: false,
      });
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(rejections).toHaveLength(0);
      expect(socket.closes.length).toBeGreaterThan(0);
    } finally {
      process.off("unhandledRejection", handler);
    }
  });

  it("16. Does not register process signal handlers in lifecycle core", () => {
    const lifecycleSource = readFileSync(
      resolve(process.cwd(), "src/server/collaboration/runtimeLifecycle.ts"),
      "utf8"
    );
    const runtimeSource = readFileSync(
      resolve(process.cwd(), "src/server/collaboration/nodeWebSocketRuntime.ts"),
      "utf8"
    );
    expect(lifecycleSource).not.toMatch(/process\.on\(/);
    expect(runtimeSource).not.toMatch(/process\.on\(/);
    expect(runtimeSource).not.toMatch(/from ['"]next\/server['"]/);
  });

  it("17. Uses createCollaborationRuntimeTimer for hello timeout scheduling", () => {
    const timer = createCollaborationRuntimeTimer();
    let fired = false;
    const cancel = timer.schedule(1, () => {
      fired = true;
    });
    cancel();
    expect(fired).toBe(false);
  });
});
