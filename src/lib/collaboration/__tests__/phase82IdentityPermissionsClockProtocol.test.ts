/**
 * Phase 8.2–8.3 — Identity, permissions, clocks, and wire protocol gate.
 */

import { describe, expect, it } from "vitest";
import { createEmptyCommandBusHistoryState } from "@/lib/editing/commandBus";
import {
  COLLABORATION_PROTOCOL_VERSION,
  asCollaborationOperationId,
  authorizeCollaborationOperation,
  buildCollaborationBootstrapSnapshot,
  canAssignCollaborationRole,
  capabilitiesForRole,
  compareVectorClocks,
  createCollaborationClock,
  observeCollaborationClock,
  parseCollaborationFrame,
  requiredCapabilityForOperation,
  roleHasCapability,
  serializeCollaborationFrame,
  tickCollaborationClock,
  vectorClockDominates,
  type CollaborationFrame,
} from "@/lib/collaboration";
import {
  ACTOR_A,
  ACTOR_B,
  PROJECT_ID,
  SESSION_A,
  operation,
} from "./phase8CollaborationHarness";

describe("Phase 8.2 — identity and role policy", () => {
  it("1. Owner has every collaboration capability", () => {
    expect(capabilitiesForRole("owner")).toEqual([
      "read",
      "edit",
      "comment",
      "manageComments",
      "invite",
      "manageRoles",
      "checkpoint",
      "manageResolution",
    ]);
  });

  it("2. Editor can edit and checkpoint", () => {
    expect(roleHasCapability("editor", "edit")).toBe(true);
    expect(roleHasCapability("editor", "checkpoint")).toBe(true);
  });

  it("3. Editor cannot manage roles", () => {
    expect(roleHasCapability("editor", "manageRoles")).toBe(false);
  });

  it("4. Commenter can read and comment only", () => {
    expect(capabilitiesForRole("commenter")).toEqual(["read", "comment"]);
  });

  it("5. Viewer is read only", () => {
    expect(capabilitiesForRole("viewer")).toEqual(["read"]);
  });

  it("6. Edit operation requires edit capability", () => {
    expect(requiredCapabilityForOperation(operation())).toBe("edit");
  });

  it("7. Editor edit authorization succeeds", () => {
    expect(authorizeCollaborationOperation("editor", operation())).toEqual([]);
  });

  it("8. Viewer edit authorization is rejected", () => {
    expect(
      authorizeCollaborationOperation("viewer", operation()).map(
        (item) => item.code
      )
    ).toEqual(["COLLAB_PERMISSION_DENIED"]);
  });

  it("9. Only owners assign roles", () => {
    expect(canAssignCollaborationRole("editor", "viewer", "commenter")).toBe(
      false
    );
    expect(canAssignCollaborationRole("owner", "viewer", "commenter")).toBe(
      true
    );
  });

  it("10. Last owner cannot be demoted by role assignment", () => {
    expect(canAssignCollaborationRole("owner", "owner", "editor")).toBe(false);
    expect(canAssignCollaborationRole("owner", "owner", "owner")).toBe(true);
  });

  it("11. Operation ids reject empty values", () => {
    expect(() => asCollaborationOperationId("")).toThrow();
  });
});
describe("Phase 8.3 — Lamport/vector clocks", () => {
  it("12. New clock starts at zero", () => {
    const clock = createCollaborationClock(ACTOR_A);
    expect(clock.lamport).toBe(0);
    expect(clock.vector).toEqual({});
  });

  it("13. Tick increments local vector and Lamport", () => {
    const clock = tickCollaborationClock(createCollaborationClock(ACTOR_A));
    expect(clock.lamport).toBe(1);
    expect(clock.vector).toEqual({ [String(ACTOR_A)]: 1 });
  });

  it("14. Repeated tick is monotonic and immutable", () => {
    const one = tickCollaborationClock(createCollaborationClock(ACTOR_A));
    const two = tickCollaborationClock(one);
    expect(one.vector[String(ACTOR_A)]).toBe(1);
    expect(two.vector[String(ACTOR_A)]).toBe(2);
    expect(Object.isFrozen(two.vector)).toBe(true);
  });

  it("15. Observe merges every actor maximum", () => {
    const local = tickCollaborationClock(createCollaborationClock(ACTOR_A));
    const observed = observeCollaborationClock(local, 4, {
      [String(ACTOR_A)]: 1,
      [String(ACTOR_B)]: 4,
    });
    expect(observed.vector).toEqual({
      [String(ACTOR_A)]: 1,
      [String(ACTOR_B)]: 4,
    });
    expect(observed.lamport).toBe(5);
  });

  it("16. Observe does not increment vector without a local event", () => {
    const observed = observeCollaborationClock(
      createCollaborationClock(ACTOR_A),
      3,
      { [String(ACTOR_B)]: 3 }
    );
    expect(observed.vector[String(ACTOR_A)]).toBeUndefined();
  });

  it("17. Equal vector clocks compare equal", () => {
    expect(compareVectorClocks({ a: 1 }, { a: 1 })).toBe("equal");
  });

  it("18. Partial order recognizes before", () => {
    expect(compareVectorClocks({ a: 1 }, { a: 2, b: 1 })).toBe("before");
  });

  it("19. Partial order recognizes after", () => {
    expect(compareVectorClocks({ a: 3, b: 1 }, { a: 2 })).toBe("after");
  });

  it("20. Independent actors are concurrent", () => {
    expect(compareVectorClocks({ a: 1 }, { b: 1 })).toBe("concurrent");
  });

  it("21. Dominance includes equality", () => {
    expect(vectorClockDominates({ a: 1 }, { a: 1 })).toBe(true);
    expect(vectorClockDominates({ a: 2 }, { a: 1 })).toBe(true);
    expect(vectorClockDominates({ a: 1 }, { b: 1 })).toBe(false);
  });

  it("22. Invalid negative counters are rejected", () => {
    expect(() => createCollaborationClock(ACTOR_A, { a: -1 })).toThrow(
      /Invalid vector-clock/
    );
  });

  it("23. Zero counters are normalized away", () => {
    expect(createCollaborationClock(ACTOR_A, { a: 0, b: 2 }).vector).toEqual({
      b: 2,
    });
  });
});

describe("Phase 8.3 — protocol frames", () => {
  it("24. Hello frame round trips canonically", () => {
    const frame: CollaborationFrame = {
      type: "hello",
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      lastServerSequence: 0,
    };
    const parsed = parseCollaborationFrame(
      serializeCollaborationFrame(frame)
    );
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.frame).toEqual(frame);
  });

  it("25. Operation frame validates nested operation", () => {
    const frame: CollaborationFrame = {
      type: "operation",
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      operation: operation(),
      serverSequence: 1,
    };
    expect(
      parseCollaborationFrame(serializeCollaborationFrame(frame)).ok
    ).toBe(true);
  });

  it("26. Ack frame round trips", () => {
    const frame: CollaborationFrame = {
      type: "ack",
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      operationId: String(operation().id),
      serverSequence: 1,
    };
    expect(
      parseCollaborationFrame(serializeCollaborationFrame(frame))
    ).toMatchObject({ ok: true });
  });

  it("27. Snapshot frame validates snapshot fingerprint", () => {
    const snapshot = buildCollaborationBootstrapSnapshot({
      projectId: PROJECT_ID,
      state: createEmptyCommandBusHistoryState(),
    });
    const frame: CollaborationFrame = {
      type: "snapshot",
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      snapshot,
      serverSequence: 1,
    };
    expect(
      parseCollaborationFrame(serializeCollaborationFrame(frame)).ok
    ).toBe(true);
  });

  it("28. Error frame preserves retryability", () => {
    const frame: CollaborationFrame = {
      type: "error",
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      code: "TEMPORARY",
      message: "retry",
      retryable: true,
    };
    const parsed = parseCollaborationFrame(serializeCollaborationFrame(frame));
    expect(parsed.ok && parsed.frame.type === "error"
      ? parsed.frame.retryable
      : false
    ).toBe(true);
  });

  it("29. Invalid JSON is rejected", () => {
    const parsed = parseCollaborationFrame("{broken");
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.diagnostics[0]?.code).toBe("COLLAB_FRAME_JSON_INVALID");
    }
  });

  it("30. Non-object frames are rejected", () => {
    expect(parseCollaborationFrame("[]").ok).toBe(false);
  });

  it("31. Unsupported protocol version is rejected", () => {
    const parsed = parseCollaborationFrame(
      JSON.stringify({
        type: "hello",
        protocolVersion: 99,
        projectId: PROJECT_ID,
        sessionId: SESSION_A,
        lastServerSequence: 0,
      })
    );
    expect(parsed.ok).toBe(false);
  });

  it("32. Unknown frame type is rejected", () => {
    expect(
      parseCollaborationFrame(
        JSON.stringify({ type: "mystery", protocolVersion: 1 })
      ).ok
    ).toBe(false);
  });

  it("33. Invalid server sequence is rejected", () => {
    const parsed = parseCollaborationFrame(
      JSON.stringify({
        type: "ack",
        protocolVersion: 1,
        operationId: "op:a:1",
        serverSequence: 0,
      })
    );
    expect(parsed.ok).toBe(false);
  });

  it("34. Oversized frame is rejected before JSON parsing", () => {
    const parsed = parseCollaborationFrame("x".repeat(101), 100);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.diagnostics[0]?.code).toBe("COLLAB_FRAME_TOO_LARGE");
    }
  });

  it("35. Parsed frames are deeply frozen", () => {
    const frame: CollaborationFrame = {
      type: "operation",
      protocolVersion: 1,
      operation: operation(),
    };
    const parsed = parseCollaborationFrame(serializeCollaborationFrame(frame));
    expect(parsed.ok && Object.isFrozen(parsed.frame)).toBe(true);
  });
});
