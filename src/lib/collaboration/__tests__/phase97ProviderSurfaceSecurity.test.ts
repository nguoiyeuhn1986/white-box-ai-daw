/**
 * Phase 9.7–9.9 — Client transport/outbox, UI projection, and operations.
 */

import { describe, expect, it } from "vitest";
import {
  COLLABORATION_PROTOCOL_VERSION,
  buildProductionCollaborationSurface,
  collaborationReconnectDelay,
  createDurableCollaborationOutboxRecord,
  createInMemoryCollaborationDurableOutbox,
  createWebSocketCollaborationTransport,
  projectCollaborationSurfaceSnapshot,
  serializeCollaborationFrame,
  type CollaborationReconnectScheduler,
  type CollaborationTransportEvent,
  type CollaborationWebSocketLike,
} from "@/lib/collaboration";
import {
  createCollaborationFixedWindowRateLimiter,
  createCollaborationObservability,
  redactCollaborationOperationalMetadata,
  sanitizeCollaborationCloseReason,
  validateCollaborationRequestOrigin,
} from "@/server/collaboration";
import {
  ACTOR_A,
  ACTOR_B,
  NOTE_SCOPE_B,
  PROJECT_ID,
  SESSION_A,
  operation,
  participant,
  session,
} from "./phase8CollaborationHarness";

class FakeSocket implements CollaborationWebSocketLike {
  readyState = 0;
  bufferedAmount = 0;
  binaryType: BinaryType = "blob";
  readonly sent: string[] = [];
  readonly closes: Array<{ code?: number; reason?: string }> = [];
  private readonly listeners = new Map<
    string,
    Set<(event: Event | MessageEvent | CloseEvent) => void>
  >();

  send(data: string) {
    this.sent.push(data);
  }

  close(code?: number, reason?: string) {
    this.readyState = 3;
    this.closes.push({ code, reason });
  }

  addEventListener(
    type: "open" | "message" | "error" | "close",
    listener: (event: Event | MessageEvent | CloseEvent) => void
  ) {
    const current = this.listeners.get(type) ?? new Set();
    current.add(listener);
    this.listeners.set(type, current);
  }

  removeEventListener(
    type: "open" | "message" | "error" | "close",
    listener: (event: Event | MessageEvent | CloseEvent) => void
  ) {
    this.listeners.get(type)?.delete(listener);
  }

  emit(type: "open" | "message" | "error" | "close", data?: string) {
    if (type === "open") this.readyState = 1;
    if (type === "close") this.readyState = 3;
    const event =
      type === "message"
        ? ({ data } as MessageEvent)
        : ({ type } as Event);
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }
}

function transportFixture() {
  const sockets: FakeSocket[] = [];
  const scheduled: Array<{ delayMs: number; callback: () => void }> = [];
  const scheduler: CollaborationReconnectScheduler = {
    set(delayMs, callback) {
      const item = { delayMs, callback };
      scheduled.push(item);
      return item;
    },
    clear(handle) {
      const index = scheduled.indexOf(
        handle as { delayMs: number; callback: () => void }
      );
      if (index >= 0) scheduled.splice(index, 1);
    },
  };
  const transport = createWebSocketCollaborationTransport({
    endpoint: () => "wss://collaboration.example.test/realtime",
    socketFactory: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    },
    reconnectScheduler: scheduler,
    random: () => 0.5,
  });
  const events: CollaborationTransportEvent[] = [];
  transport.subscribe((event) => events.push(event));
  return { transport, sockets, scheduled, events };
}

describe("Phase 9.7 — WebSocket transport", () => {
  it("1. enters connecting then online status", async () => {
    const fixture = transportFixture();
    await fixture.transport.connect({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      lastServerSequence: 0,
      authContext: { bearer: "must-not-serialize" },
    });
    expect(fixture.transport.getStatus()).toBe("connecting");
    fixture.sockets[0]!.emit("open");
    expect(fixture.transport.getStatus()).toBe("online");
  });

  it("2. sends a scoped hello without auth context", async () => {
    const fixture = transportFixture();
    await fixture.transport.connect({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      lastServerSequence: 12,
      authContext: { bearer: "secret-token" },
    });
    fixture.sockets[0]!.emit("open");
    const hello = fixture.sockets[0]!.sent[0]!;
    expect(JSON.parse(hello)).toMatchObject({
      type: "hello",
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      lastServerSequence: 12,
    });
    expect(hello).not.toContain("secret-token");
    expect(hello).not.toContain("authContext");
  });

  it("3. parses valid inbound protocol frames", async () => {
    const fixture = transportFixture();
    await fixture.transport.connect({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      lastServerSequence: 0,
    });
    fixture.sockets[0]!.emit("open");
    fixture.sockets[0]!.emit(
      "message",
      serializeCollaborationFrame({
        type: "ack",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        operationId: String(operation().id),
        serverSequence: 1,
      })
    );
    expect(
      fixture.events.some(
        (event) => event.type === "frame" && event.frame.type === "ack"
      )
    ).toBe(true);
  });

  it("4. rejects binary/non-string inbound frames", async () => {
    const fixture = transportFixture();
    await fixture.transport.connect({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      lastServerSequence: 0,
    });
    fixture.sockets[0]!.emit("open");
    fixture.sockets[0]!.emit("message", undefined);
    expect(
      fixture.events.some(
        (event) =>
          event.type === "diagnostic" &&
          event.diagnostic.code === "COLLAB_WS_BINARY_FRAME_REJECTED"
      )
    ).toBe(true);
  });

  it("5. sends protocol frames only while online", async () => {
    const fixture = transportFixture();
    await expect(
      fixture.transport.send({
        type: "ack",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        operationId: "op-a",
        serverSequence: 1,
      })
    ).rejects.toThrow(/not online/);
  });

  it("6. enforces outbound backpressure", async () => {
    const fixture = transportFixture();
    await fixture.transport.connect({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      lastServerSequence: 0,
    });
    fixture.sockets[0]!.emit("open");
    fixture.sockets[0]!.bufferedAmount = 5 * 1024 * 1024;
    await expect(
      fixture.transport.send({
        type: "ack",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        operationId: "op-a",
        serverSequence: 1,
      })
    ).rejects.toThrow(/backpressure/);
  });

  it("7. schedules bounded reconnect after unexpected close", async () => {
    const fixture = transportFixture();
    await fixture.transport.connect({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      lastServerSequence: 3,
    });
    fixture.sockets[0]!.emit("open");
    fixture.sockets[0]!.emit(
      "message",
      serializeCollaborationFrame({
        type: "ack",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        operationId: String(operation().id),
        serverSequence: 9,
      })
    );
    fixture.sockets[0]!.emit("close");
    expect(fixture.transport.getStatus()).toBe("reconnecting");
    expect(fixture.scheduled).toHaveLength(1);
    expect(fixture.scheduled[0]!.delayMs).toBe(500);
    fixture.scheduled[0]!.callback();
    expect(fixture.sockets).toHaveLength(2);
    fixture.sockets[1]!.emit("open");
    expect(JSON.parse(fixture.sockets[1]!.sent[0]!)).toMatchObject({
      type: "hello",
      lastServerSequence: 9,
    });
  });

  it("8. uses deterministic bounded exponential jitter", () => {
    expect(
      collaborationReconnectDelay({
        attempt: 1,
        baseDelayMs: 500,
        maxDelayMs: 30_000,
        randomUnit: 0.5,
      })
    ).toBe(500);
    expect(
      collaborationReconnectDelay({
        attempt: 20,
        baseDelayMs: 500,
        maxDelayMs: 30_000,
        randomUnit: 1,
      })
    ).toBe(30_000);
  });

  it("9. blocks insecure remote WebSocket endpoints", async () => {
    const transport = createWebSocketCollaborationTransport({
      endpoint: () => "ws://example.test/realtime",
      socketFactory: () => new FakeSocket(),
    });
    await expect(
      transport.connect({
        projectId: PROJECT_ID,
        sessionId: SESSION_A,
        lastServerSequence: 0,
      })
    ).rejects.toThrow(/localhost/);
  });

  it("10. explicit close cancels reconnect and is terminal", async () => {
    const fixture = transportFixture();
    await fixture.transport.connect({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      lastServerSequence: 0,
    });
    fixture.sockets[0]!.emit("open");
    await fixture.transport.close();
    expect(fixture.transport.getStatus()).toBe("closed");
    await expect(
      fixture.transport.connect({
        projectId: PROJECT_ID,
        sessionId: SESSION_A,
        lastServerSequence: 0,
      })
    ).rejects.toThrow(/cannot reconnect/);
  });
});

describe("Phase 9.7 — credential-free durable outbox", () => {
  it("11. creates a frozen actor/project-scoped record", () => {
    const record = createDurableCollaborationOutboxRecord({
      operation: operation(),
      enqueuedAtUnixMs: 100,
    });
    expect(record.key).toContain(String(PROJECT_ID));
    expect(record.key).toContain(String(ACTOR_A));
    expect(Object.isFrozen(record)).toBe(true);
  });

  it("12. stores and orders operations by client sequence", async () => {
    const outbox = createInMemoryCollaborationDurableOutbox();
    await outbox.put(
      createDurableCollaborationOutboxRecord({
        operation: operation({
          sequence: 2,
          lamport: 2,
          vectorClock: { [String(ACTOR_A)]: 2 },
        }),
        enqueuedAtUnixMs: 2,
      })
    );
    await outbox.put(
      createDurableCollaborationOutboxRecord({
        operation: operation(),
        enqueuedAtUnixMs: 1,
      })
    );
    expect(
      (
        await outbox.list({
          projectId: PROJECT_ID,
          actorId: ACTOR_A,
        })
      ).map((record) => record.operation.clientSequence)
    ).toEqual([1, 2]);
  });

  it("13. exact put retry is idempotent", async () => {
    const outbox = createInMemoryCollaborationDurableOutbox();
    const record = createDurableCollaborationOutboxRecord({
      operation: operation(),
      enqueuedAtUnixMs: 1,
    });
    await outbox.put(record);
    await outbox.put(record);
    expect(
      await outbox.list({ projectId: PROJECT_ID, actorId: ACTOR_A })
    ).toHaveLength(1);
  });

  it("14. divergent outbox key reuse is rejected", async () => {
    const outbox = createInMemoryCollaborationDurableOutbox();
    await outbox.put(
      createDurableCollaborationOutboxRecord({
        operation: operation(),
        enqueuedAtUnixMs: 1,
      })
    );
    await expect(
      outbox.put(
        createDurableCollaborationOutboxRecord({
          operation: operation({ scope: NOTE_SCOPE_B }),
          enqueuedAtUnixMs: 2,
        })
      )
    ).rejects.toThrow(/divergent/);
  });

  it("15. ACK removal is idempotent", async () => {
    const outbox = createInMemoryCollaborationDurableOutbox();
    const record = createDurableCollaborationOutboxRecord({
      operation: operation(),
      enqueuedAtUnixMs: 1,
    });
    await outbox.put(record);
    await outbox.remove(record.key);
    await outbox.remove(record.key);
    expect(
      await outbox.list({ projectId: PROJECT_ID, actorId: ACTOR_A })
    ).toEqual([]);
  });

  it("16. sign-out clears all records for one actor", async () => {
    const outbox = createInMemoryCollaborationDurableOutbox();
    await outbox.put(
      createDurableCollaborationOutboxRecord({
        operation: operation(),
        enqueuedAtUnixMs: 1,
      })
    );
    await outbox.put(
      createDurableCollaborationOutboxRecord({
        operation: operation({
          actorId: ACTOR_B,
          sessionId: SESSION_A,
          vectorClock: { [String(ACTOR_B)]: 1 },
        }),
        enqueuedAtUnixMs: 1,
      })
    );
    expect(await outbox.clearActor(ACTOR_A)).toBe(1);
    expect(
      await outbox.list({ projectId: PROJECT_ID, actorId: ACTOR_A })
    ).toEqual([]);
  });

  it("17. outbox schema cannot contain auth material", () => {
    const record = createDurableCollaborationOutboxRecord({
      operation: operation(),
      enqueuedAtUnixMs: 1,
    });
    expect(JSON.stringify(record)).not.toMatch(
      /authContext|accessToken|refreshToken|credential|cookie/i
    );
  });

  it("17a. outbox enforces its configured capacity", async () => {
    const outbox = createInMemoryCollaborationDurableOutbox(1);
    await outbox.put(
      createDurableCollaborationOutboxRecord({
        operation: operation(),
        enqueuedAtUnixMs: 1,
      })
    );
    await expect(
      outbox.put(
        createDurableCollaborationOutboxRecord({
          operation: operation({
            sequence: 2,
            lamport: 2,
            vectorClock: { [String(ACTOR_A)]: 2 },
          }),
          enqueuedAtUnixMs: 2,
        })
      )
    ).rejects.toThrow(/capacity/);
  });
});

describe("Phase 9.8 — production collaboration surface", () => {
  it("18. projects online members before offline members", () => {
    const state = session();
    const sync = projectCollaborationSurfaceSnapshot(state);
    const surface = buildProductionCollaborationSurface({
      sync,
      participants: [
        participant(ACTOR_A, "owner"),
        participant(ACTOR_B, "editor"),
      ],
      presence: [
        {
          actorId: ACTOR_B,
          sessionId: SESSION_A,
          displayName: "B",
          color: "#ff6633",
          surface: "fullScore",
          activeMeasureId: "measure-1",
          selection: { noteIds: [], measureIds: [], staffIds: [] },
          heartbeatAtUnixMs: 1,
          expiresAtUnixMs: 2,
        },
      ],
      comments: [],
      conflicts: [],
      localRole: "owner",
    });
    expect(surface.members[0]?.actorId).toBe(String(ACTOR_B));
    expect(surface.members[0]?.activeMeasureId).toBe("measure-1");
  });

  it("19. owner surface exposes share and role management", () => {
    const state = session();
    const surface = buildProductionCollaborationSurface({
      sync: projectCollaborationSurfaceSnapshot(state),
      participants: state.participants,
      presence: [],
      comments: [],
      conflicts: [],
      localRole: "owner",
    });
    expect(surface.canShare).toBe(true);
    expect(surface.canManageRoles).toBe(true);
  });

  it("20. viewer surface cannot mutate collaboration policy", () => {
    const state = session(ACTOR_A, "viewer");
    const surface = buildProductionCollaborationSurface({
      sync: projectCollaborationSurfaceSnapshot(state),
      participants: state.participants,
      presence: [],
      comments: [],
      conflicts: [],
      localRole: "viewer",
    });
    expect(surface.canShare).toBe(false);
    expect(surface.canManageRoles).toBe(false);
    expect(surface.canResolveComments).toBe(false);
  });

  it("21. conflict center exposes explicit non-automatic actions", () => {
    const state = session();
    const surface = buildProductionCollaborationSurface({
      sync: projectCollaborationSurfaceSnapshot(state),
      participants: state.participants,
      presence: [],
      comments: [],
      conflicts: [
        {
          operationId: "op-a",
          code: "COLLAB_STRUCTURAL_CONFLICT_REQUIRES_REVIEW",
          entityIds: ["staff-b", "staff-a", "staff-a"],
        },
      ],
      localRole: "editor",
    });
    expect(surface.conflicts[0]?.entityIds).toEqual(["staff-a", "staff-b"]);
    expect(surface.conflicts[0]?.availableActions).toEqual([
      "discard",
      "retryOnLatest",
      "openManualEditor",
    ]);
  });

  it("22. provides screen-reader friendly sync announcements", () => {
    const state = session();
    const surface = buildProductionCollaborationSurface({
      sync: projectCollaborationSurfaceSnapshot(state),
      participants: state.participants,
      presence: [],
      comments: [],
      conflicts: [],
      localRole: "editor",
    });
    expect(surface.announce).toBe("Collaboration is offline");
  });
});

describe("Phase 9.9 — security and observability", () => {
  it("23. rate limiter resets at fixed-window boundary", () => {
    const limiter = createCollaborationFixedWindowRateLimiter();
    expect(
      limiter.consume({ key: "a", nowUnixMs: 0, limit: 1, windowMs: 10 })
        .allowed
    ).toBe(true);
    expect(
      limiter.consume({ key: "a", nowUnixMs: 9, limit: 1, windowMs: 10 })
        .allowed
    ).toBe(false);
    expect(
      limiter.consume({ key: "a", nowUnixMs: 10, limit: 1, windowMs: 10 })
        .allowed
    ).toBe(true);
    expect(limiter.prune(19)).toBe(0);
    expect(limiter.prune(20)).toBe(1);
  });

  it("24. origin validation compares normalized exact origins", () => {
    expect(
      validateCollaborationRequestOrigin({
        origin: "https://daw.example.test/path",
        allowedOrigins: ["https://daw.example.test"],
      })
    ).toBe(true);
    expect(
      validateCollaborationRequestOrigin({
        origin: "https://evil.example.test",
        allowedOrigins: ["https://daw.example.test"],
      })
    ).toBe(false);
  });

  it("25. operational metadata redacts tokens and score payloads", () => {
    const redacted = redactCollaborationOperationalMetadata({
      operationId: "op-a",
      accessToken: "secret",
      notationPayload: { private: true },
      count: 3,
    });
    expect(redacted).toEqual({
      operationId: "op-a",
      accessToken: "[REDACTED]",
      notationPayload: "[REDACTED]",
      count: 3,
    });
  });

  it("26. close reasons remove control characters and are bounded", () => {
    expect(sanitizeCollaborationCloseReason(" bad\nreason\u0000 ")).toBe(
      "bad reason"
    );
    expect(sanitizeCollaborationCloseReason("x".repeat(500))).toHaveLength(
      120
    );
  });

  it("27. observability tracks counters and bounded latency summaries", () => {
    const metrics = createCollaborationObservability();
    metrics.increment("operations.accepted", 2);
    metrics.observeAckLatency(10);
    metrics.observeAckLatency(30);
    const snapshot = metrics.snapshot();
    expect(snapshot.counters["operations.accepted"]).toBe(2);
    expect(snapshot.ackLatencyMs).toEqual({
      count: 2,
      min: 10,
      max: 30,
      mean: 20,
    });
  });

  it("28. observability events never retain sensitive content", () => {
    const metrics = createCollaborationObservability();
    metrics.event({
      name: "operation rejected",
      severity: "warning",
      occurredAtUnixMs: 1,
      metadata: {
        operationId: "op-a",
        credential: "secret",
        score: "private-score",
      },
    });
    expect(JSON.stringify(metrics.snapshot())).not.toContain("private-score");
    expect(JSON.stringify(metrics.snapshot())).not.toContain('"secret"');
  });
});
