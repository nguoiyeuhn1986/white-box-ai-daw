/**
 * Phase 8.10 — Collaboration, sync, presence, and review integration gate.
 */

import { describe, expect, it } from "vitest";
import {
  readFileSync,
  readdirSync,
  statSync,
} from "node:fs";
import { join, relative } from "node:path";
import {
  asEditRevision,
  createEmptyCommandBusHistoryState,
} from "@/lib/editing/commandBus";
import {
  COLLABORATION_PROTOCOL_VERSION,
  DEFAULT_COLLABORATION_SESSION_POLICY,
  acknowledgeOfflineCollaborationOperation,
  applyCollaborationEditOperation,
  asCollaborationCheckpointId,
  asCollaborationCommentId,
  asCollaborationCommentThreadId,
  authorizeCollaborationOperation,
  buildCollaborationBootstrapSnapshot,
  buildCollaborationCheckpoint,
  collaborationSnapshotUnchanged,
  completeRemoteCollaborationApplication,
  createCollaborationCommentState,
  createCollaborationCommentThread,
  createCollaborationOfflineQueue,
  createCollaborationOperationLog,
  createInMemoryCollaborationTransport,
  createPersistedCollaborationProjectState,
  enqueueOfflineCollaborationOperation,
  ingestConfirmedCollaborationOperation,
  parseCollaborationFrame,
  parsePersistedCollaborationProjectState,
  projectCollaborationSurfaceSnapshot,
  queueLocalCollaborationEdit,
  receiveConfirmedCollaborationOperation,
  resolveCollaborationConflict,
  serializeCollaborationFrame,
  serializePersistedCollaborationProjectState,
  setCollaborationConnectionStatus,
  validateCollaborationCheckpoint,
  validateCollaborationOperation,
  validateCollaborationBootstrapSnapshot,
  type CollaborationFrame,
} from "@/lib/collaboration";
import {
  ACTOR_A,
  ACTOR_B,
  NOTE_SCOPE_A,
  NOTE_SCOPE_B,
  PROJECT_ID,
  SESSION_A,
  clockedOperations,
  commandBridgeFixture,
  editTransaction,
  operation,
  session,
} from "./phase8CollaborationHarness";

const MODULE_ROOT = join(process.cwd(), "src/lib/collaboration");

function moduleFiles(directory = MODULE_ROOT): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry);
    const stat = statSync(path);
    if (stat.isDirectory()) {
      if (entry !== "__tests__" && entry !== "e2ee" && entry !== "encryptedAssets") {
        files.push(...moduleFiles(path));
      }
    } else if (entry.endsWith(".ts")) {
      files.push(path);
    }
  }
  return files.sort();
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

const SOURCE_FILES = moduleFiles();
const COLLABORATION_SOURCES = SOURCE_FILES.map((path) =>
  stripComments(readFileSync(path, "utf8"))
).join("\n");

describe("Phase 8.10 — end-to-end collaboration gate", () => {
  it("1. Canonical bootstrap is valid and revision-bound", () => {
    const state = createEmptyCommandBusHistoryState(asEditRevision(4));
    const snapshot = buildCollaborationBootstrapSnapshot({
      projectId: PROJECT_ID,
      state,
    });
    expect(snapshot.sourceRevision).toBe(4);
    expect(validateCollaborationBootstrapSnapshot(snapshot)).toEqual([]);
    expect(collaborationSnapshotUnchanged(snapshot, state)).toBe(true);
  });

  it("2. Bootstrap is a transfer artifact, not the mutable state reference", () => {
    const state = createEmptyCommandBusHistoryState();
    const snapshot = buildCollaborationBootstrapSnapshot({
      projectId: PROJECT_ID,
      state,
    });
    expect(snapshot.notation.tracks).not.toBe(state.tracks);
    expect(Object.isFrozen(snapshot.notation.tracks)).toBe(true);
  });

  it("3. Operation carries one canonical EditTransaction", () => {
    const op = operation();
    expect(op.kind).toBe("edit");
    expect(op.transaction?.commands).toHaveLength(1);
    expect(validateCollaborationOperation(op)).toEqual([]);
  });

  it("4. Operation fingerprint excludes no semantic operation fields", () => {
    const base = operation();
    const changed = operation({ baseRevision: 1 });
    expect(changed.contentFingerprint).not.toBe(base.contentFingerprint);
  });

  it("5. Operation envelope is deeply frozen", () => {
    const op = operation();
    expect(Object.isFrozen(op)).toBe(true);
    expect(Object.isFrozen(op.scope)).toBe(true);
    expect(Object.isFrozen(op.transaction)).toBe(true);
  });

  it("6. Actor sequence and vector clock agree", () => {
    const op = operation({ sequence: 3 });
    expect(op.vectorClock[String(op.actorId)]).toBe(op.clientSequence);
  });

  it("7. Editor operation is authorized", () => {
    expect(authorizeCollaborationOperation("editor", operation())).toEqual([]);
  });

  it("8. Viewer operation is denied before command execution", () => {
    expect(
      authorizeCollaborationOperation("viewer", operation()).some(
        (item) => item.severity === "error"
      )
    ).toBe(true);
  });

  it("9. Default limits are explicit and bounded", () => {
    expect(DEFAULT_COLLABORATION_SESSION_POLICY).toMatchObject({
      maxOperationBytes: 512 * 1024,
      maxPendingOperations: 2_000,
      maxConfirmedOperations: 20_000,
      presenceTtlMs: 30_000,
    });
  });

  it("10. Local edit queues while disconnected", () => {
    const queued = queueLocalCollaborationEdit({
      state: session(),
      transaction: editTransaction("local-disconnected"),
      scope: NOTE_SCOPE_A,
      baseRevision: 0,
      createdAtUnixMs: 100,
    });
    expect(queued.status).toBe("queued");
    expect(queued.state.connectionStatus).toBe("offline");
    expect(queued.state.offlineQueue.pending).toHaveLength(1);
  });

  it("11. Queuing never mutates the prior session", () => {
    const before = session();
    queueLocalCollaborationEdit({
      state: before,
      transaction: editTransaction("immutable-session"),
      scope: NOTE_SCOPE_A,
      baseRevision: 0,
      createdAtUnixMs: 100,
    });
    expect(before.offlineQueue.pending).toEqual([]);
    expect(before.clock.vector).toEqual({});
  });

  it("12. Local client sequences advance monotonically", () => {
    const first = queueLocalCollaborationEdit({
      state: session(),
      transaction: editTransaction("local-1"),
      scope: NOTE_SCOPE_A,
      baseRevision: 0,
      createdAtUnixMs: 100,
    });
    const second = queueLocalCollaborationEdit({
      state: first.state,
      transaction: editTransaction("local-2"),
      scope: NOTE_SCOPE_B,
      baseRevision: 0,
      createdAtUnixMs: 101,
    });
    expect(first.operation?.clientSequence).toBe(1);
    expect(second.operation?.clientSequence).toBe(2);
  });

  it("13. Wire frame round trip preserves operation fingerprint", () => {
    const op = operation();
    const frame: CollaborationFrame = {
      type: "operation",
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      operation: op,
      serverSequence: 1,
    };
    const parsed = parseCollaborationFrame(
      serializeCollaborationFrame(frame)
    );
    expect(
      parsed.ok && parsed.frame.type === "operation"
        ? parsed.frame.operation.contentFingerprint
        : null
    ).toBe(op.contentFingerprint);
  });

  it("14. Confirmed operation log starts with exact server sequence", () => {
    const confirmed = ingestConfirmedCollaborationOperation({
      log: createCollaborationOperationLog(),
      serverSequence: 1,
      operation: operation(),
      maxEntries: 100,
    });
    expect(confirmed.status).toBe("applied");
    expect(confirmed.log.entries[0]?.serverSequence).toBe(1);
  });

  it("15. Server gaps stop application", () => {
    const confirmed = ingestConfirmedCollaborationOperation({
      log: createCollaborationOperationLog(),
      serverSequence: 5,
      operation: operation(),
      maxEntries: 100,
    });
    expect(confirmed.status).toBe("rejected");
    expect(confirmed.log.entries).toEqual([]);
  });

  it("16. Exact retries do not grow the log", () => {
    const op = operation();
    const first = ingestConfirmedCollaborationOperation({
      log: createCollaborationOperationLog(),
      serverSequence: 1,
      operation: op,
      maxEntries: 100,
    });
    const second = ingestConfirmedCollaborationOperation({
      log: first.log,
      serverSequence: 1,
      operation: op,
      maxEntries: 100,
    });
    expect(second.status).toBe("duplicate");
    expect(second.log.entries).toHaveLength(1);
  });

  it("17. Local server echo acknowledges without applying twice", () => {
    const queued = queueLocalCollaborationEdit({
      state: session(),
      transaction: editTransaction("local-echo"),
      scope: NOTE_SCOPE_A,
      baseRevision: 0,
      createdAtUnixMs: 100,
    });
    const received = receiveConfirmedCollaborationOperation({
      state: queued.state,
      serverSequence: 1,
      operation: queued.operation!,
    });
    expect(received.status).toBe("acknowledged");
    expect(received.operationToApply).toBeUndefined();
  });

  it("18. Remote confirmation yields one operation for canonical apply", () => {
    const remote = operation({ actorId: ACTOR_B });
    const received = receiveConfirmedCollaborationOperation({
      state: session(),
      serverSequence: 1,
      operation: remote,
    });
    expect(received.status).toBe("apply");
    expect(received.operationToApply).toBe(remote);
    expect(received.state.remoteApplications).toEqual([remote]);
    const retry = receiveConfirmedCollaborationOperation({
      state: received.state,
      serverSequence: 1,
      operation: remote,
    });
    expect(retry.status).toBe("apply");
    const completed = completeRemoteCollaborationApplication({
      state: retry.state,
      operationId: String(remote.id),
      result: "applied",
    });
    expect(completed.remoteApplications).toEqual([]);
  });

  it("19. Remote edit creates one normal history entry", () => {
    const fixture = commandBridgeFixture();
    const result = applyCollaborationEditOperation({
      expectedProjectId: PROJECT_ID,
      operation: operation({ actorId: ACTOR_B }),
      actorRole: "editor",
      currentState: fixture.state,
      context: fixture.context,
      registry: fixture.registry,
      historyAdapter: fixture.historyAdapter,
    });
    expect(result.status).toBe("applied");
    expect(fixture.historyAdapter.getPastLength()).toBe(1);
  });

  it("20. Remote edit increments EditRevision exactly once", () => {
    const fixture = commandBridgeFixture();
    const result = applyCollaborationEditOperation({
      expectedProjectId: PROJECT_ID,
      operation: operation({ actorId: ACTOR_B }),
      actorRole: "editor",
      currentState: fixture.state,
      context: fixture.context,
      registry: fixture.registry,
      historyAdapter: fixture.historyAdapter,
    });
    expect(result.execution?.revisionIncremented).toBe(true);
    expect(result.state.editRevision).toBe(1);
  });

  it("21. Remote command keeps stable command and transaction ids", () => {
    const fixture = commandBridgeFixture();
    const op = operation({ actorId: ACTOR_B });
    const result = applyCollaborationEditOperation({
      expectedProjectId: PROJECT_ID,
      operation: op,
      actorRole: "editor",
      currentState: fixture.state,
      context: fixture.context,
      registry: fixture.registry,
      historyAdapter: fixture.historyAdapter,
    });
    expect(result.execution?.appliedRecord?.transactionId).toBe(
      op.transaction?.id
    );
    expect(result.execution?.appliedRecord?.commandIds).toEqual([
      op.transaction?.commands[0]?.id,
    ]);
  });

  it("22. Remote edit changes canonical notation only through handler", () => {
    const fixture = commandBridgeFixture();
    const before = JSON.stringify(fixture.state);
    const result = applyCollaborationEditOperation({
      expectedProjectId: PROJECT_ID,
      operation: operation({ actorId: ACTOR_B }),
      actorRole: "editor",
      currentState: fixture.state,
      context: fixture.context,
      registry: fixture.registry,
      historyAdapter: fixture.historyAdapter,
    });
    expect(JSON.stringify(fixture.state)).toBe(before);
    expect(result.state).not.toBe(fixture.state);
  });

  it("23. Two sequential remote edits advance revision and history twice", () => {
    const fixture = commandBridgeFixture();
    const firstOperation = operation({
      actorId: ACTOR_B,
      sequence: 1,
      baseRevision: 0,
      scope: NOTE_SCOPE_A,
      transaction: editTransaction("remote-seq-1"),
    });
    const first = applyCollaborationEditOperation({
      expectedProjectId: PROJECT_ID,
      operation: firstOperation,
      actorRole: "editor",
      currentState: fixture.state,
      context: fixture.context,
      registry: fixture.registry,
      historyAdapter: fixture.historyAdapter,
    });
    const secondOperation = operation({
      actorId: ACTOR_B,
      sequence: 2,
      lamport: 2,
      vectorClock: { [String(ACTOR_B)]: 2 },
      baseRevision: 1,
      scope: NOTE_SCOPE_B,
      transaction: editTransaction("remote-seq-2"),
    });
    const second = applyCollaborationEditOperation({
      expectedProjectId: PROJECT_ID,
      operation: secondOperation,
      actorRole: "editor",
      currentState: first.state,
      context: fixture.context,
      registry: fixture.registry,
      historyAdapter: fixture.historyAdapter,
    });
    expect(second.state.editRevision).toBe(2);
    expect(fixture.historyAdapter.getPastLength()).toBe(2);
  });

  it("24. Command rejection creates no collaboration bypass", () => {
    const fixture = commandBridgeFixture();
    const result = applyCollaborationEditOperation({
      expectedProjectId: PROJECT_ID,
      operation: operation({ baseRevision: 99 }),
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

  it("25. Causally ordered edits are not conflicts", () => {
    const a = operation({
      actorId: ACTOR_A,
      vectorClock: { [String(ACTOR_A)]: 1 },
    });
    const b = operation({
      actorId: ACTOR_B,
      lamport: 2,
      vectorClock: {
        [String(ACTOR_A)]: 1,
        [String(ACTOR_B)]: 1,
      },
    });
    expect(resolveCollaborationConflict(a, b).relation).toBe("ordered");
  });

  it("26. Concurrent edits to different notes commute", () => {
    expect(
      resolveCollaborationConflict(
        operation({ actorId: ACTOR_A, scope: NOTE_SCOPE_A }),
        operation({ actorId: ACTOR_B, scope: NOTE_SCOPE_B })
      ).relation
    ).toBe("commute");
  });

  it("27. Concurrent structural overlap cannot silently merge", () => {
    const scope = { ...NOTE_SCOPE_A, mutation: "structural" as const };
    const result = resolveCollaborationConflict(
      operation({ actorId: ACTOR_A, scope }),
      operation({ actorId: ACTOR_B, scope })
    );
    expect(result.relation).toBe("manual");
    expect(result.applyOrder).toEqual([]);
  });

  it("28. Delete dominates a concurrent stale update", () => {
    const deletion = operation({
      actorId: ACTOR_A,
      scope: { ...NOTE_SCOPE_A, mutation: "delete" },
    });
    const update = operation({ actorId: ACTOR_B, scope: NOTE_SCOPE_A });
    expect(resolveCollaborationConflict(deletion, update).winnerId).toBe(
      deletion.id
    );
  });

  it("29. Non-destructive overlap has deterministic winner", () => {
    const lower = operation({ actorId: ACTOR_A, lamport: 1 });
    const higher = operation({ actorId: ACTOR_B, lamport: 2 });
    const first = resolveCollaborationConflict(lower, higher);
    const second = resolveCollaborationConflict(lower, higher);
    expect(first.winnerId).toBe(higher.id);
    expect(second).toEqual(first);
  });

  it("30. Offline operation preserves exact protocol fingerprint", () => {
    const op = operation();
    const queued = enqueueOfflineCollaborationOperation({
      queue: createCollaborationOfflineQueue(),
      operation: op,
      nowUnixMs: 100,
      maxPending: 10,
    });
    expect(queued.queue.pending[0]?.operation.contentFingerprint).toBe(
      op.contentFingerprint
    );
  });

  it("31. Ack removal is idempotent", () => {
    const empty = createCollaborationOfflineQueue();
    expect(acknowledgeOfflineCollaborationOperation(empty, "missing")).toBe(
      empty
    );
  });

  it("32. Review thread is anchored outside notation history", () => {
    const canonical = createEmptyCommandBusHistoryState();
    const before = JSON.stringify(canonical);
    const comments = createCollaborationCommentThread({
      state: createCollaborationCommentState(),
      projectId: PROJECT_ID,
      threadId: asCollaborationCommentThreadId("integration-thread"),
      commentId: asCollaborationCommentId("integration-comment"),
      actorId: ACTOR_A,
      role: "editor",
      anchor: {
        kind: "note",
        entityIds: ["note-a"],
        measureIds: ["measure-1"],
      },
      body: "Review this phrase",
      createdAtUnixMs: 100,
    });
    expect(comments.status).toBe("applied");
    expect(JSON.stringify(canonical)).toBe(before);
  });

  it("33. Persistence includes comments and excludes runtime session", () => {
    const persisted = createPersistedCollaborationProjectState({
      enabled: true,
      projectId: PROJECT_ID,
      comments: createCollaborationCommentState(),
    });
    const serialized = serializePersistedCollaborationProjectState(persisted);
    expect(serialized).toContain('"comments"');
    expect(serialized).not.toMatch(
      /presence|offlineQueue|pending|authToken|transport|vectorClock/
    );
  });

  it("34. Persisted collaboration state validates on load", () => {
    const persisted = createPersistedCollaborationProjectState({
      enabled: true,
      projectId: PROJECT_ID,
    });
    expect(
      parsePersistedCollaborationProjectState(
        serializePersistedCollaborationProjectState(persisted)
      ).ok
    ).toBe(true);
  });

  it("35. Checkpoint binds canonical snapshot and server watermark", () => {
    const snapshot = buildCollaborationBootstrapSnapshot({
      projectId: PROJECT_ID,
      state: createEmptyCommandBusHistoryState(),
    });
    const checkpoint = buildCollaborationCheckpoint({
      id: asCollaborationCheckpointId("integration-checkpoint"),
      projectId: PROJECT_ID,
      createdBy: ACTOR_A,
      createdAtUnixMs: 100,
      log: createCollaborationOperationLog(3),
      acknowledgedVector: { [String(ACTOR_A)]: 3 },
      snapshot,
      comments: createCollaborationCommentState(),
    });
    expect(checkpoint.serverSequence).toBe(3);
    expect(validateCollaborationCheckpoint(checkpoint)).toEqual([]);
  });

  it("36. Surface shows pending local operations", () => {
    const queued = queueLocalCollaborationEdit({
      state: session(),
      transaction: editTransaction("surface-pending"),
      scope: NOTE_SCOPE_A,
      baseRevision: 0,
      createdAtUnixMs: 100,
    });
    expect(projectCollaborationSurfaceSnapshot(queued.state)).toMatchObject({
      syncStatus: "pending",
      pendingOperationCount: 1,
    });
  });

  it("37. Surface shows online synchronized state", () => {
    expect(
      projectCollaborationSurfaceSnapshot(
        setCollaborationConnectionStatus(session(), "online")
      ).syncStatus
    ).toBe("synced");
  });

  it("38. Provider-neutral transport sends canonical frames", async () => {
    const transport = createInMemoryCollaborationTransport();
    await transport.adapter.connect({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      lastServerSequence: 0,
    });
    const frame: CollaborationFrame = {
      type: "operation",
      protocolVersion: 1,
      operation: operation(),
    };
    await transport.adapter.send(frame);
    expect(transport.sentFrames()[0]).toEqual(frame);
  });

  it("39. A 100-operation ordered collaboration segment stays contiguous", () => {
    let log = createCollaborationOperationLog();
    for (const [index, op] of clockedOperations(100).entries()) {
      const result = ingestConfirmedCollaborationOperation({
        log,
        serverSequence: index + 1,
        operation: op,
        maxEntries: 200,
      });
      expect(result.status).toBe("applied");
      log = result.log;
    }
    expect(log.lastServerSequence).toBe(100);
    expect(log.entries).toHaveLength(100);
  });

  it("40. Bounded log retains latest operations in deterministic order", () => {
    let log = createCollaborationOperationLog();
    for (const [index, op] of clockedOperations(20).entries()) {
      log = ingestConfirmedCollaborationOperation({
        log,
        serverSequence: index + 1,
        operation: op,
        maxEntries: 5,
      }).log;
    }
    expect(log.entries.map((entry) => entry.serverSequence)).toEqual([
      16, 17, 18, 19, 20,
    ]);
    expect(log.compactedThroughServerSequence).toBe(15);
  });
});

describe("Phase 8.10 — architecture and isolation assertions", () => {
  it("41. Collaboration module is present as a dedicated boundary", () => {
    expect(SOURCE_FILES.length).toBeGreaterThanOrEqual(15);
    expect(SOURCE_FILES.map((path) => relative(MODULE_ROOT, path))).toContain(
      "commandBridge.ts"
    );
  });

  it("42. Collaboration core contains no React dependency", () => {
    expect(COLLABORATION_SOURCES).not.toMatch(
      /from\s+["']react["']|React\.|useEffect|useState/
    );
  });

  it("43. Collaboration core contains no Zustand dependency", () => {
    expect(COLLABORATION_SOURCES).not.toMatch(/zustand|useMusicStore/);
  });

  it("44. Collaboration core contains no DOM mutation", () => {
    expect(COLLABORATION_SOURCES).not.toMatch(
      /document\.|window\.|querySelector|createElement/
    );
  });

  it("45. Provider-neutral transport contains no concrete WebSocket", () => {
    const source = stripComments(
      readFileSync(join(MODULE_ROOT, "transport.ts"), "utf8")
    );
    expect(source).not.toMatch(/\bWebSocket\b|new\s+WebSocket/);
  });

  it("46. Provider-neutral transport contains no fetch/cloud URL", () => {
    const source = stripComments(
      readFileSync(join(MODULE_ROOT, "transport.ts"), "utf8")
    );
    expect(source).not.toMatch(/\bfetch\s*\(|https?:\/\//);
  });

  it("47. Command bridge delegates to canonical command-bus executor", () => {
    const source = readFileSync(join(MODULE_ROOT, "commandBridge.ts"), "utf8");
    expect(source).toContain("executeEditTransactionWithHistory");
  });

  it("48. Command bridge does not import the global store", () => {
    const source = stripComments(
      readFileSync(join(MODULE_ROOT, "commandBridge.ts"), "utf8")
    );
    expect(source).not.toMatch(/useMusicStore|zustand/);
  });

  it("49. Command bridge does not directly assign canonical track slices", () => {
    const source = stripComments(
      readFileSync(join(MODULE_ROOT, "commandBridge.ts"), "utf8")
    );
    expect(source).not.toMatch(
      /\.tracks\s*=|\.scoreEvents\s*=|\.scoreTopology\s*=/
    );
  });

  it("50. Snapshot projects through canonical history snapshot API", () => {
    const source = readFileSync(join(MODULE_ROOT, "snapshot.ts"), "utf8");
    expect(source).toContain("toNotationHistorySnapshot");
  });

  it("51. Presence is isolated from persistence implementation", () => {
    const source = stripComments(
      readFileSync(join(MODULE_ROOT, "persistence.ts"), "utf8")
    );
    expect(source).not.toMatch(
      /from\s+["']\.\/presence["']|CollaborationPresenceState/
    );
  });

  it("52. Persistence explicitly rejects runtime/auth fields", () => {
    const source = readFileSync(join(MODULE_ROOT, "persistence.ts"), "utf8");
    expect(source).toContain("authToken");
    expect(source).toContain("offlineQueue");
    expect(source).toContain("vectorClock");
  });

  it("53. Collaboration identities use no random UUIDs", () => {
    expect(COLLABORATION_SOURCES).not.toMatch(
      /randomUUID|Math\.random|crypto\.random/
    );
  });

  it("54. Collaboration protocol uses no wall-clock reads", () => {
    expect(COLLABORATION_SOURCES).not.toMatch(/Date\.now\s*\(/);
  });

  it("55. Collaboration core does not import playback runtime", () => {
    expect(COLLABORATION_SOURCES).not.toMatch(
      /@\/lib\/playback|Tone\.|AudioContext/
    );
  });

  it("56. Collaboration core does not import export serializers", () => {
    expect(COLLABORATION_SOURCES).not.toMatch(
      /@\/lib\/export|serializeMusicXml|serializeStandardMidi|serializePdf/
    );
  });

  it("57. Collaboration core does not import generator/provider layer", () => {
    expect(COLLABORATION_SOURCES).not.toMatch(
      /@\/lib\/fullScoreGeneration|GenerationProvider/
    );
  });

  it("58. Collaboration core does not import plugin host", () => {
    expect(COLLABORATION_SOURCES).not.toMatch(
      /@\/lib\/pluginHost|VST3|pluginInstance/
    );
  });

  it("59. Session never applies notation directly", () => {
    const source = stripComments(
      readFileSync(join(MODULE_ROOT, "session.ts"), "utf8")
    );
    expect(source).not.toMatch(
      /executeEditTransactionWithHistory|dispatchEditCommand|dispatchEditTransaction/
    );
  });

  it("60. Surface contains no transport/network implementation", () => {
    const source = stripComments(
      readFileSync(join(MODULE_ROOT, "surface.ts"), "utf8")
    );
    expect(source).not.toMatch(/WebSocket|fetch\s*\(|send\s*\(/);
  });

  it("61. Protocol parser enforces a bounded input", () => {
    const source = readFileSync(join(MODULE_ROOT, "protocol.ts"), "utf8");
    expect(source).toContain("maxBytes");
    expect(source).toContain("COLLAB_FRAME_TOO_LARGE");
  });

  it("62. Canonical JSON rejects prototype pollution keys", () => {
    const source = readFileSync(join(MODULE_ROOT, "canonicalJson.ts"), "utf8");
    expect(source).toContain('"__proto__"');
    expect(source).toContain('"constructor"');
    expect(source).toContain('"prototype"');
  });

  it("63. Conflict resolution exposes manual structural review", () => {
    const source = readFileSync(
      join(MODULE_ROOT, "conflictResolution.ts"),
      "utf8"
    );
    expect(source).toContain("COLLAB_STRUCTURAL_CONFLICT_REQUIRES_REVIEW");
  });

  it("64. Offline queue has no timers or sleeps", () => {
    const source = stripComments(
      readFileSync(join(MODULE_ROOT, "offlineQueue.ts"), "utf8")
    );
    expect(source).not.toMatch(/setTimeout|setInterval|sleep\s*\(/);
  });

  it("65. Core files stay provider-neutral and browser portable", () => {
    expect(COLLABORATION_SOURCES).not.toMatch(
      /node:fs|node:path|node:crypto|process\.env/
    );
  });

  it("66. Existing persistence type has narrow Phase 8 field", () => {
    const source = readFileSync(
      join(process.cwd(), "src/types/persistedScoreProject.ts"),
      "utf8"
    );
    expect(source).toContain("collaborationProjectState");
    expect(source).toContain("PersistedCollaborationProjectState");
  });

  it("67. Optional stress script is registered", () => {
    const packageJson = JSON.parse(
      readFileSync(join(process.cwd(), "package.json"), "utf8")
    ) as { scripts?: Record<string, string> };
    expect(packageJson.scripts?.["test:collaboration-stress"]).toContain(
      "phase811CollaborationStressGate.test.ts"
    );
  });

  it("68. Collaboration code does not change playback/export stress scripts", () => {
    const packageJson = JSON.parse(
      readFileSync(join(process.cwd(), "package.json"), "utf8")
    ) as { scripts?: Record<string, string> };
    expect(packageJson.scripts?.["test:playback-stress"]).toContain(
      "phase611PlaybackStressGate"
    );
    expect(packageJson.scripts?.["test:export-stress"]).toContain(
      "phase711ExportStressGate"
    );
  });

  it("69. Phase 8 core never references concrete cloud vendors", () => {
    expect(COLLABORATION_SOURCES).not.toMatch(
      /firebase|supabase|aws-sdk|googleapis|azure|cloudflare/i
    );
  });

  it("70. Collaboration protocol version remains explicit", () => {
    expect(COLLABORATION_PROTOCOL_VERSION).toBe(1);
  });
});
