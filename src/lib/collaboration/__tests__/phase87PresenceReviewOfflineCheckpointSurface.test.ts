/**
 * Phase 8.7–8.9 — Presence, review, offline, checkpoint, transport, and surface.
 */

import { describe, expect, it, vi } from "vitest";
import { createEmptyCommandBusHistoryState } from "@/lib/editing/commandBus";
import {
  COLLABORATION_PROTOCOL_VERSION,
  acknowledgeOfflineCollaborationOperation,
  asCollaborationCheckpointId,
  asCollaborationCommentId,
  asCollaborationCommentThreadId,
  buildCollaborationBootstrapSnapshot,
  buildCollaborationCheckpoint,
  checkpointCoversOperationLog,
  createCollaborationCommentState,
  createCollaborationCommentThread,
  createCollaborationOfflineQueue,
  createCollaborationOperationLog,
  createCollaborationPresenceState,
  createCollaborationSurfaceController,
  createInMemoryCollaborationTransport,
  createPersistedCollaborationProjectState,
  editCollaborationComment,
  enqueueOfflineCollaborationOperation,
  listDueOfflineCollaborationOperations,
  markOfflineCollaborationAttempt,
  parsePersistedCollaborationProjectState,
  projectCollaborationSurfaceSnapshot,
  pruneExpiredCollaborationPresence,
  quarantineOfflineCollaborationOperation,
  queueLocalCollaborationEdit,
  removeCollaborationPresence,
  replyToCollaborationCommentThread,
  serializePersistedCollaborationProjectState,
  setCollaborationCommentThreadResolved,
  setCollaborationConnectionStatus,
  upsertCollaborationPresence,
  validateCollaborationCheckpoint,
  type CollaborationPresence,
} from "@/lib/collaboration";
import {
  ACTOR_A,
  ACTOR_B,
  NOTE_SCOPE_A,
  PROJECT_ID,
  SESSION_A,
  editTransaction,
  operation,
  session,
} from "./phase8CollaborationHarness";

function presence(
  actorId = ACTOR_A,
  heartbeatAtUnixMs = 100
): CollaborationPresence {
  return {
    actorId,
    sessionId: SESSION_A,
    displayName: "  Alice  ",
    color: " #3366ff ",
    surface: "fullScore",
    activeMeasureId: "measure-1",
    selection: {
      noteIds: ["note-b", "note-a", "note-a"],
      measureIds: ["measure-1"],
      staffIds: ["staff-1"],
    },
    cursor: {
      measureId: "measure-1",
      staffId: "staff-1",
      offsetNumerator: 1,
      offsetDenominator: 4,
    },
    heartbeatAtUnixMs,
    expiresAtUnixMs: heartbeatAtUnixMs + 30_000,
  };
}

describe("Phase 8.7 — ephemeral presence", () => {
  it("1. Presence state starts empty", () => {
    expect(createCollaborationPresenceState().records).toEqual([]);
  });

  it("2. Presence upsert normalizes display fields and selection", () => {
    const result = upsertCollaborationPresence({
      state: createCollaborationPresenceState(),
      presence: presence(),
      nowUnixMs: 100,
    });
    expect(result.diagnostics).toEqual([]);
    expect(result.state.records[0]).toMatchObject({
      displayName: "Alice",
      color: "#3366ff",
      selection: { noteIds: ["note-a", "note-b"] },
    });
  });

  it("3. Presence records sort by actor id", () => {
    const first = upsertCollaborationPresence({
      state: createCollaborationPresenceState(),
      presence: presence(ACTOR_B, 100),
      nowUnixMs: 100,
    });
    const second = upsertCollaborationPresence({
      state: first.state,
      presence: presence(ACTOR_A, 100),
      nowUnixMs: 100,
    });
    expect(second.state.records.map((item) => item.actorId)).toEqual([
      ACTOR_A,
      ACTOR_B,
    ]);
  });

  it("4. Newer heartbeat replaces actor presence", () => {
    const first = upsertCollaborationPresence({
      state: createCollaborationPresenceState(),
      presence: presence(ACTOR_A, 100),
      nowUnixMs: 100,
    });
    const second = upsertCollaborationPresence({
      state: first.state,
      presence: presence(ACTOR_A, 200),
      nowUnixMs: 200,
    });
    expect(second.state.records).toHaveLength(1);
    expect(second.state.records[0]?.heartbeatAtUnixMs).toBe(200);
  });

  it("5. Stale heartbeat is ignored", () => {
    const first = upsertCollaborationPresence({
      state: createCollaborationPresenceState(),
      presence: presence(ACTOR_A, 200),
      nowUnixMs: 200,
    });
    const stale = upsertCollaborationPresence({
      state: first.state,
      presence: presence(ACTOR_A, 100),
      nowUnixMs: 200,
    });
    expect(stale.state).toBe(first.state);
    expect(stale.diagnostics[0]?.code).toBe("COLLAB_PRESENCE_STALE");
  });

  it("6. Already expired presence is ignored", () => {
    const result = upsertCollaborationPresence({
      state: createCollaborationPresenceState(),
      presence: presence(ACTOR_A, 100),
      nowUnixMs: 30_100,
    });
    expect(result.state.records).toHaveLength(0);
  });

  it("7. TTL greater than policy is rejected", () => {
    const tooLong = { ...presence(), expiresAtUnixMs: 99_999 };
    const result = upsertCollaborationPresence({
      state: createCollaborationPresenceState(),
      presence: tooLong,
      nowUnixMs: 100,
    });
    expect(result.diagnostics[0]?.code).toBe("COLLAB_PRESENCE_INVALID");
  });

  it("8. Expired presence pruning is deterministic", () => {
    const inserted = upsertCollaborationPresence({
      state: createCollaborationPresenceState(),
      presence: presence(),
      nowUnixMs: 100,
    });
    expect(pruneExpiredCollaborationPresence(inserted.state, 30_100).records).toEqual(
      []
    );
  });

  it("9. Actor presence can be explicitly removed", () => {
    const inserted = upsertCollaborationPresence({
      state: createCollaborationPresenceState(),
      presence: presence(),
      nowUnixMs: 100,
    });
    expect(
      removeCollaborationPresence(inserted.state, String(ACTOR_A)).records
    ).toEqual([]);
  });
});

describe("Phase 8.7 — anchored review comments", () => {
  const threadId = asCollaborationCommentThreadId("thread-1");
  const commentId = asCollaborationCommentId("comment-1");

  function created(role: "owner" | "editor" | "commenter" | "viewer" = "editor") {
    return createCollaborationCommentThread({
      state: createCollaborationCommentState(),
      projectId: PROJECT_ID,
      threadId,
      commentId,
      actorId: ACTOR_A,
      role,
      anchor: {
        kind: "note",
        entityIds: ["note-a"],
        measureIds: ["measure-1"],
      },
      body: "  Check this voicing.  ",
      createdAtUnixMs: 100,
    });
  }

  it("10. Empty comment state is immutable", () => {
    const state = createCollaborationCommentState();
    expect(state.threads).toEqual([]);
    expect(Object.isFrozen(state)).toBe(true);
  });

  it("11. Editor creates anchored thread", () => {
    const result = created();
    expect(result.status).toBe("applied");
    expect(result.state.threads[0]?.messages[0]?.body).toBe(
      "Check this voicing."
    );
  });

  it("12. Commenter creates anchored thread", () => {
    expect(created("commenter").status).toBe("applied");
  });

  it("13. Viewer cannot create thread", () => {
    expect(created("viewer").status).toBe("rejected");
  });

  it("14. Duplicate thread id is rejected", () => {
    const first = created();
    const second = createCollaborationCommentThread({
      state: first.state,
      projectId: PROJECT_ID,
      threadId,
      commentId: asCollaborationCommentId("comment-2"),
      actorId: ACTOR_A,
      role: "editor",
      anchor: { kind: "project", entityIds: [], measureIds: [] },
      body: "Again",
      createdAtUnixMs: 101,
    });
    expect(second.status).toBe("rejected");
  });

  it("15. Non-project anchor requires stable ids", () => {
    const result = createCollaborationCommentThread({
      state: createCollaborationCommentState(),
      projectId: PROJECT_ID,
      threadId,
      commentId,
      actorId: ACTOR_A,
      role: "editor",
      anchor: { kind: "note", entityIds: [], measureIds: [] },
      body: "Missing anchor",
      createdAtUnixMs: 100,
    });
    expect(result.status).toBe("rejected");
  });

  it("16. Empty comment body is rejected", () => {
    const result = createCollaborationCommentThread({
      state: createCollaborationCommentState(),
      projectId: PROJECT_ID,
      threadId,
      commentId,
      actorId: ACTOR_A,
      role: "editor",
      anchor: { kind: "project", entityIds: [], measureIds: [] },
      body: "   ",
      createdAtUnixMs: 100,
    });
    expect(result.status).toBe("rejected");
  });

  it("17. Commenter may reply to open thread", () => {
    const first = created();
    const reply = replyToCollaborationCommentThread({
      state: first.state,
      threadId,
      commentId: asCollaborationCommentId("comment-2"),
      actorId: ACTOR_B,
      role: "commenter",
      body: "Agreed",
      createdAtUnixMs: 200,
    });
    expect(reply.status).toBe("applied");
    expect(reply.state.threads[0]?.messages).toHaveLength(2);
  });

  it("18. Editor resolves thread with audit identity/time", () => {
    const resolved = setCollaborationCommentThreadResolved({
      state: created().state,
      threadId,
      actorId: ACTOR_B,
      role: "editor",
      resolved: true,
      changedAtUnixMs: 300,
    });
    expect(resolved.state.threads[0]).toMatchObject({
      status: "resolved",
      resolvedBy: ACTOR_B,
      resolvedAtUnixMs: 300,
    });
  });

  it("19. Commenter cannot resolve thread", () => {
    const result = setCollaborationCommentThreadResolved({
      state: created().state,
      threadId,
      actorId: ACTOR_B,
      role: "commenter",
      resolved: true,
      changedAtUnixMs: 300,
    });
    expect(result.status).toBe("rejected");
  });

  it("20. Resolved thread rejects replies until reopened", () => {
    const resolved = setCollaborationCommentThreadResolved({
      state: created().state,
      threadId,
      actorId: ACTOR_A,
      role: "editor",
      resolved: true,
      changedAtUnixMs: 300,
    });
    const reply = replyToCollaborationCommentThread({
      state: resolved.state,
      threadId,
      commentId: asCollaborationCommentId("comment-2"),
      actorId: ACTOR_B,
      role: "commenter",
      body: "Too late",
      createdAtUnixMs: 301,
    });
    expect(reply.status).toBe("rejected");
  });

  it("21. Reopen removes resolution metadata", () => {
    const resolved = setCollaborationCommentThreadResolved({
      state: created().state,
      threadId,
      actorId: ACTOR_A,
      role: "editor",
      resolved: true,
      changedAtUnixMs: 300,
    });
    const reopened = setCollaborationCommentThreadResolved({
      state: resolved.state,
      threadId,
      actorId: ACTOR_A,
      role: "editor",
      resolved: false,
      changedAtUnixMs: 400,
    });
    expect(reopened.state.threads[0]?.status).toBe("open");
    expect(reopened.state.threads[0]?.resolvedBy).toBeUndefined();
  });

  it("22. Author edits own comment", () => {
    const edited = editCollaborationComment({
      state: created().state,
      commentId,
      actorId: ACTOR_A,
      role: "commenter",
      body: "Updated voicing note",
      editedAtUnixMs: 500,
    });
    expect(edited.status).toBe("applied");
    expect(edited.state.threads[0]?.messages[0]).toMatchObject({
      body: "Updated voicing note",
      editedAtUnixMs: 500,
    });
  });

  it("23. Non-author commenter cannot edit another comment", () => {
    const edited = editCollaborationComment({
      state: created().state,
      commentId,
      actorId: ACTOR_B,
      role: "commenter",
      body: "Unauthorized",
      editedAtUnixMs: 500,
    });
    expect(edited.status).toBe("rejected");
  });
});

describe("Phase 8.8 — offline queue, checkpoints, persistence", () => {
  it("24. Offline queue starts empty", () => {
    expect(createCollaborationOfflineQueue()).toEqual({
      pending: [],
      quarantined: [],
    });
  });

  it("25. Operation enqueues once", () => {
    const queued = enqueueOfflineCollaborationOperation({
      queue: createCollaborationOfflineQueue(),
      operation: operation(),
      nowUnixMs: 100,
      maxPending: 10,
    });
    expect(queued.status).toBe("applied");
    expect(queued.queue.pending).toHaveLength(1);
  });

  it("26. Exact pending replay is a no-op", () => {
    const op = operation();
    const first = enqueueOfflineCollaborationOperation({
      queue: createCollaborationOfflineQueue(),
      operation: op,
      nowUnixMs: 100,
      maxPending: 10,
    });
    const replay = enqueueOfflineCollaborationOperation({
      queue: first.queue,
      operation: op,
      nowUnixMs: 101,
      maxPending: 10,
    });
    expect(replay.status).toBe("noop");
  });

  it("27. Queue capacity rejects overflow", () => {
    const first = enqueueOfflineCollaborationOperation({
      queue: createCollaborationOfflineQueue(),
      operation: operation(),
      nowUnixMs: 100,
      maxPending: 1,
    });
    const overflow = enqueueOfflineCollaborationOperation({
      queue: first.queue,
      operation: operation({ sequence: 2 }),
      nowUnixMs: 101,
      maxPending: 1,
    });
    expect(overflow.diagnostics[0]?.code).toBe("COLLAB_OFFLINE_QUEUE_FULL");
  });

  it("28. Retry backoff is explicit and bounded", () => {
    const queued = enqueueOfflineCollaborationOperation({
      queue: createCollaborationOfflineQueue(),
      operation: operation(),
      nowUnixMs: 100,
      maxPending: 10,
    });
    const attempted = markOfflineCollaborationAttempt({
      queue: queued.queue,
      operationId: String(operation().id),
      nowUnixMs: 100,
      errorCode: "TEMPORARY",
      baseDelayMs: 250,
      maxDelayMs: 1_000,
    });
    expect(attempted.pending[0]).toMatchObject({
      attempts: 1,
      nextAttemptAtUnixMs: 350,
      lastErrorCode: "TEMPORARY",
    });
  });

  it("29. Due list respects time and limit", () => {
    const queued = enqueueOfflineCollaborationOperation({
      queue: createCollaborationOfflineQueue(),
      operation: operation(),
      nowUnixMs: 100,
      maxPending: 10,
    });
    expect(listDueOfflineCollaborationOperations(queued.queue, 99, 10)).toEqual(
      []
    );
    expect(listDueOfflineCollaborationOperations(queued.queue, 100, 1)).toHaveLength(
      1
    );
  });

  it("30. Acknowledgement removes pending operation", () => {
    const queued = enqueueOfflineCollaborationOperation({
      queue: createCollaborationOfflineQueue(),
      operation: operation(),
      nowUnixMs: 100,
      maxPending: 10,
    });
    expect(
      acknowledgeOfflineCollaborationOperation(
        queued.queue,
        String(operation().id)
      ).pending
    ).toEqual([]);
  });

  it("31. Quarantine preserves failed operation for review", () => {
    const queued = enqueueOfflineCollaborationOperation({
      queue: createCollaborationOfflineQueue(),
      operation: operation(),
      nowUnixMs: 100,
      maxPending: 10,
    });
    const quarantined = quarantineOfflineCollaborationOperation({
      queue: queued.queue,
      operationId: String(operation().id),
      errorCode: "CONFLICT",
    });
    expect(quarantined.pending).toEqual([]);
    expect(quarantined.quarantined[0]?.lastErrorCode).toBe("CONFLICT");
  });

  it("32. Checkpoint captures snapshot/log/comments", () => {
    const snapshot = buildCollaborationBootstrapSnapshot({
      projectId: PROJECT_ID,
      state: createEmptyCommandBusHistoryState(),
    });
    const checkpoint = buildCollaborationCheckpoint({
      id: asCollaborationCheckpointId("checkpoint-1"),
      projectId: PROJECT_ID,
      createdBy: ACTOR_A,
      createdAtUnixMs: 1_000,
      log: createCollaborationOperationLog(),
      acknowledgedVector: { [String(ACTOR_A)]: 1 },
      snapshot,
      comments: createCollaborationCommentState(),
    });
    expect(checkpoint.contentFingerprint).toMatch(/^colc_[0-9a-f]{16}$/);
    expect(validateCollaborationCheckpoint(checkpoint)).toEqual([]);
  });

  it("33. Checkpoint tampering is detected", () => {
    const checkpoint = buildCollaborationCheckpoint({
      id: asCollaborationCheckpointId("checkpoint-2"),
      projectId: PROJECT_ID,
      createdBy: ACTOR_A,
      createdAtUnixMs: 1_000,
      log: createCollaborationOperationLog(),
      acknowledgedVector: {},
      snapshot: buildCollaborationBootstrapSnapshot({
        projectId: PROJECT_ID,
        state: createEmptyCommandBusHistoryState(),
      }),
      comments: createCollaborationCommentState(),
    });
    expect(
      validateCollaborationCheckpoint({
        ...checkpoint,
        serverSequence: 9,
      }).map((item) => item.code)
    ).toContain("COLLAB_CHECKPOINT_FINGERPRINT_MISMATCH");
  });

  it("34. Checkpoint coverage honors compaction watermark", () => {
    const checkpoint = buildCollaborationCheckpoint({
      id: asCollaborationCheckpointId("checkpoint-3"),
      projectId: PROJECT_ID,
      createdBy: ACTOR_A,
      createdAtUnixMs: 1_000,
      log: createCollaborationOperationLog(5),
      acknowledgedVector: {},
      snapshot: buildCollaborationBootstrapSnapshot({
        projectId: PROJECT_ID,
        state: createEmptyCommandBusHistoryState(),
      }),
      comments: createCollaborationCommentState(),
    });
    expect(
      checkpointCoversOperationLog(
        checkpoint,
        createCollaborationOperationLog(5)
      )
    ).toBe(true);
  });

  it("35. Narrow persistence round trips", () => {
    const persisted = createPersistedCollaborationProjectState({
      enabled: true,
      projectId: PROJECT_ID,
      comments: createCollaborationCommentState(),
      lastCheckpointFingerprint: "colc_example",
    });
    const parsed = parsePersistedCollaborationProjectState(
      serializePersistedCollaborationProjectState(persisted)
    );
    expect(parsed).toMatchObject({ ok: true, state: persisted });
  });

  it("36. Persistence rejects runtime/auth fields", () => {
    const serialized = JSON.stringify({
      schemaVersion: 1,
      enabled: true,
      projectId: PROJECT_ID,
      comments: { threads: [] },
      authToken: "must-not-persist",
    });
    const parsed = parsePersistedCollaborationProjectState(serialized);
    expect(parsed.ok).toBe(false);
  });

  it("37. Persistence rejects unsupported schema", () => {
    expect(
      parsePersistedCollaborationProjectState(
        JSON.stringify({
          schemaVersion: 2,
          enabled: true,
          projectId: PROJECT_ID,
          comments: { threads: [] },
        })
      ).ok
    ).toBe(false);
  });
});

describe("Phase 8.9 — transport boundary and surface", () => {
  it("38. In-memory transport reports connection transitions", async () => {
    const harness = createInMemoryCollaborationTransport();
    const statuses: string[] = [];
    harness.adapter.subscribe((event) => {
      if (event.type === "status") statuses.push(event.status);
    });
    await harness.adapter.connect({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      lastServerSequence: 0,
      authContext: { secret: "discarded" },
    });
    expect(statuses).toEqual(["connecting", "online"]);
  });

  it("39. Online transport records outgoing frames", async () => {
    const harness = createInMemoryCollaborationTransport();
    await harness.adapter.connect({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      lastServerSequence: 0,
    });
    await harness.adapter.send({
      type: "ack",
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      operationId: String(operation().id),
      serverSequence: 1,
    });
    expect(harness.sentFrames()).toHaveLength(1);
  });

  it("40. Offline transport rejects send", async () => {
    const harness = createInMemoryCollaborationTransport();
    await expect(
      harness.adapter.send({
        type: "ack",
        protocolVersion: 1,
        operationId: String(operation().id),
        serverSequence: 1,
      })
    ).rejects.toThrow(/not online/);
  });

  it("41. Incoming frames are delivered through subscription", () => {
    const harness = createInMemoryCollaborationTransport();
    const listener = vi.fn();
    harness.adapter.subscribe(listener);
    harness.deliver({
      type: "ack",
      protocolVersion: 1,
      operationId: String(operation().id),
      serverSequence: 1,
    });
    expect(listener).toHaveBeenCalledOnce();
  });

  it("42. Close is terminal for the adapter status", async () => {
    const harness = createInMemoryCollaborationTransport();
    await harness.adapter.close();
    expect(harness.adapter.getStatus()).toBe("closed");
  });

  it("43. Surface projects offline initial state", () => {
    expect(projectCollaborationSurfaceSnapshot(session())).toMatchObject({
      connectionStatus: "offline",
      syncStatus: "offline",
      pendingOperationCount: 0,
      canEdit: true,
      canComment: true,
    });
  });

  it("44. Surface reports pending offline edits", () => {
    const queued = queueLocalCollaborationEdit({
      state: session(),
      transaction: editTransaction("surface"),
      scope: NOTE_SCOPE_A,
      baseRevision: 0,
      createdAtUnixMs: 100,
    });
    expect(projectCollaborationSurfaceSnapshot(queued.state).syncStatus).toBe(
      "pending"
    );
  });

  it("45. Surface reports synced online state", () => {
    const online = setCollaborationConnectionStatus(session(), "online");
    expect(projectCollaborationSurfaceSnapshot(online).syncStatus).toBe(
      "synced"
    );
  });

  it("46. Viewer surface exposes no edit capability", () => {
    expect(
      projectCollaborationSurfaceSnapshot(session(ACTOR_A, "viewer")).canEdit
    ).toBe(false);
  });

  it("47. Controller notifies only when projected state changes", () => {
    const state = session();
    const controller = createCollaborationSurfaceController(state);
    const listener = vi.fn();
    controller.subscribe(listener);
    controller.publish(state);
    expect(listener).not.toHaveBeenCalled();
    controller.publish(setCollaborationConnectionStatus(state, "online"));
    expect(listener).toHaveBeenCalledOnce();
  });

  it("48. Server surface snapshot is always offline-safe", () => {
    const online = setCollaborationConnectionStatus(session(), "online");
    const controller = createCollaborationSurfaceController(online);
    expect(controller.getServerSnapshot()).toMatchObject({
      connectionStatus: "offline",
      syncStatus: "offline",
      activePresenceCount: 0,
    });
  });

  it("49. Presence rejects invalid rational cursor denominator", () => {
    const invalid = {
      ...presence(),
      cursor: {
        measureId: "measure-1",
        staffId: "staff-1",
        offsetNumerator: 1,
        offsetDenominator: 0,
      },
    };
    const result = upsertCollaborationPresence({
      state: createCollaborationPresenceState(),
      presence: invalid,
      nowUnixMs: 100,
    });
    expect(result.diagnostics[0]?.code).toBe("COLLAB_PRESENCE_INVALID");
  });

  it("50. Transport freezes a clone, not the caller frame", async () => {
    const harness = createInMemoryCollaborationTransport();
    await harness.adapter.connect({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      lastServerSequence: 0,
    });
    const frame = {
      type: "ack" as const,
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      operationId: String(operation().id),
      serverSequence: 1,
    };
    await harness.adapter.send(frame);
    expect(Object.isFrozen(frame)).toBe(false);
    expect(Object.isFrozen(harness.sentFrames()[0])).toBe(true);
  });
});
