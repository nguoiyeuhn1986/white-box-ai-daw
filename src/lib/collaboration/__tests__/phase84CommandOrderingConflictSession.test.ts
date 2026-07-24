/**
 * Phase 8.4–8.6 / 8.9 — Command projection, ordering, conflicts, and session.
 */

import { describe, expect, it } from "vitest";
import {
  HISTORY_REJECT_TYPE,
  HISTORY_COMMAND_VERSION,
  asEditCommandId,
  asEditTransactionId,
  createEditCommandEnvelope,
  createEditTransaction,
} from "@/lib/editing/commandBus";
import {
  applyCollaborationEditOperation,
  collaborationScopesOverlap,
  completeRemoteCollaborationApplication,
  createCollaborationOperationLog,
  findConfirmedCollaborationOperation,
  ingestConfirmedCollaborationOperation,
  localCollaborationParticipant,
  queueLocalCollaborationEdit,
  rebaseCollaborationTransaction,
  receiveConfirmedCollaborationOperation,
  replaceCollaborationParticipants,
  resolveCollaborationConflict,
  setCollaborationConnectionStatus,
} from "@/lib/collaboration";
import {
  ACTOR_A,
  ACTOR_B,
  ACTOR_C,
  NOTE_SCOPE_A,
  NOTE_SCOPE_B,
  PROJECT_ID,
  commandBridgeFixture,
  editTransaction,
  operation,
  participant,
  session,
} from "./phase8CollaborationHarness";

describe("Phase 8.4–8.5 — operation log and command bridge", () => {
  it("1. Operation log starts at sequence zero", () => {
    expect(createCollaborationOperationLog()).toEqual({
      entries: [],
      lastServerSequence: 0,
      compactedThroughServerSequence: 0,
    });
  });

  it("2. Confirmed operation advances contiguous server sequence", () => {
    const result = ingestConfirmedCollaborationOperation({
      log: createCollaborationOperationLog(),
      serverSequence: 1,
      operation: operation(),
      maxEntries: 10,
    });
    expect(result.status).toBe("applied");
    expect(result.log.lastServerSequence).toBe(1);
  });

  it("3. Exact confirmed replay is idempotent", () => {
    const first = ingestConfirmedCollaborationOperation({
      log: createCollaborationOperationLog(),
      serverSequence: 1,
      operation: operation(),
      maxEntries: 10,
    });
    const replay = ingestConfirmedCollaborationOperation({
      log: first.log,
      serverSequence: 1,
      operation: operation(),
      maxEntries: 10,
    });
    expect(replay.status).toBe("duplicate");
    expect(replay.log).toBe(first.log);
  });

  it("4. Server sequence gap is rejected", () => {
    const result = ingestConfirmedCollaborationOperation({
      log: createCollaborationOperationLog(),
      serverSequence: 2,
      operation: operation(),
      maxEntries: 10,
    });
    expect(result.status).toBe("rejected");
    expect(result.diagnostics[0]?.code).toBe("COLLAB_SERVER_SEQUENCE_GAP");
  });

  it("5. Stale sequence is rejected after compaction watermark", () => {
    const result = ingestConfirmedCollaborationOperation({
      log: createCollaborationOperationLog(3),
      serverSequence: 2,
      operation: operation(),
      maxEntries: 10,
    });
    expect(result.diagnostics[0]?.code).toBe("COLLAB_SERVER_SEQUENCE_STALE");
  });

  it("6. Divergent reuse of operation id is rejected", () => {
    const firstOperation = operation();
    const first = ingestConfirmedCollaborationOperation({
      log: createCollaborationOperationLog(),
      serverSequence: 1,
      operation: firstOperation,
      maxEntries: 10,
    });
    const divergent = { ...firstOperation, contentFingerprint: "colo_changed" };
    const result = ingestConfirmedCollaborationOperation({
      log: first.log,
      serverSequence: 1,
      operation: divergent,
      maxEntries: 10,
    });
    expect(result.diagnostics[0]?.code).toBe("COLLAB_OPERATION_ID_FORK");
  });

  it("7. Reuse of server sequence by another operation is rejected", () => {
    const first = ingestConfirmedCollaborationOperation({
      log: createCollaborationOperationLog(),
      serverSequence: 1,
      operation: operation(),
      maxEntries: 10,
    });
    const other = operation({ actorId: ACTOR_B, sequence: 1 });
    const result = ingestConfirmedCollaborationOperation({
      log: first.log,
      serverSequence: 1,
      operation: other,
      maxEntries: 10,
    });
    expect(result.diagnostics[0]?.code).toBe("COLLAB_SERVER_SEQUENCE_FORK");
  });

  it("8. Bounded log advances compaction watermark", () => {
    let log = createCollaborationOperationLog();
    for (let sequence = 1; sequence <= 3; sequence += 1) {
      const result = ingestConfirmedCollaborationOperation({
        log,
        serverSequence: sequence,
        operation: operation({ sequence }),
        maxEntries: 2,
      });
      log = result.log;
    }
    expect(log.entries).toHaveLength(2);
    expect(log.compactedThroughServerSequence).toBe(1);
    expect(log.entries[0]?.serverSequence).toBe(2);
  });

  it("9. Confirmed lookup finds retained operations", () => {
    const op = operation();
    const result = ingestConfirmedCollaborationOperation({
      log: createCollaborationOperationLog(),
      serverSequence: 1,
      operation: op,
      maxEntries: 10,
    });
    expect(findConfirmedCollaborationOperation(result.log, String(op.id))).toEqual(
      { serverSequence: 1, operation: op }
    );
  });

  it("10. Collaboration rebase preserves stable transaction/command ids", () => {
    const original = editTransaction("rebase", 99);
    const rebased = rebaseCollaborationTransaction(original, 4);
    expect(rebased.id).toBe(original.id);
    expect(rebased.commands[0]?.id).toBe(original.commands[0]?.id);
    expect(rebased.expectedRevision).toBe(4);
    expect(rebased.commands[0]?.expectedRevision).toBe(4);
  });

  it("11. Collaboration rebase does not mutate source transaction", () => {
    const original = editTransaction("immutable", 99);
    rebaseCollaborationTransaction(original, 4);
    expect(original.expectedRevision).toBe(99);
    expect(original.commands[0]?.expectedRevision).toBe(99);
  });

  it("12. Remote edit executes through command bus and history", () => {
    const fixture = commandBridgeFixture();
    const result = applyCollaborationEditOperation({
      expectedProjectId: PROJECT_ID,
      operation: operation({ transaction: editTransaction("bridge") }),
      actorRole: "editor",
      currentState: fixture.state,
      context: fixture.context,
      registry: fixture.registry,
      historyAdapter: fixture.historyAdapter,
    });
    expect(result.status).toBe("applied");
    expect(result.state.editRevision).toBe(1);
    expect(fixture.historyAdapter.getPastLength()).toBe(1);
    expect(result.execution?.historyEntryCreated).toBe(true);
  });

  it("13. Remote edit expected revision is safely rebased", () => {
    const fixture = commandBridgeFixture();
    const result = applyCollaborationEditOperation({
      expectedProjectId: PROJECT_ID,
      operation: operation({
        transaction: editTransaction("stale-client", 99),
      }),
      actorRole: "editor",
      currentState: fixture.state,
      context: fixture.context,
      registry: fixture.registry,
      historyAdapter: fixture.historyAdapter,
    });
    expect(result.status).toBe("applied");
  });

  it("14. Viewer cannot apply remote edit", () => {
    const fixture = commandBridgeFixture();
    const result = applyCollaborationEditOperation({
      expectedProjectId: PROJECT_ID,
      operation: operation(),
      actorRole: "viewer",
      currentState: fixture.state,
      context: fixture.context,
      registry: fixture.registry,
      historyAdapter: fixture.historyAdapter,
    });
    expect(result.status).toBe("rejected");
    expect(fixture.historyAdapter.getPastLength()).toBe(0);
  });

  it("15. Future-base operation is rejected without history", () => {
    const fixture = commandBridgeFixture();
    const result = applyCollaborationEditOperation({
      expectedProjectId: PROJECT_ID,
      operation: operation({ baseRevision: 10 }),
      actorRole: "editor",
      currentState: fixture.state,
      context: fixture.context,
      registry: fixture.registry,
      historyAdapter: fixture.historyAdapter,
    });
    expect(result.diagnostics.map((item) => item.code)).toContain(
      "COLLAB_OPERATION_FROM_FUTURE_REVISION"
    );
    expect(fixture.historyAdapter.getPastLength()).toBe(0);
  });

  it("16. Command rejection rolls back through normal command bus semantics", () => {
    const fixture = commandBridgeFixture();
    const rejectedTransaction = createEditTransaction({
      id: asEditTransactionId("tx-reject"),
      commands: [
        createEditCommandEnvelope({
          id: asEditCommandId("cmd-reject"),
          type: HISTORY_REJECT_TYPE,
          version: HISTORY_COMMAND_VERSION,
          source: "system",
          payload: { reason: "blocked remotely" },
        }),
      ],
    });
    const result = applyCollaborationEditOperation({
      expectedProjectId: PROJECT_ID,
      operation: operation({ transaction: rejectedTransaction }),
      actorRole: "editor",
      currentState: fixture.state,
      context: fixture.context,
      registry: fixture.registry,
      historyAdapter: fixture.historyAdapter,
    });
    expect(result.status).toBe("rejected");
    expect(result.state).toBe(fixture.state);
    expect(fixture.historyAdapter.getPastLength()).toBe(0);
  });
});

describe("Phase 8.6 — deterministic conflict resolution", () => {
  it("17. Equal scope identities overlap", () => {
    expect(collaborationScopesOverlap(NOTE_SCOPE_A, NOTE_SCOPE_A)).toBe(true);
  });

  it("18. Disjoint note/measure identities do not overlap", () => {
    expect(collaborationScopesOverlap(NOTE_SCOPE_A, NOTE_SCOPE_B)).toBe(false);
  });

  it("19. Project scope overlaps every scope", () => {
    expect(
      collaborationScopesOverlap(
        {
          kind: "project",
          entityIds: [],
          measureIds: [],
          mutation: "metadata",
        },
        NOTE_SCOPE_B
      )
    ).toBe(true);
  });

  it("20. Causally ordered operations preserve vector order", () => {
    const first = operation({
      actorId: ACTOR_A,
      sequence: 1,
      vectorClock: { [String(ACTOR_A)]: 1 },
    });
    const second = operation({
      actorId: ACTOR_B,
      sequence: 1,
      lamport: 2,
      vectorClock: {
        [String(ACTOR_A)]: 1,
        [String(ACTOR_B)]: 1,
      },
    });
    expect(resolveCollaborationConflict(first, second)).toMatchObject({
      relation: "ordered",
      applyOrder: [first.id, second.id],
    });
  });

  it("21. Concurrent disjoint operations commute", () => {
    const left = operation({ actorId: ACTOR_A, scope: NOTE_SCOPE_A });
    const right = operation({ actorId: ACTOR_B, scope: NOTE_SCOPE_B });
    expect(resolveCollaborationConflict(left, right).relation).toBe("commute");
  });

  it("22. Concurrent structural overlap requires review", () => {
    const scope = { ...NOTE_SCOPE_A, mutation: "structural" as const };
    const left = operation({ actorId: ACTOR_A, scope });
    const right = operation({ actorId: ACTOR_B, scope });
    const result = resolveCollaborationConflict(left, right);
    expect(result.relation).toBe("manual");
    expect(result.applyOrder).toEqual([]);
  });

  it("23. Concurrent topology overlap requires review", () => {
    const scope = { ...NOTE_SCOPE_A, kind: "topology" as const };
    expect(
      resolveCollaborationConflict(
        operation({ actorId: ACTOR_A, scope }),
        operation({ actorId: ACTOR_B, scope })
      ).relation
    ).toBe("manual");
  });

  it("24. Delete dominates concurrent update", () => {
    const deletion = operation({
      actorId: ACTOR_A,
      scope: { ...NOTE_SCOPE_A, mutation: "delete" },
    });
    const update = operation({ actorId: ACTOR_B, scope: NOTE_SCOPE_A });
    expect(resolveCollaborationConflict(deletion, update)).toMatchObject({
      relation: "winner",
      winnerId: deletion.id,
      loserId: update.id,
    });
  });

  it("25. Higher Lamport wins concurrent non-destructive overlap", () => {
    const low = operation({ actorId: ACTOR_A, lamport: 2 });
    const high = operation({ actorId: ACTOR_B, lamport: 3 });
    expect(resolveCollaborationConflict(low, high).winnerId).toBe(high.id);
  });

  it("26. Actor id deterministically breaks equal Lamport ties", () => {
    const a = operation({ actorId: ACTOR_A, lamport: 1 });
    const b = operation({ actorId: ACTOR_B, lamport: 1 });
    const result = resolveCollaborationConflict(a, b);
    expect(result.relation).toBe("winner");
    expect(result.winnerId).toBe(b.id);
  });

  it("27. Identical operation resolves to one idempotent application", () => {
    const same = operation();
    expect(resolveCollaborationConflict(same, same)).toMatchObject({
      relation: "ordered",
      applyOrder: [same.id],
    });
  });
});

describe("Phase 8.9 — collaboration session orchestration", () => {
  it("28. Session includes sorted participants and local identity", () => {
    const state = session();
    expect(localCollaborationParticipant(state).actorId).toBe(ACTOR_A);
    expect(state.participants.map((item) => String(item.actorId))).toEqual([
      "actor-a",
      "actor-b",
      "actor-c",
    ]);
  });

  it("29. Connection state transitions to online", () => {
    const online = setCollaborationConnectionStatus(session(), "online");
    expect(online.connectionStatus).toBe("online");
  });

  it("30. Closed session cannot reconnect", () => {
    const closed = setCollaborationConnectionStatus(session(), "closed");
    const attempted = setCollaborationConnectionStatus(closed, "online");
    expect(attempted.connectionStatus).toBe("closed");
    expect(attempted.diagnostics.at(-1)?.code).toBe("COLLAB_SESSION_CLOSED");
  });

  it("31. Participant update cannot remove local actor", () => {
    expect(() =>
      replaceCollaborationParticipants(session(), [
        participant(ACTOR_B, "editor"),
      ])
    ).toThrow(/cannot remove local/);
  });

  it("32. Editor queues local edit while offline", () => {
    const result = queueLocalCollaborationEdit({
      state: session(),
      transaction: editTransaction("local"),
      scope: NOTE_SCOPE_A,
      baseRevision: 0,
      createdAtUnixMs: 100,
    });
    expect(result.status).toBe("queued");
    expect(result.state.offlineQueue.pending).toHaveLength(1);
    expect(result.operation?.clientSequence).toBe(1);
  });

  it("33. Viewer cannot queue a local edit", () => {
    const result = queueLocalCollaborationEdit({
      state: session(ACTOR_A, "viewer"),
      transaction: editTransaction("viewer"),
      scope: NOTE_SCOPE_A,
      baseRevision: 0,
      createdAtUnixMs: 100,
    });
    expect(result.status).toBe("rejected");
    expect(result.state.offlineQueue.pending).toHaveLength(0);
  });

  it("34. Server confirmation acknowledges local pending operation", () => {
    const queued = queueLocalCollaborationEdit({
      state: session(),
      transaction: editTransaction("ack"),
      scope: NOTE_SCOPE_A,
      baseRevision: 0,
      createdAtUnixMs: 100,
    });
    const result = receiveConfirmedCollaborationOperation({
      state: queued.state,
      serverSequence: 1,
      operation: queued.operation!,
    });
    expect(result.status).toBe("acknowledged");
    expect(result.operationToApply).toBeUndefined();
    expect(result.state.offlineQueue.pending).toHaveLength(0);
  });

  it("35. Confirmed remote operation is returned for command-bus apply", () => {
    const remote = operation({ actorId: ACTOR_B });
    const result = receiveConfirmedCollaborationOperation({
      state: session(),
      serverSequence: 1,
      operation: remote,
    });
    expect(result.status).toBe("apply");
    expect(result.operationToApply).toBe(remote);
    expect(result.state.operationLog.lastServerSequence).toBe(1);
    expect(result.state.remoteApplications).toEqual([remote]);
  });

  it("36. Confirmed replay retries an unfinished remote application", () => {
    const remote = operation({ actorId: ACTOR_B });
    const first = receiveConfirmedCollaborationOperation({
      state: session(),
      serverSequence: 1,
      operation: remote,
    });
    const replay = receiveConfirmedCollaborationOperation({
      state: first.state,
      serverSequence: 1,
      operation: remote,
    });
    expect(replay.status).toBe("apply");
    expect(replay.operationToApply).toBe(remote);
  });

  it("37. Session rejects server sequence gaps", () => {
    const result = receiveConfirmedCollaborationOperation({
      state: session(),
      serverSequence: 2,
      operation: operation({ actorId: ACTOR_B }),
    });
    expect(result.status).toBe("rejected");
  });

  it("38. Session rejects actors outside participant roster", () => {
    const outsider = operation({
      actorId: ACTOR_C,
      sessionId: undefined,
    });
    const state = replaceCollaborationParticipants(session(), [
      participant(ACTOR_A),
      participant(ACTOR_B),
    ]);
    const result = receiveConfirmedCollaborationOperation({
      state,
      serverSequence: 1,
      operation: outsider,
    });
    expect(result.status).toBe("rejected");
    expect(result.diagnostics.map((item) => item.code)).toContain(
      "COLLAB_ACTOR_NOT_PARTICIPANT"
    );
  });

  it("39. Commenter participant cannot submit edit operation", () => {
    const result = receiveConfirmedCollaborationOperation({
      state: session(),
      serverSequence: 1,
      operation: operation({ actorId: ACTOR_C }),
    });
    expect(result.status).toBe("rejected");
    expect(result.diagnostics.map((item) => item.code)).toContain(
      "COLLAB_PERMISSION_DENIED"
    );
  });

  it("40. Concurrent local winner supersedes confirmed remote apply", () => {
    const queued = queueLocalCollaborationEdit({
      state: session(),
      transaction: editTransaction("local-winner"),
      scope: NOTE_SCOPE_A,
      baseRevision: 0,
      createdAtUnixMs: 100,
    });
    const remote = operation({
      actorId: ACTOR_B,
      lamport: 0 + 1,
      scope: NOTE_SCOPE_A,
    });
    const result = receiveConfirmedCollaborationOperation({
      state: queued.state,
      serverSequence: 1,
      operation: remote,
    });
    // actor-b wins an equal Lamport tie, so the local operation is quarantined.
    expect(result.status).toBe("apply");
    expect(result.state.offlineQueue.quarantined).toHaveLength(1);
  });

  it("41. Successful remote completion clears retry state", () => {
    const remote = operation({ actorId: ACTOR_B });
    const received = receiveConfirmedCollaborationOperation({
      state: session(),
      serverSequence: 1,
      operation: remote,
    });
    const completed = completeRemoteCollaborationApplication({
      state: received.state,
      operationId: String(remote.id),
      result: "applied",
    });
    expect(completed.remoteApplications).toEqual([]);
    const replay = receiveConfirmedCollaborationOperation({
      state: completed,
      serverSequence: 1,
      operation: remote,
    });
    expect(replay.status).toBe("duplicate");
  });

  it("42. Rejected remote completion is quarantined for review", () => {
    const remote = operation({ actorId: ACTOR_B });
    const received = receiveConfirmedCollaborationOperation({
      state: session(),
      serverSequence: 1,
      operation: remote,
    });
    const completed = completeRemoteCollaborationApplication({
      state: received.state,
      operationId: String(remote.id),
      result: "rejected",
      errorCode: "COLLAB_TEST_APPLY_REJECTED",
    });
    expect(completed.remoteApplications).toEqual([]);
    expect(completed.offlineQueue.quarantined[0]?.operation.id).toBe(remote.id);
    expect(completed.diagnostics.at(-1)?.code).toBe(
      "COLLAB_TEST_APPLY_REJECTED"
    );
  });
});
