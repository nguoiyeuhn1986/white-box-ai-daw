/**
 * Phase 8.1 — Canonical collaboration model gate.
 */

import { describe, expect, it } from "vitest";
import {
  asEditRevision,
  createEmptyCommandBusHistoryState,
} from "@/lib/editing/commandBus";
import {
  asCollaborationActorId,
  DEFAULT_COLLABORATION_SESSION_POLICY,
  asCollaborationProjectId,
  buildCollaborationBootstrapSnapshot,
  cloneCanonicalJson,
  collaborationFingerprint,
  collaborationSnapshotUnchanged,
  createCollaborationOperation,
  deepFreezeCanonical,
  normalizeCollaborationScope,
  stableJsonStringify,
  validateCollaborationBootstrapSnapshot,
  validateCollaborationOperation,
  type CollaborationOperation,
} from "@/lib/collaboration";
import {
  ACTOR_A,
  NOTE_SCOPE_A,
  PROJECT_ID,
  SESSION_A,
  editTransaction,
  operation,
} from "./phase8CollaborationHarness";

describe("Phase 8.1 — canonical collaboration model", () => {
  it("1. Valid actor ids are branded without transformation", () => {
    expect(String(asCollaborationActorId("user:alice-1"))).toBe("user:alice-1");
  });

  it("2. Unsafe ids are rejected", () => {
    expect(() => asCollaborationProjectId("../escape")).toThrow(/safe ASCII/);
    expect(() => asCollaborationActorId("white space")).toThrow(/safe ASCII/);
  });

  it("3. Canonical JSON sorts object keys", () => {
    expect(stableJsonStringify({ z: 1, a: { y: 2, b: 3 } })).toBe(
      '{"a":{"b":3,"y":2},"z":1}'
    );
  });

  it("4. Undefined object fields are omitted deterministically", () => {
    expect(stableJsonStringify({ a: 1, skip: undefined })).toBe('{"a":1}');
  });

  it("5. Undefined array entries normalize to null", () => {
    expect(stableJsonStringify([1, undefined, 3])).toBe("[1,null,3]");
  });

  it("6. Non-finite numbers are rejected", () => {
    expect(() => stableJsonStringify({ value: Number.NaN })).toThrow(
      /Non-finite/
    );
  });

  it("7. Cycles are rejected", () => {
    const cyclic: { self?: unknown } = {};
    cyclic.self = cyclic;
    expect(() => stableJsonStringify(cyclic)).toThrow(/Cyclic/);
  });

  it("8. Prototype-pollution keys are rejected", () => {
    const value = Object.create(null) as Record<string, unknown>;
    Object.defineProperty(value, "__proto__", {
      enumerable: true,
      value: "blocked",
    });
    expect(() => stableJsonStringify(value)).toThrow(/Forbidden/);
  });

  it("9. Fingerprints are stable for equivalent key order", () => {
    expect(collaborationFingerprint({ b: 2, a: 1 })).toBe(
      collaborationFingerprint({ a: 1, b: 2 })
    );
  });

  it("10. Fingerprints change with semantic content", () => {
    expect(collaborationFingerprint({ a: 1 })).not.toBe(
      collaborationFingerprint({ a: 2 })
    );
  });

  it("11. Canonical clones detach nested references", () => {
    const source = { nested: { value: 1 } };
    const cloned = cloneCanonicalJson(source);
    source.nested.value = 2;
    expect(cloned.nested.value).toBe(1);
  });

  it("12. Deep freeze protects nested arrays and objects", () => {
    const frozen = deepFreezeCanonical({ nested: [{ value: 1 }] });
    expect(Object.isFrozen(frozen)).toBe(true);
    expect(Object.isFrozen(frozen.nested)).toBe(true);
    expect(Object.isFrozen(frozen.nested[0])).toBe(true);
  });

  it("13. Bootstrap snapshot captures canonical revision", () => {
    const snapshot = buildCollaborationBootstrapSnapshot({
      projectId: PROJECT_ID,
      state: createEmptyCommandBusHistoryState(asEditRevision(7)),
    });
    expect(snapshot.sourceRevision).toBe(7);
    expect(snapshot.sourceFingerprint).toMatch(/^cols_[0-9a-f]{16}$/);
  });

  it("14. Bootstrap snapshots are deterministic", () => {
    const state = createEmptyCommandBusHistoryState(asEditRevision(2));
    const a = buildCollaborationBootstrapSnapshot({
      projectId: PROJECT_ID,
      state,
    });
    const b = buildCollaborationBootstrapSnapshot({
      projectId: PROJECT_ID,
      state,
    });
    expect(stableJsonStringify(a)).toBe(stableJsonStringify(b));
  });

  it("15. Snapshot is deeply immutable", () => {
    const snapshot = buildCollaborationBootstrapSnapshot({
      projectId: PROJECT_ID,
      state: createEmptyCommandBusHistoryState(),
    });
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.notation)).toBe(true);
    expect(Object.isFrozen(snapshot.notation.tracks)).toBe(true);
  });

  it("16. Valid snapshot passes integrity validation", () => {
    const snapshot = buildCollaborationBootstrapSnapshot({
      projectId: PROJECT_ID,
      state: createEmptyCommandBusHistoryState(),
    });
    expect(validateCollaborationBootstrapSnapshot(snapshot)).toEqual([]);
  });

  it("17. Tampered snapshot fingerprint is rejected", () => {
    const snapshot = buildCollaborationBootstrapSnapshot({
      projectId: PROJECT_ID,
      state: createEmptyCommandBusHistoryState(),
    });
    const tampered = {
      ...snapshot,
      sourceRevision: snapshot.sourceRevision + 1,
    };
    expect(
      validateCollaborationBootstrapSnapshot(tampered).map((item) => item.code)
    ).toContain("COLLAB_SNAPSHOT_FINGERPRINT_MISMATCH");
  });

  it("18. Snapshot unchanged assertion is revision and content bound", () => {
    const state = createEmptyCommandBusHistoryState(asEditRevision(3));
    const snapshot = buildCollaborationBootstrapSnapshot({
      projectId: PROJECT_ID,
      state,
    });
    expect(collaborationSnapshotUnchanged(snapshot, state)).toBe(true);
    expect(
      collaborationSnapshotUnchanged(snapshot, {
        ...state,
        editRevision: asEditRevision(4),
      })
    ).toBe(false);
  });

  it("19. Scope normalization sorts and deduplicates identities", () => {
    expect(
      normalizeCollaborationScope({
        ...NOTE_SCOPE_A,
        entityIds: ["z", "a", "z"],
        measureIds: ["m2", "m1", "m2"],
      })
    ).toEqual({
      ...NOTE_SCOPE_A,
      entityIds: ["a", "z"],
      measureIds: ["m1", "m2"],
    });
  });

  it("20. Operation identity derives from actor sequence", () => {
    expect(String(operation().id)).toBe("op:actor-a:1");
  });

  it("21. Operation fingerprint is deterministic", () => {
    expect(operation().contentFingerprint).toBe(operation().contentFingerprint);
    expect(operation().contentFingerprint).toMatch(/^colo_[0-9a-f]{16}$/);
  });

  it("22. Operation creation clones the transaction", () => {
    const transaction = editTransaction("clone");
    const created = createCollaborationOperation({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      actorId: ACTOR_A,
      clientSequence: 1,
      baseRevision: 0,
      lamport: 1,
      vectorClock: { [String(ACTOR_A)]: 1 },
      kind: "edit",
      scope: NOTE_SCOPE_A,
      transaction,
      createdAtUnixMs: 1,
    });
    expect(created.transaction).not.toBe(transaction);
    expect(created.transaction).toEqual(transaction);
    expect(Object.isFrozen(created.transaction)).toBe(true);
  });

  it("23. Valid operation passes structural and fingerprint checks", () => {
    expect(validateCollaborationOperation(operation())).toEqual([]);
  });

  it("24. Actor sequence must agree with vector clock", () => {
    const valid = operation();
    const invalid = {
      ...valid,
      vectorClock: { [String(ACTOR_A)]: 2 },
    } as CollaborationOperation;
    expect(validateCollaborationOperation(invalid).map((item) => item.code)).toContain(
      "COLLAB_VECTOR_SEQUENCE_MISMATCH"
    );
  });

  it("25. Edit operation cannot omit its command transaction", () => {
    const valid = operation();
    const missing = {
      ...valid,
      transaction: undefined,
    } as CollaborationOperation;
    expect(
      validateCollaborationOperation(missing).map((item) => item.code)
    ).toContain("COLLAB_EDIT_TRANSACTION_MISSING");
  });

  it("26. Operation content tampering is detected", () => {
    const valid = operation();
    const tampered = { ...valid, baseRevision: 99 };
    expect(
      validateCollaborationOperation(tampered).map((item) => item.code)
    ).toContain("COLLAB_OPERATION_FINGERPRINT_MISMATCH");
  });

  it("27. Runtime handles cannot enter canonical operations", () => {
    expect(() =>
      createCollaborationOperation({
        projectId: PROJECT_ID,
        sessionId: SESSION_A,
        actorId: ACTOR_A,
        clientSequence: 1,
        baseRevision: 0,
        lamport: 1,
        vectorClock: { [String(ACTOR_A)]: 1 },
        kind: "comment",
        scope: { ...NOTE_SCOPE_A, kind: "comment" },
        payload: { callback: () => undefined },
        createdAtUnixMs: 1,
      })
    ).toThrow(/Non-JSON/);
  });

  it("28. Operation id must match actor and client sequence", () => {
    const valid = operation();
    const forged = {
      ...valid,
      id: "op:actor-b:99",
    } as CollaborationOperation;
    expect(
      validateCollaborationOperation(forged).map((item) => item.code)
    ).toContain("COLLAB_OPERATION_IDENTITY_MISMATCH");
  });

  it("29. Operation limit measures UTF-8 bytes, not UTF-16 length", () => {
    const unicode = createCollaborationOperation({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      actorId: ACTOR_A,
      clientSequence: 1,
      baseRevision: 0,
      lamport: 1,
      vectorClock: { [String(ACTOR_A)]: 1 },
      kind: "comment",
      scope: { ...NOTE_SCOPE_A, kind: "comment" },
      payload: { body: "é".repeat(20) },
      createdAtUnixMs: 1,
    });
    expect(
      validateCollaborationOperation(unicode, {
        ...DEFAULT_COLLABORATION_SESSION_POLICY,
        maxOperationBytes: stableJsonStringify(unicode).length,
      }).map((item) => item.code)
    ).toContain("COLLAB_OPERATION_TOO_LARGE");
  });
});
