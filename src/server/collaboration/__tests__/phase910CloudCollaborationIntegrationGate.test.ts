/**
 * Phase 9.10 — Cloud collaboration, identity, and durable sync integration gate.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  COLLABORATION_PROTOCOL_VERSION,
  asCollaborationCheckpointId,
  buildProductionCollaborationSurface,
  createCollaborationCommentState,
  createDurableCollaborationOutboxRecord,
  createInMemoryCollaborationDurableOutbox,
  projectCollaborationSurfaceSnapshot,
  roleHasCapability,
  serializeCollaborationFrame,
  type CollaborationCapability,
  type CollaborationRole,
} from "@/lib/collaboration";
import {
  COLLABORATION_POSTGRES_UP_MIGRATION,
  acceptDurableCollaborationInvite,
  archiveDurableCollaborationProject,
  asCollaborationInviteId,
  authorizeCollaborationProjectAccess,
  buildCollaborationRecoveryPlan,
  changeDurableCollaborationMemberRole,
  createCollaborationFixedWindowRateLimiter,
  createCollaborationObservability,
  createDurableCollaborationCheckpoint,
  createDurableCollaborationInvite,
  redactCollaborationOperationalMetadata,
  validateCollaborationRequestOrigin,
  type CollaborationInviteSecretAdapter,
} from "@/server/collaboration";
import {
  ACTOR_A,
  ACTOR_B,
  NOTE_SCOPE_B,
  PROJECT_ID,
  SESSION_A,
  SESSION_B,
  operation,
  session,
} from "@/lib/collaboration/__tests__/phase8CollaborationHarness";
import {
  PHASE9_ACCOUNT_B,
  PHASE9_NOW,
  createPhase9GatewayPeer,
  createPhase9ServerHarness,
  phase9Audit,
  phase9Principal,
} from "./phase9ServerHarness";

const ROOT = process.cwd();
const source = (relative: string) =>
  readFileSync(path.join(ROOT, relative), "utf8");

const deterministicSecrets: CollaborationInviteSecretAdapter = {
  createSecret: () => "phase9-integration-secret-value-0001",
  digestSecret: (value) => `sha256-test-${value.length}-${value.slice(-4)}`,
  equalDigest: (left, right) => left === right,
};

describe("Phase 9.10 — end-to-end authenticated collaboration", () => {
  it("1. opens two authenticated sessions on one durable project", async () => {
    const harness = await createPhase9ServerHarness();
    const peerA = createPhase9GatewayPeer("gate-peer-a");
    const peerB = createPhase9GatewayPeer("gate-peer-b");
    expect(
      (
        await harness.gateway.open({
          peer: peerA.peer,
          credential: { scheme: "bearer", value: "phase9-token-a" },
          hello: harness.helloA,
          nowUnixMs: PHASE9_NOW,
          auditEventId: phase9Audit(10),
        })
      ).ok
    ).toBe(true);
    expect(
      (
        await harness.gateway.open({
          peer: peerB.peer,
          credential: { scheme: "bearer", value: "phase9-token-b" },
          hello: harness.helloB,
          nowUnixMs: PHASE9_NOW,
          auditEventId: phase9Audit(11),
        })
      ).ok
    ).toBe(true);
    expect(harness.gateway.connections()).toHaveLength(2);
  });

  it("2. commits an edit before sending its ACK", async () => {
    const harness = await createPhase9ServerHarness();
    const peerA = createPhase9GatewayPeer("gate-peer-a");
    await harness.gateway.open({
      peer: peerA.peer,
      credential: { scheme: "bearer", value: "phase9-token-a" },
      hello: harness.helloA,
      nowUnixMs: PHASE9_NOW,
      auditEventId: phase9Audit(10),
    });
    await harness.gateway.receive({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      serializedFrame: serializeCollaborationFrame({
        type: "operation",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        operation: operation(),
      }),
      nowUnixMs: PHASE9_NOW + 1,
      auditEventId: phase9Audit(11),
    });
    const ack = peerA
      .frames()
      .find((frame) => frame.type === "ack");
    expect(ack?.type).toBe("ack");
    expect(harness.repositoryHarness.snapshot().operations).toHaveLength(1);
  });

  it("3. broadcasts the same confirmed server sequence to both clients", async () => {
    const harness = await createPhase9ServerHarness();
    const peerA = createPhase9GatewayPeer("gate-peer-a");
    const peerB = createPhase9GatewayPeer("gate-peer-b");
    await harness.gateway.open({
      peer: peerA.peer,
      credential: { scheme: "bearer", value: "phase9-token-a" },
      hello: harness.helloA,
      nowUnixMs: PHASE9_NOW,
      auditEventId: phase9Audit(10),
    });
    await harness.gateway.open({
      peer: peerB.peer,
      credential: { scheme: "bearer", value: "phase9-token-b" },
      hello: harness.helloB,
      nowUnixMs: PHASE9_NOW,
      auditEventId: phase9Audit(11),
    });
    await harness.gateway.receive({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      serializedFrame: serializeCollaborationFrame({
        type: "operation",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        operation: operation(),
      }),
      nowUnixMs: PHASE9_NOW + 1,
      auditEventId: phase9Audit(12),
    });
    const sequence = (peerA.frames()[0] as { serverSequence?: number })
      .serverSequence;
    expect(sequence).toBe(1);
    expect(
      (peerB.frames()[0] as { serverSequence?: number }).serverSequence
    ).toBe(sequence);
  });

  it("4. retries an exact operation without a second durable row", async () => {
    const harness = await createPhase9ServerHarness();
    const edit = operation();
    const first = await harness.sequencer.sequence({
      principal: harness.owner,
      operation: edit,
      nowUnixMs: PHASE9_NOW + 1,
      auditEventId: phase9Audit(10),
    });
    const retry = await harness.sequencer.sequence({
      principal: harness.owner,
      operation: edit,
      nowUnixMs: PHASE9_NOW + 2,
      auditEventId: phase9Audit(11),
    });
    expect(first.ok).toBe(true);
    expect(retry.ok && retry.value.duplicate).toBe(true);
    expect(harness.repositoryHarness.snapshot().operations).toHaveLength(1);
  });

  it("5. rejects divergent operation retry without advancing head", async () => {
    const harness = await createPhase9ServerHarness();
    await harness.sequencer.sequence({
      principal: harness.owner,
      operation: operation(),
      nowUnixMs: PHASE9_NOW + 1,
      auditEventId: phase9Audit(10),
    });
    const before = await harness.repositoryHarness.repository.getProject(
      PROJECT_ID
    );
    const fork = await harness.sequencer.sequence({
      principal: harness.owner,
      operation: operation({ scope: NOTE_SCOPE_B }),
      nowUnixMs: PHASE9_NOW + 2,
      auditEventId: phase9Audit(11),
    });
    const after = await harness.repositoryHarness.repository.getProject(
      PROJECT_ID
    );
    expect(fork.ok).toBe(false);
    expect(after?.headFingerprint).toBe(before?.headFingerprint);
  });

  it("6. replays missing operations to a reconnecting client", async () => {
    const harness = await createPhase9ServerHarness();
    await harness.sequencer.sequence({
      principal: harness.owner,
      operation: operation(),
      nowUnixMs: PHASE9_NOW + 1,
      auditEventId: phase9Audit(10),
    });
    const peer = createPhase9GatewayPeer("reconnect-peer");
    const opened = await harness.gateway.open({
      peer: peer.peer,
      credential: { scheme: "bearer", value: "phase9-token-a" },
      hello: harness.helloA,
      nowUnixMs: PHASE9_NOW + 2,
      auditEventId: phase9Audit(11),
    });
    expect(opened.ok && opened.value.replayedFrames).toBe(1);
    expect(peer.frames()[0]?.type).toBe("operation");
  });

  it("7. sends no replay when reconnect watermark is current", async () => {
    const harness = await createPhase9ServerHarness();
    await harness.sequencer.sequence({
      principal: harness.owner,
      operation: operation(),
      nowUnixMs: PHASE9_NOW + 1,
      auditEventId: phase9Audit(10),
    });
    const peer = createPhase9GatewayPeer("current-peer");
    const opened = await harness.gateway.open({
      peer: peer.peer,
      credential: { scheme: "bearer", value: "phase9-token-a" },
      hello: { ...harness.helloA, lastServerSequence: 1 },
      nowUnixMs: PHASE9_NOW + 2,
      auditEventId: phase9Audit(11),
    });
    expect(opened.ok && opened.value.replayedFrames).toBe(0);
  });

  it("8. resumes compacted history from the committed checkpoint", async () => {
    const harness = await createPhase9ServerHarness();
    await harness.sequencer.sequence({
      principal: harness.owner,
      operation: operation(),
      nowUnixMs: PHASE9_NOW + 1,
      auditEventId: phase9Audit(10),
    });
    await createDurableCollaborationCheckpoint({
      repository: harness.repositoryHarness.repository,
      projection: harness.projection,
      principal: harness.owner,
      projectId: PROJECT_ID,
      checkpointId: asCollaborationCheckpointId("phase9-gate-checkpoint"),
      comments: createCollaborationCommentState(),
      nowUnixMs: PHASE9_NOW + 2,
      auditEventId: phase9Audit(11),
    });
    const peer = createPhase9GatewayPeer("checkpoint-peer");
    const opened = await harness.gateway.open({
      peer: peer.peer,
      credential: { scheme: "bearer", value: "phase9-token-a" },
      hello: harness.helloA,
      nowUnixMs: PHASE9_NOW + 3,
      auditEventId: phase9Audit(12),
    });
    expect(opened.ok && opened.value.replayedFrames).toBe(1);
    expect(peer.frames()[0]?.type).toBe("snapshot");
  });

  it("9. durable head and command-bus projection converge", async () => {
    const harness = await createPhase9ServerHarness();
    for (let index = 1; index <= 3; index += 1) {
      await harness.sequencer.sequence({
        principal: harness.owner,
        operation: operation({
          sequence: index,
          lamport: index,
          vectorClock: { [String(ACTOR_A)]: index },
        }),
        nowUnixMs: PHASE9_NOW + index,
        auditEventId: phase9Audit(10 + index),
      });
    }
    const project = await harness.repositoryHarness.repository.getProject(
      PROJECT_ID
    );
    const head = await harness.projection.head(PROJECT_ID);
    expect(project?.headRevision).toBe(head?.revision);
    expect(project?.headFingerprint).toBe(head?.fingerprint);
  });

  it("10. unauthorized actor cannot create a server sequence", async () => {
    const harness = await createPhase9ServerHarness({ addEditorB: false });
    const rejected = await harness.sequencer.sequence({
      principal: phase9Principal("b"),
      operation: operation({
        actorId: ACTOR_B,
        sessionId: SESSION_B,
        vectorClock: { [String(ACTOR_B)]: 1 },
      }),
      nowUnixMs: PHASE9_NOW + 1,
      auditEventId: phase9Audit(10),
    });
    expect(rejected.ok).toBe(false);
    expect(harness.repositoryHarness.snapshot().operations).toHaveLength(0);
  });

  it("11. role revocation takes effect on the next operation", async () => {
    const harness = await createPhase9ServerHarness();
    const edit = operation({
      actorId: ACTOR_B,
      sessionId: SESSION_B,
      vectorClock: { [String(ACTOR_B)]: 1 },
    });
    const first = await harness.sequencer.sequence({
      principal: harness.editor,
      operation: edit,
      nowUnixMs: PHASE9_NOW + 1,
      auditEventId: phase9Audit(10),
    });
    expect(first.ok).toBe(true);
    const changed = await changeDurableCollaborationMemberRole({
      repository: harness.repositoryHarness.repository,
      principal: harness.owner,
      projectId: PROJECT_ID,
      accountId: PHASE9_ACCOUNT_B,
      role: "viewer",
      nowUnixMs: PHASE9_NOW + 2,
      auditEventId: phase9Audit(11),
    });
    expect(changed.ok).toBe(true);
    const retry = await harness.sequencer.sequence({
      principal: harness.editor,
      operation: edit,
      nowUnixMs: PHASE9_NOW + 3,
      auditEventId: phase9Audit(12),
    });
    expect(retry.ok && retry.value.duplicate).toBe(true);
    const rejected = await harness.sequencer.sequence({
      principal: harness.editor,
      operation: operation({
        actorId: ACTOR_B,
        sessionId: SESSION_B,
        sequence: 2,
        lamport: 2,
        vectorClock: { [String(ACTOR_B)]: 2 },
      }),
      nowUnixMs: PHASE9_NOW + 4,
      auditEventId: phase9Audit(13),
    });
    expect(rejected.ok).toBe(false);
  });

  it("12. archived projects reject subsequent edits", async () => {
    const harness = await createPhase9ServerHarness();
    await archiveDurableCollaborationProject({
      repository: harness.repositoryHarness.repository,
      principal: harness.owner,
      projectId: PROJECT_ID,
      nowUnixMs: PHASE9_NOW + 1,
      auditEventId: phase9Audit(10),
    });
    const rejected = await harness.sequencer.sequence({
      principal: harness.owner,
      operation: operation(),
      nowUnixMs: PHASE9_NOW + 2,
      auditEventId: phase9Audit(11),
    });
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.error.code).toBe("PROJECT_ARCHIVED");
  });

  it("13. invite acceptance grants its exact role", async () => {
    const harness = await createPhase9ServerHarness({ addEditorB: false });
    const created = await createDurableCollaborationInvite({
      repository: harness.repositoryHarness.repository,
      principal: harness.owner,
      projectId: PROJECT_ID,
      inviteId: asCollaborationInviteId("phase9-gate-invite"),
      role: "commenter",
      nowUnixMs: PHASE9_NOW,
      auditEventId: phase9Audit(10),
      secretAdapter: deterministicSecrets,
    });
    if (!created.ok) throw new Error(created.error.message);
    const accepted = await acceptDurableCollaborationInvite({
      repository: harness.repositoryHarness.repository,
      principal: harness.editor,
      secret: created.value.secret,
      nowUnixMs: PHASE9_NOW + 1,
      auditEventId: phase9Audit(11),
      secretAdapter: deterministicSecrets,
    });
    expect(accepted.ok && accepted.value.role).toBe("commenter");
  });

  it("14. invite secret never enters durable repository snapshot", async () => {
    const harness = await createPhase9ServerHarness({ addEditorB: false });
    const created = await createDurableCollaborationInvite({
      repository: harness.repositoryHarness.repository,
      principal: harness.owner,
      projectId: PROJECT_ID,
      inviteId: asCollaborationInviteId("phase9-gate-invite-secret"),
      role: "viewer",
      nowUnixMs: PHASE9_NOW,
      auditEventId: phase9Audit(10),
      secretAdapter: deterministicSecrets,
    });
    if (!created.ok) throw new Error(created.error.message);
    expect(JSON.stringify(harness.repositoryHarness.snapshot())).not.toContain(
      created.value.secret
    );
  });

  it("15. offline outbox reuses the canonical operation identity", async () => {
    const outbox = createInMemoryCollaborationDurableOutbox();
    const edit = operation();
    const record = createDurableCollaborationOutboxRecord({
      operation: edit,
      enqueuedAtUnixMs: PHASE9_NOW,
    });
    await outbox.put(record);
    expect(
      (
        await outbox.list({
          projectId: PROJECT_ID,
          actorId: ACTOR_A,
        })
      )[0]?.operation.id
    ).toBe(edit.id);
  });

  it("16. recovery result identifies the exact project head", async () => {
    const harness = await createPhase9ServerHarness();
    await harness.sequencer.sequence({
      principal: harness.owner,
      operation: operation(),
      nowUnixMs: PHASE9_NOW + 1,
      auditEventId: phase9Audit(10),
    });
    const plan = await buildCollaborationRecoveryPlan({
      repository: harness.repositoryHarness.repository,
      principal: harness.owner,
      projectId: PROJECT_ID,
      afterServerSequence: 0,
      nowUnixMs: PHASE9_NOW + 2,
    });
    const project = await harness.repositoryHarness.repository.getProject(
      PROJECT_ID
    );
    expect(plan.ok && plan.value.projectHeadFingerprint).toBe(
      project?.headFingerprint
    );
  });

  it("17. presence remains absent from durable records", async () => {
    const harness = await createPhase9ServerHarness();
    const peer = createPhase9GatewayPeer("presence-peer");
    await harness.gateway.open({
      peer: peer.peer,
      credential: { scheme: "bearer", value: "phase9-token-a" },
      hello: harness.helloA,
      nowUnixMs: PHASE9_NOW,
      auditEventId: phase9Audit(10),
    });
    await harness.gateway.receive({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      serializedFrame: serializeCollaborationFrame({
        type: "presence",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        presence: {
          actorId: ACTOR_A,
          sessionId: SESSION_A,
          displayName: "A",
          color: "#3366ff",
          surface: "fullScore",
          selection: { noteIds: [], measureIds: [], staffIds: [] },
          heartbeatAtUnixMs: PHASE9_NOW + 1,
          expiresAtUnixMs: PHASE9_NOW + 10_001,
        },
      }),
      nowUnixMs: PHASE9_NOW + 1,
      auditEventId: phase9Audit(11),
    });
    expect(harness.gateway.presence()).toHaveLength(1);
    expect(JSON.stringify(harness.repositoryHarness.snapshot())).not.toMatch(
      /heartbeatAtUnixMs|expiresAtUnixMs/
    );
  });

  it("18. server audit log excludes transaction and notation content", async () => {
    const harness = await createPhase9ServerHarness();
    await harness.sequencer.sequence({
      principal: harness.owner,
      operation: operation(),
      nowUnixMs: PHASE9_NOW + 1,
      auditEventId: phase9Audit(10),
    });
    const audits =
      await harness.repositoryHarness.repository.listAuditEvents(PROJECT_ID);
    expect(JSON.stringify(audits)).not.toMatch(
      /transaction|commands|notation|tracks/
    );
  });

  it("19. project sequence remains contiguous after concurrent submissions", async () => {
    const harness = await createPhase9ServerHarness();
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, offset) => {
        const sequence = offset + 1;
        return harness.sequencer.sequence({
          principal: harness.owner,
          operation: operation({
            sequence,
            lamport: sequence,
            vectorClock: { [String(ACTOR_A)]: sequence },
          }),
          nowUnixMs: PHASE9_NOW + sequence,
          auditEventId: phase9Audit(20 + sequence),
        });
      })
    );
    expect(results.every((result) => result.ok)).toBe(true);
    expect(
      harness.repositoryHarness.snapshot().operations.map(
        (record) => record.serverSequence
      )
    ).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("20. comments can be sequenced without changing score revision", async () => {
    const harness = await createPhase9ServerHarness();
    const comment = {
      ...operation(),
      kind: "comment" as const,
      transaction: undefined,
      payload: { action: "thread.create", body: "Review this" },
    };
    // Construct through the canonical creator to keep the fingerprint valid.
    const { createCollaborationOperation } = await import(
      "@/lib/collaboration"
    );
    const canonical = createCollaborationOperation({
      projectId: comment.projectId,
      sessionId: comment.sessionId,
      actorId: comment.actorId,
      clientSequence: comment.clientSequence,
      baseRevision: comment.baseRevision,
      lamport: comment.lamport,
      vectorClock: comment.vectorClock,
      kind: "comment",
      scope: {
        kind: "comment",
        entityIds: ["thread-1"],
        measureIds: ["measure-1"],
        mutation: "insert",
      },
      payload: comment.payload,
      createdAtUnixMs: comment.createdAtUnixMs,
    });
    const sequenced = await harness.sequencer.sequence({
      principal: harness.owner,
      operation: canonical,
      nowUnixMs: PHASE9_NOW + 1,
      auditEventId: phase9Audit(10),
    });
    expect(sequenced.ok).toBe(true);
    if (sequenced.ok) {
      expect(sequenced.value.record.resultingRevision).toBe(0);
      expect(sequenced.value.record.disposition).toBe("applied");
    }
  });
});

const roleMatrix: readonly [
  number,
  CollaborationRole,
  CollaborationCapability,
  boolean,
][] = [
  [21, "owner", "read", true],
  [22, "owner", "edit", true],
  [23, "owner", "invite", true],
  [24, "owner", "manageRoles", true],
  [25, "editor", "read", true],
  [26, "editor", "edit", true],
  [27, "editor", "checkpoint", true],
  [28, "editor", "invite", false],
  [29, "commenter", "read", true],
  [30, "commenter", "comment", true],
  [31, "commenter", "edit", false],
  [32, "commenter", "checkpoint", false],
  [33, "viewer", "read", true],
  [34, "viewer", "edit", false],
  [35, "viewer", "comment", false],
  [36, "viewer", "invite", false],
];

describe("Phase 9.10 — role/capability integration matrix", () => {
  it.each(roleMatrix)(
    "%s. %s capability %s resolves to %s",
    (_number, role, capability, allowed) => {
      expect(roleHasCapability(role, capability)).toBe(allowed);
    }
  );

  it("37. account membership and actor identity must both match", async () => {
    const harness = await createPhase9ServerHarness();
    const forged = { ...harness.editor, actorId: ACTOR_A };
    const access = await authorizeCollaborationProjectAccess({
      repository: harness.repositoryHarness.repository,
      principal: forged,
      projectId: PROJECT_ID,
      capability: "read",
      nowUnixMs: PHASE9_NOW,
    });
    expect(access.ok).toBe(false);
  });

  it("38. archived projects may be inspected only by explicit restore flow", async () => {
    const harness = await createPhase9ServerHarness();
    await archiveDurableCollaborationProject({
      repository: harness.repositoryHarness.repository,
      principal: harness.owner,
      projectId: PROJECT_ID,
      nowUnixMs: PHASE9_NOW + 1,
      auditEventId: phase9Audit(10),
    });
    const normal = await authorizeCollaborationProjectAccess({
      repository: harness.repositoryHarness.repository,
      principal: harness.owner,
      projectId: PROJECT_ID,
      capability: "read",
      nowUnixMs: PHASE9_NOW + 2,
    });
    const restore = await authorizeCollaborationProjectAccess({
      repository: harness.repositoryHarness.repository,
      principal: harness.owner,
      projectId: PROJECT_ID,
      capability: "manageRoles",
      nowUnixMs: PHASE9_NOW + 2,
      allowArchived: true,
    });
    expect(normal.ok).toBe(false);
    expect(restore.ok).toBe(true);
  });

  it("39. expired authentication cannot read a project", async () => {
    const harness = await createPhase9ServerHarness();
    const expired = {
      ...harness.owner,
      expiresAtUnixMs: PHASE9_NOW,
    };
    const access = await authorizeCollaborationProjectAccess({
      repository: harness.repositoryHarness.repository,
      principal: expired,
      projectId: PROJECT_ID,
      capability: "read",
      nowUnixMs: PHASE9_NOW,
    });
    expect(access.ok).toBe(false);
  });

  it("40. collaboration surface mirrors local role capability", () => {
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
  });
});

describe("Phase 9.10 — security, recovery, and operational assertions", () => {
  it("41. exact allowed origin passes", () => {
    expect(
      validateCollaborationRequestOrigin({
        origin: "https://daw.example.test",
        allowedOrigins: ["https://daw.example.test"],
      })
    ).toBe(true);
  });

  it("42. sibling-domain origin fails", () => {
    expect(
      validateCollaborationRequestOrigin({
        origin: "https://evil.daw.example.test",
        allowedOrigins: ["https://daw.example.test"],
      })
    ).toBe(false);
  });

  it("43. missing origin fails closed", () => {
    expect(
      validateCollaborationRequestOrigin({
        origin: undefined,
        allowedOrigins: ["https://daw.example.test"],
      })
    ).toBe(false);
  });

  it("44. rate limiting is scoped by caller key", () => {
    const limiter = createCollaborationFixedWindowRateLimiter();
    limiter.consume({ key: "a", nowUnixMs: 0, limit: 1, windowMs: 10 });
    expect(
      limiter.consume({ key: "b", nowUnixMs: 0, limit: 1, windowMs: 10 })
        .allowed
    ).toBe(true);
  });

  it("45. rate limit response includes bounded retry time", () => {
    const limiter = createCollaborationFixedWindowRateLimiter();
    limiter.consume({ key: "a", nowUnixMs: 0, limit: 1, windowMs: 10 });
    expect(
      limiter.consume({ key: "a", nowUnixMs: 4, limit: 1, windowMs: 10 })
        .retryAfterMs
    ).toBe(6);
  });

  it("46. operational redaction removes credential-shaped fields", () => {
    expect(
      redactCollaborationOperationalMetadata({
        authToken: "secret",
        operationId: "op-a",
      })
    ).toEqual({ authToken: "[REDACTED]", operationId: "op-a" });
  });

  it("47. operational metrics retain no raw score content", () => {
    const metrics = createCollaborationObservability();
    metrics.event({
      name: "rejected",
      severity: "warning",
      occurredAtUnixMs: 1,
      metadata: { notationPayload: "private", operationId: "op-a" },
    });
    expect(JSON.stringify(metrics.snapshot())).not.toContain("private");
  });

  it("48. durable outbox contains no credential field", () => {
    expect(
      JSON.stringify(
        createDurableCollaborationOutboxRecord({
          operation: operation(),
          enqueuedAtUnixMs: PHASE9_NOW,
        })
      )
    ).not.toMatch(/credential|accessToken|refreshToken|cookie/i);
  });

  it("49. checkpoint cannot precede a projection/repository divergence", async () => {
    const harness = await createPhase9ServerHarness();
    const project = await harness.repositoryHarness.repository.getProject(
      PROJECT_ID
    );
    if (!project) throw new Error("project missing");
    await harness.repositoryHarness.repository.updateProject({
      expectedVersion: project.version,
      project: {
        ...project,
        headFingerprint: "cols_deadbeefdeadbeef",
        version: project.version + 1,
      },
      auditEvent: {
        id: phase9Audit(10),
        projectId: PROJECT_ID,
        actorAccountId: harness.owner.accountId,
        action: "project.renamed",
        occurredAtUnixMs: PHASE9_NOW + 1,
        metadata: {},
      },
    });
    const checkpoint = await createDurableCollaborationCheckpoint({
      repository: harness.repositoryHarness.repository,
      projection: harness.projection,
      principal: harness.owner,
      projectId: PROJECT_ID,
      checkpointId: asCollaborationCheckpointId("phase9-diverged"),
      comments: createCollaborationCommentState(),
      nowUnixMs: PHASE9_NOW + 2,
      auditEventId: phase9Audit(11),
    });
    expect(checkpoint.ok).toBe(false);
  });

  it("50. recovery rejects positions after project head", async () => {
    const harness = await createPhase9ServerHarness();
    const recovery = await buildCollaborationRecoveryPlan({
      repository: harness.repositoryHarness.repository,
      principal: harness.owner,
      projectId: PROJECT_ID,
      afterServerSequence: 999,
      nowUnixMs: PHASE9_NOW,
    });
    expect(recovery.ok).toBe(false);
  });
});

describe("Phase 9.10 — architecture and isolation", () => {
  it("51. browser barrel does not export server collaboration modules", () => {
    expect(source("src/lib/collaboration/index.ts")).not.toMatch(
      /@\/server|server\/collaboration/
    );
  });

  it("52. server barrel is explicitly server-scoped", () => {
    expect(source("src/server/collaboration/index.ts")).toContain(
      "Server-only exports"
    );
  });

  it("53. gateway owns no concrete WebSocket constructor", () => {
    expect(source("src/server/collaboration/gateway.ts")).not.toMatch(
      /new\s+WebSocket|\bws\b.*from/
    );
  });

  it("54. server repository contains no React or Zustand dependency", () => {
    expect(source("src/server/collaboration/repository.ts")).not.toMatch(
      /react|zustand|useMusicStore/i
    );
  });

  it("55. sequencer invokes authoritative projection", () => {
    expect(source("src/server/collaboration/sequencer.ts")).toContain(
      "input.projection.evaluate"
    );
  });

  it("56. durable commit precedes projection installation in source order", () => {
    const sequencer = source("src/server/collaboration/sequencer.ts");
    expect(sequencer.indexOf("input.repository.commitOperation")).toBeLessThan(
      sequencer.indexOf("commitProjection();")
    );
  });

  it("57. PostgreSQL schema has project/sequence uniqueness", () => {
    expect(COLLABORATION_POSTGRES_UP_MIGRATION).toContain(
      "PRIMARY KEY (project_id, server_sequence)"
    );
  });

  it("58. PostgreSQL schema has operation-id uniqueness", () => {
    expect(COLLABORATION_POSTGRES_UP_MIGRATION).toContain(
      "UNIQUE (project_id, operation_id)"
    );
  });

  it("59. PostgreSQL schema has actor/client-sequence uniqueness", () => {
    expect(COLLABORATION_POSTGRES_UP_MIGRATION).toContain(
      "UNIQUE (project_id, actor_id, client_sequence)"
    );
  });

  it("60. PostgreSQL schema stores no auth token or presence", () => {
    expect(COLLABORATION_POSTGRES_UP_MIGRATION).not.toMatch(
      /auth_token|access_token|refresh_token|presence_json|password/i
    );
  });

  it("61. invitation implementation uses cryptographic randomness and digest", () => {
    const invitations = source(
      "src/server/collaboration/invitations.ts"
    );
    expect(invitations).toContain("randomBytes(32)");
    expect(invitations).toContain('createHash("sha256")');
    expect(invitations).toContain("timingSafeEqual");
  });

  it("62. WebSocket transport never serializes authContext", () => {
    const transport = source(
      "src/lib/collaboration/webSocketTransport.ts"
    );
    expect(transport).toContain(
      "`authContext` is never"
    );
    expect(transport).not.toMatch(/JSON\.stringify\s*\([^)]*authContext/);
  });

  it("63. outbox explicitly stays separate from persisted projects", () => {
    expect(
      source("src/lib/collaboration/durableOutbox.ts")
    ).toContain("separate from `PersistedScoreProject`");
  });

  it("64. server modules never import playback", () => {
    const serverSources = [
      "access.ts",
      "auth.ts",
      "checkpoints.ts",
      "gateway.ts",
      "invitations.ts",
      "observability.ts",
      "postgresSchema.ts",
      "projection.ts",
      "projects.ts",
      "repository.ts",
      "security.ts",
      "sequencer.ts",
      "types.ts",
    ]
      .map((file) => source(`src/server/collaboration/${file}`))
      .join("\n");
    expect(serverSources).not.toMatch(/@\/lib\/playback|Tone\.|AudioContext/);
  });

  it("65. server modules never import export/publication", () => {
    const serverSources = [
      "gateway.ts",
      "projection.ts",
      "repository.ts",
      "sequencer.ts",
    ]
      .map((file) => source(`src/server/collaboration/${file}`))
      .join("\n");
    expect(serverSources).not.toMatch(/@\/lib\/export|MusicXML|PDF|MIDI/);
  });

  it("66. presence is absent from durable repository state", () => {
    expect(source("src/server/collaboration/repository.ts")).not.toMatch(
      /\bpresence\s*:\s*(Map|Array|\[)/
    );
  });

  it("67. operation payloads enter score only through command bridge", () => {
    expect(source("src/server/collaboration/projection.ts")).toContain(
      "applyCollaborationEditOperation"
    );
    expect(source("src/server/collaboration/sequencer.ts")).not.toMatch(
      /\.tracks\s*=|\.scoreEvents\s*=/
    );
  });

  it("68. gateway parser enforces configured frame size", () => {
    expect(source("src/server/collaboration/gateway.ts")).toContain(
      "policy.maxFrameBytes"
    );
  });

  it("69. production surface contains no network or mutation calls", () => {
    expect(
      source("src/lib/collaboration/productionSurface.ts")
    ).not.toMatch(/fetch\s*\(|WebSocket|send\s*\(|executeEdit/);
  });

  it("70. concrete browser transport rejects insecure remote endpoints", () => {
    expect(
      source("src/lib/collaboration/webSocketTransport.ts")
    ).toContain(
      "Insecure collaboration WebSocket is allowed only on localhost"
    );
  });
});
