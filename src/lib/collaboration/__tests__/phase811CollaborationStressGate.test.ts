/**
 * Phase 8.11 — Collaboration stress gate (pre-release / optional CI).
 *
 * Run: npm run test:collaboration-stress
 */

import { describe, expect, it } from "vitest";
import {
  COLLABORATION_PROTOCOL_VERSION,
  acknowledgeOfflineCollaborationOperation,
  createCollaborationOfflineQueue,
  createCollaborationOperationLog,
  createCollaborationPresenceState,
  enqueueOfflineCollaborationOperation,
  ingestConfirmedCollaborationOperation,
  parseCollaborationFrame,
  pruneExpiredCollaborationPresence,
  resolveCollaborationConflict,
  serializeCollaborationFrame,
  upsertCollaborationPresence,
  validateCollaborationOperation,
  type CollaborationPresence,
} from "@/lib/collaboration";
import {
  ACTOR_A,
  ACTOR_B,
  NOTE_SCOPE_A,
  NOTE_SCOPE_B,
  SESSION_A,
  clockedOperations,
  operation,
} from "./phase8CollaborationHarness";

describe("Phase 8.11 — collaboration stress gate", () => {
  it("5,000 canonical operations remain valid with unique identities", () => {
    const operations = clockedOperations(5_000);
    expect(operations).toHaveLength(5_000);
    expect(new Set(operations.map((item) => item.id)).size).toBe(5_000);
    expect(new Set(operations.map((item) => item.contentFingerprint)).size).toBe(
      5_000
    );
    expect(
      operations.every((item) => validateCollaborationOperation(item).length === 0)
    ).toBe(true);
  });

  it("10,000 confirmed operations keep a bounded retained log", () => {
    let log = createCollaborationOperationLog();
    const operations = clockedOperations(10_000);
    for (const [index, item] of operations.entries()) {
      const result = ingestConfirmedCollaborationOperation({
        log,
        serverSequence: index + 1,
        operation: item,
        maxEntries: 256,
      });
      expect(result.status).toBe("applied");
      log = result.log;
    }
    expect(log.lastServerSequence).toBe(10_000);
    expect(log.entries).toHaveLength(256);
    expect(log.compactedThroughServerSequence).toBe(9_744);
  });

  it("20,000 conflict decisions remain deterministic", () => {
    const overlapA = operation({ actorId: ACTOR_A, scope: NOTE_SCOPE_A });
    const overlapB = operation({ actorId: ACTOR_B, scope: NOTE_SCOPE_A });
    const disjointB = operation({ actorId: ACTOR_B, scope: NOTE_SCOPE_B });
    let winners = 0;
    let commutes = 0;
    for (let index = 0; index < 20_000; index += 1) {
      const result =
        index % 2 === 0
          ? resolveCollaborationConflict(overlapA, overlapB)
          : resolveCollaborationConflict(overlapA, disjointB);
      if (result.relation === "winner") winners += 1;
      if (result.relation === "commute") commutes += 1;
    }
    expect(winners).toBe(10_000);
    expect(commutes).toBe(10_000);
  });

  it("2,000 offline operations enqueue and acknowledge without leakage", () => {
    let queue = createCollaborationOfflineQueue();
    const operations = clockedOperations(2_000);
    for (const item of operations) {
      const result = enqueueOfflineCollaborationOperation({
        queue,
        operation: item,
        nowUnixMs: 100,
        maxPending: 2_000,
      });
      expect(result.status).toBe("applied");
      queue = result.queue;
    }
    expect(queue.pending).toHaveLength(2_000);
    for (const item of operations) {
      queue = acknowledgeOfflineCollaborationOperation(queue, String(item.id));
    }
    expect(queue.pending).toEqual([]);
    expect(queue.quarantined).toEqual([]);
  });

  it("1,000 presence records expire in one deterministic prune", () => {
    let state = createCollaborationPresenceState();
    for (let index = 0; index < 1_000; index += 1) {
      const actorId = `${String(ACTOR_A)}-${index}` as typeof ACTOR_A;
      const record: CollaborationPresence = {
        actorId,
        sessionId: SESSION_A,
        displayName: `User ${index}`,
        color: "#123456",
        surface: "fullScore",
        selection: { noteIds: [], measureIds: [], staffIds: [] },
        heartbeatAtUnixMs: 100,
        expiresAtUnixMs: 30_100,
      };
      state = upsertCollaborationPresence({
        state,
        presence: record,
        nowUnixMs: 100,
      }).state;
    }
    expect(state.records).toHaveLength(1_000);
    expect(pruneExpiredCollaborationPresence(state, 30_100).records).toEqual([]);
  });

  it("1,000 operation frames round trip without protocol drift", () => {
    const operations = clockedOperations(1_000);
    for (const [index, item] of operations.entries()) {
      const serialized = serializeCollaborationFrame({
        type: "operation",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        operation: item,
        serverSequence: index + 1,
      });
      const parsed = parseCollaborationFrame(serialized);
      expect(parsed.ok).toBe(true);
      if (parsed.ok && parsed.frame.type === "operation") {
        expect(parsed.frame.operation.contentFingerprint).toBe(
          item.contentFingerprint
        );
      }
    }
  });
});
