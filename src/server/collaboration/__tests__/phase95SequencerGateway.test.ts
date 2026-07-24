/**
 * Phase 9.5–9.6 — Authoritative sequencing, checkpoint recovery, and gateway.
 */

import { describe, expect, it } from "vitest";
import {
  COLLABORATION_PROTOCOL_VERSION,
  asCollaborationCheckpointId,
  asCollaborationSessionId,
  buildCollaborationBootstrapSnapshot,
  createCollaborationCommentState,
  serializeCollaborationFrame,
  type CollaborationFrame,
  type CollaborationScope,
} from "@/lib/collaboration";
import {
  asCollaborationAccountId,
  asCollaborationAuditEventId,
  asCollaborationAuthSessionId,
  buildCollaborationRecoveryPlan,
  createAuthoritativeCollaborationSequencer,
  createCollaborationRealtimeGateway,
  createDurableCollaborationCheckpoint,
  createDurableCollaborationProject,
  createHeadlessCommandBusCollaborationProjection,
  createInMemoryCollaborationAuthenticationProvider,
  createInMemoryCollaborationDurableRepository,
  type AuthenticatedCollaborationPrincipal,
  type CollaborationGatewayPeer,
  type CollaborationServerPolicy,
  type DurableCollaborationAuditEvent,
  type DurableCollaborationMember,
} from "@/server/collaboration";
import {
  ACTOR_A,
  ACTOR_B,
  NOTE_SCOPE_B,
  PROJECT_ID,
  SESSION_A,
  SESSION_B,
  commandBridgeFixture,
  operation,
} from "@/lib/collaboration/__tests__/phase8CollaborationHarness";

const NOW = 1_810_000_000_000;
const ACCOUNT_A = asCollaborationAccountId("phase9-seq-account-a");
const ACCOUNT_B = asCollaborationAccountId("phase9-seq-account-b");

function principal(
  accountId = ACCOUNT_A,
  actorId = ACTOR_A,
  suffix = "a",
  expiresAtUnixMs = NOW + 600_000
): AuthenticatedCollaborationPrincipal {
  return {
    accountId,
    actorId,
    authSessionId: asCollaborationAuthSessionId(`phase9-seq-auth-${suffix}`),
    displayName: `Sequencer ${suffix.toUpperCase()}`,
    authenticatedAtUnixMs: NOW - 1_000,
    expiresAtUnixMs,
  };
}

function audit(index: number) {
  return asCollaborationAuditEventId(`phase9-seq-audit-${index}`);
}

async function sequencerFixture(input?: {
  policy?: CollaborationServerPolicy;
  addEditorB?: boolean;
}) {
  const repositoryHarness =
    createInMemoryCollaborationDurableRepository();
  const command = commandBridgeFixture();
  const initial = buildCollaborationBootstrapSnapshot({
    projectId: PROJECT_ID,
    state: command.state,
  });
  const owner = principal();
  const created = await createDurableCollaborationProject({
    repository: repositoryHarness.repository,
    principal: owner,
    projectId: PROJECT_ID,
    name: "Phase 9 Sequencer",
    initialFingerprint: initial.sourceFingerprint,
    nowUnixMs: NOW,
    auditEventId: audit(1),
    policy: input?.policy,
  });
  if (!created.ok) throw new Error(created.error.message);

  if (input?.addEditorB) {
    const editor: DurableCollaborationMember = {
      projectId: PROJECT_ID,
      accountId: ACCOUNT_B,
      actorId: ACTOR_B,
      displayName: "Sequencer B",
      role: "editor",
      joinedAtUnixMs: NOW,
      updatedAtUnixMs: NOW,
    };
    const event: DurableCollaborationAuditEvent = {
      id: audit(2),
      projectId: PROJECT_ID,
      actorAccountId: ACCOUNT_A,
      action: "member.role_changed",
      occurredAtUnixMs: NOW,
      targetId: String(ACCOUNT_B),
      metadata: { bootstrap: true },
    };
    const added = await repositoryHarness.repository.upsertMember({
      member: editor,
      auditEvent: event,
    });
    if (!added.ok) throw new Error(added.error.message);
  }

  const projection =
    createHeadlessCommandBusCollaborationProjection({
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
    policy: input?.policy,
  });
  return {
    repositoryHarness,
    command,
    projection,
    sequencer,
    owner,
    editorB: principal(ACCOUNT_B, ACTOR_B, "b"),
  };
}

describe("Phase 9.5 — authoritative operation sequencing", () => {
  it("1. commits an edit and advances durable/projected heads", async () => {
    const fixture = await sequencerFixture();
    const result = await fixture.sequencer.sequence({
      principal: fixture.owner,
      operation: operation(),
      nowUnixMs: NOW + 1,
      auditEventId: audit(10),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.record.serverSequence).toBe(1);
      expect(result.value.record.disposition).toBe("applied");
      expect(result.value.record.resultingRevision).toBe(1);
    }
    const project =
      await fixture.repositoryHarness.repository.getProject(PROJECT_ID);
    const head = await fixture.projection.head(PROJECT_ID);
    expect(project?.headRevision).toBe(1);
    expect(project?.headFingerprint).toBe(head?.fingerprint);
  });

  it("2. returns exact retries idempotently", async () => {
    const fixture = await sequencerFixture();
    const edit = operation();
    await fixture.sequencer.sequence({
      principal: fixture.owner,
      operation: edit,
      nowUnixMs: NOW + 1,
      auditEventId: audit(10),
    });
    const retry = await fixture.sequencer.sequence({
      principal: fixture.owner,
      operation: edit,
      nowUnixMs: NOW + 2,
      auditEventId: audit(11),
    });
    expect(retry.ok && retry.value.duplicate).toBe(true);
    expect(fixture.repositoryHarness.snapshot().operations).toHaveLength(1);
  });

  it("3. rejects divergent reuse of an operation id", async () => {
    const fixture = await sequencerFixture();
    await fixture.sequencer.sequence({
      principal: fixture.owner,
      operation: operation(),
      nowUnixMs: NOW + 1,
      auditEventId: audit(10),
    });
    const fork = await fixture.sequencer.sequence({
      principal: fixture.owner,
      operation: operation({ scope: NOTE_SCOPE_B }),
      nowUnixMs: NOW + 2,
      auditEventId: audit(11),
    });
    expect(fork.ok).toBe(false);
    if (!fork.ok) expect(fork.error.code).toBe("OPERATION_FORK");
  });

  it("4. rejects an actor forged by another authenticated account", async () => {
    const fixture = await sequencerFixture({ addEditorB: true });
    const forged = await fixture.sequencer.sequence({
      principal: fixture.editorB,
      operation: operation({ actorId: ACTOR_A }),
      nowUnixMs: NOW + 1,
      auditEventId: audit(10),
    });
    expect(forged.ok).toBe(false);
    if (!forged.ok) expect(forged.error.code).toBe("PERMISSION_DENIED");
  });

  it("5. serializes causally ordered edits without gaps", async () => {
    const fixture = await sequencerFixture();
    for (let index = 1; index <= 4; index += 1) {
      const result = await fixture.sequencer.sequence({
        principal: fixture.owner,
        operation: operation({
          sequence: index,
          lamport: index,
          vectorClock: { [String(ACTOR_A)]: index },
        }),
        nowUnixMs: NOW + index,
        auditEventId: audit(10 + index),
      });
      expect(result.ok).toBe(true);
    }
    expect(
      fixture.repositoryHarness.snapshot().operations.map(
        (record) => record.serverSequence
      )
    ).toEqual([1, 2, 3, 4]);
  });

  it("6. commutes concurrent disjoint edits", async () => {
    const fixture = await sequencerFixture({ addEditorB: true });
    await fixture.sequencer.sequence({
      principal: fixture.owner,
      operation: operation({
        actorId: ACTOR_A,
        vectorClock: { [String(ACTOR_A)]: 1 },
      }),
      nowUnixMs: NOW + 1,
      auditEventId: audit(10),
    });
    const concurrent = await fixture.sequencer.sequence({
      principal: fixture.editorB,
      operation: operation({
        actorId: ACTOR_B,
        sessionId: SESSION_B,
        vectorClock: { [String(ACTOR_B)]: 1 },
        scope: NOTE_SCOPE_B,
      }),
      nowUnixMs: NOW + 2,
      auditEventId: audit(11),
    });
    expect(concurrent.ok).toBe(true);
    if (concurrent.ok) {
      expect(
        concurrent.value.diagnostics.some(
          (item) => item.code === "COLLAB_CONCURRENT_DISJOINT_COMMUTE"
        )
      ).toBe(true);
    }
  });

  it("7. quarantines concurrent structural overlap before commit", async () => {
    const fixture = await sequencerFixture({ addEditorB: true });
    const structural: CollaborationScope = {
      kind: "topology",
      entityIds: ["staff-a"],
      measureIds: ["measure-1"],
      mutation: "structural",
    };
    await fixture.sequencer.sequence({
      principal: fixture.owner,
      operation: operation({
        actorId: ACTOR_A,
        vectorClock: { [String(ACTOR_A)]: 1 },
        scope: structural,
      }),
      nowUnixMs: NOW + 1,
      auditEventId: audit(10),
    });
    const conflict = await fixture.sequencer.sequence({
      principal: fixture.editorB,
      operation: operation({
        actorId: ACTOR_B,
        sessionId: SESSION_B,
        vectorClock: { [String(ACTOR_B)]: 1 },
        scope: structural,
      }),
      nowUnixMs: NOW + 2,
      auditEventId: audit(11),
    });
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) expect(conflict.error.code).toBe("OPERATION_CONFLICT");
    expect(fixture.repositoryHarness.snapshot().operations).toHaveLength(1);
  });

  it("8. records a losing concurrent update as superseded", async () => {
    const fixture = await sequencerFixture({ addEditorB: true });
    await fixture.sequencer.sequence({
      principal: fixture.owner,
      operation: operation({
        actorId: ACTOR_A,
        lamport: 10,
        vectorClock: { [String(ACTOR_A)]: 1 },
      }),
      nowUnixMs: NOW + 1,
      auditEventId: audit(10),
    });
    const losing = await fixture.sequencer.sequence({
      principal: fixture.editorB,
      operation: operation({
        actorId: ACTOR_B,
        sessionId: SESSION_B,
        lamport: 1,
        vectorClock: { [String(ACTOR_B)]: 1 },
      }),
      nowUnixMs: NOW + 2,
      auditEventId: audit(11),
    });
    expect(losing.ok && losing.value.record.disposition).toBe("superseded");
    if (losing.ok) expect(losing.value.record.resultingRevision).toBe(1);
  });

  it("9. rejects operations based on a future revision", async () => {
    const fixture = await sequencerFixture();
    const result = await fixture.sequencer.sequence({
      principal: fixture.owner,
      operation: operation({ baseRevision: 99 }),
      nowUnixMs: NOW + 1,
      auditEventId: audit(10),
    });
    expect(result.ok).toBe(false);
  });

  it("10. writes only compact operational metadata to audit", async () => {
    const fixture = await sequencerFixture();
    const edit = operation();
    await fixture.sequencer.sequence({
      principal: fixture.owner,
      operation: edit,
      nowUnixMs: NOW + 1,
      auditEventId: audit(10),
    });
    const auditEvents =
      await fixture.repositoryHarness.repository.listAuditEvents(PROJECT_ID);
    const committed = auditEvents.find(
      (event) => event.action === "operation.committed"
    );
    expect(committed?.targetId).toBe(String(edit.id));
    expect(JSON.stringify(committed)).not.toContain("transaction");
  });
});

describe("Phase 9.5 — checkpoint and recovery", () => {
  it("11. commits a checkpoint only when projection matches durable head", async () => {
    const fixture = await sequencerFixture();
    await fixture.sequencer.sequence({
      principal: fixture.owner,
      operation: operation(),
      nowUnixMs: NOW + 1,
      auditEventId: audit(10),
    });
    const checkpoint = await createDurableCollaborationCheckpoint({
      repository: fixture.repositoryHarness.repository,
      projection: fixture.projection,
      principal: fixture.owner,
      projectId: PROJECT_ID,
      checkpointId: asCollaborationCheckpointId("phase9-checkpoint-1"),
      comments: createCollaborationCommentState(),
      nowUnixMs: NOW + 2,
      auditEventId: audit(11),
    });
    expect(checkpoint.ok).toBe(true);
    if (checkpoint.ok) {
      expect(checkpoint.value.serverSequence).toBe(1);
      expect(checkpoint.value.checkpoint.snapshot.sourceRevision).toBe(1);
    }
  });

  it("12. compacts operations only after checkpoint commit", async () => {
    const fixture = await sequencerFixture();
    await fixture.sequencer.sequence({
      principal: fixture.owner,
      operation: operation(),
      nowUnixMs: NOW + 1,
      auditEventId: audit(10),
    });
    expect(fixture.repositoryHarness.snapshot().operations).toHaveLength(1);
    await createDurableCollaborationCheckpoint({
      repository: fixture.repositoryHarness.repository,
      projection: fixture.projection,
      principal: fixture.owner,
      projectId: PROJECT_ID,
      checkpointId: asCollaborationCheckpointId("phase9-checkpoint-2"),
      comments: createCollaborationCommentState(),
      nowUnixMs: NOW + 2,
      auditEventId: audit(11),
    });
    expect(fixture.repositoryHarness.snapshot().operations).toHaveLength(0);
    expect(fixture.repositoryHarness.snapshot().checkpoints).toHaveLength(1);
  });

  it("13. recovery before compaction watermark returns checkpoint", async () => {
    const fixture = await sequencerFixture();
    await fixture.sequencer.sequence({
      principal: fixture.owner,
      operation: operation(),
      nowUnixMs: NOW + 1,
      auditEventId: audit(10),
    });
    await createDurableCollaborationCheckpoint({
      repository: fixture.repositoryHarness.repository,
      projection: fixture.projection,
      principal: fixture.owner,
      projectId: PROJECT_ID,
      checkpointId: asCollaborationCheckpointId("phase9-checkpoint-3"),
      comments: createCollaborationCommentState(),
      nowUnixMs: NOW + 2,
      auditEventId: audit(11),
    });
    const recovery = await buildCollaborationRecoveryPlan({
      repository: fixture.repositoryHarness.repository,
      principal: fixture.owner,
      projectId: PROJECT_ID,
      afterServerSequence: 0,
      nowUnixMs: NOW + 3,
    });
    expect(recovery.ok && recovery.value.checkpoint?.serverSequence).toBe(1);
    if (recovery.ok) expect(recovery.value.operations).toEqual([]);
  });

  it("14. recovery after checkpoint returns only later operations", async () => {
    const fixture = await sequencerFixture();
    await fixture.sequencer.sequence({
      principal: fixture.owner,
      operation: operation(),
      nowUnixMs: NOW + 1,
      auditEventId: audit(10),
    });
    await createDurableCollaborationCheckpoint({
      repository: fixture.repositoryHarness.repository,
      projection: fixture.projection,
      principal: fixture.owner,
      projectId: PROJECT_ID,
      checkpointId: asCollaborationCheckpointId("phase9-checkpoint-4"),
      comments: createCollaborationCommentState(),
      nowUnixMs: NOW + 2,
      auditEventId: audit(11),
    });
    await fixture.sequencer.sequence({
      principal: fixture.owner,
      operation: operation({
        sequence: 2,
        lamport: 2,
        vectorClock: { [String(ACTOR_A)]: 2 },
      }),
      nowUnixMs: NOW + 3,
      auditEventId: audit(12),
    });
    const recovery = await buildCollaborationRecoveryPlan({
      repository: fixture.repositoryHarness.repository,
      principal: fixture.owner,
      projectId: PROJECT_ID,
      afterServerSequence: 0,
      nowUnixMs: NOW + 4,
    });
    expect(recovery.ok).toBe(true);
    if (recovery.ok) {
      expect(recovery.value.checkpoint?.serverSequence).toBe(1);
      expect(recovery.value.operations.map((item) => item.serverSequence)).toEqual([
        2,
      ]);
    }
  });

  it("15. rejects recovery positions beyond project head", async () => {
    const fixture = await sequencerFixture();
    const recovery = await buildCollaborationRecoveryPlan({
      repository: fixture.repositoryHarness.repository,
      principal: fixture.owner,
      projectId: PROJECT_ID,
      afterServerSequence: 1,
      nowUnixMs: NOW + 1,
    });
    expect(recovery.ok).toBe(false);
  });
});

function peer(id: string) {
  const sent: string[] = [];
  const closed: Array<{ code: number; reason: string }> = [];
  const instance: CollaborationGatewayPeer = {
    id,
    async send(frame) {
      sent.push(frame);
    },
    async close(code, reason) {
      closed.push({ code, reason });
    },
    bufferedBytes: () => 0,
  };
  return {
    peer: instance,
    sent,
    closed,
    frames: () => sent.map((item) => JSON.parse(item) as CollaborationFrame),
  };
}

describe("Phase 9.6 — realtime gateway", () => {
  it("16. authenticates and opens a scoped collaboration session", async () => {
    const fixture = await sequencerFixture();
    const authentication =
      createInMemoryCollaborationAuthenticationProvider([
        {
          credential: { scheme: "bearer", value: "token-a" },
          principal: fixture.owner,
        },
      ]);
    const gateway = createCollaborationRealtimeGateway({
      authentication,
      repository: fixture.repositoryHarness.repository,
      sequencer: fixture.sequencer,
    });
    const socket = peer("peer-a");
    const opened = await gateway.open({
      peer: socket.peer,
      credential: { scheme: "bearer", value: "token-a" },
      hello: {
        type: "hello",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        projectId: PROJECT_ID,
        sessionId: SESSION_A,
        lastServerSequence: 0,
      },
      nowUnixMs: NOW,
      auditEventId: audit(20),
    });
    expect(opened.ok && opened.value.replayedFrames).toBe(0);
    expect(gateway.connections()).toHaveLength(1);
  });

  it("17. rejects invalid credentials before connection state exists", async () => {
    const fixture = await sequencerFixture();
    const gateway = createCollaborationRealtimeGateway({
      authentication:
        createInMemoryCollaborationAuthenticationProvider([]),
      repository: fixture.repositoryHarness.repository,
      sequencer: fixture.sequencer,
    });
    const socket = peer("peer-invalid");
    const opened = await gateway.open({
      peer: socket.peer,
      credential: { scheme: "bearer", value: "wrong" },
      hello: {
        type: "hello",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        projectId: PROJECT_ID,
        sessionId: SESSION_A,
        lastServerSequence: 0,
      },
      nowUnixMs: NOW,
      auditEventId: audit(20),
    });
    expect(opened.ok).toBe(false);
    expect(gateway.connections()).toHaveLength(0);
    expect(socket.closed).toHaveLength(1);
  });

  it("18. commits, broadcasts, then acknowledges client operations", async () => {
    const fixture = await sequencerFixture();
    const authentication =
      createInMemoryCollaborationAuthenticationProvider([
        {
          credential: { scheme: "bearer", value: "token-a" },
          principal: fixture.owner,
        },
      ]);
    const gateway = createCollaborationRealtimeGateway({
      authentication,
      repository: fixture.repositoryHarness.repository,
      sequencer: fixture.sequencer,
    });
    const socket = peer("peer-a");
    await gateway.open({
      peer: socket.peer,
      credential: { scheme: "bearer", value: "token-a" },
      hello: {
        type: "hello",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        projectId: PROJECT_ID,
        sessionId: SESSION_A,
        lastServerSequence: 0,
      },
      nowUnixMs: NOW,
      auditEventId: audit(20),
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
      auditEventId: audit(21),
    });
    expect(result.ok).toBe(true);
    expect(socket.frames().map((frame) => frame.type)).toEqual([
      "operation",
      "ack",
    ]);
    expect(fixture.repositoryHarness.snapshot().operations).toHaveLength(1);
  });

  it("19. never ACKs an operation rejected by the sequencer", async () => {
    const fixture = await sequencerFixture();
    const authentication =
      createInMemoryCollaborationAuthenticationProvider([
        {
          credential: { scheme: "bearer", value: "token-a" },
          principal: fixture.owner,
        },
      ]);
    const gateway = createCollaborationRealtimeGateway({
      authentication,
      repository: fixture.repositoryHarness.repository,
      sequencer: fixture.sequencer,
    });
    const socket = peer("peer-a");
    await gateway.open({
      peer: socket.peer,
      credential: { scheme: "bearer", value: "token-a" },
      hello: {
        type: "hello",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        projectId: PROJECT_ID,
        sessionId: SESSION_A,
        lastServerSequence: 0,
      },
      nowUnixMs: NOW,
      auditEventId: audit(20),
    });
    await gateway.receive({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      serializedFrame: serializeCollaborationFrame({
        type: "operation",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        operation: operation({ baseRevision: 99 }),
      }),
      nowUnixMs: NOW + 1,
      auditEventId: audit(21),
    });
    expect(socket.frames().some((frame) => frame.type === "ack")).toBe(false);
    expect(socket.frames().at(-1)?.type).toBe("error");
  });

  it("20. rejects oversized or malformed frames", async () => {
    const policy: CollaborationServerPolicy = {
      maxProjectNameLength: 160,
      maxMembersPerProject: 200,
      maxPendingInvitesPerProject: 100,
      inviteTtlMs: 1_000,
      maxReplayOperations: 20_000,
      maxConnectionsPerAccount: 8,
      maxConnectionsPerProject: 200,
      maxOperationsPerWindow: 240,
      operationRateWindowMs: 60_000,
      maxFrameBytes: 50,
    };
    const fixture = await sequencerFixture({ policy });
    const authentication =
      createInMemoryCollaborationAuthenticationProvider([
        {
          credential: { scheme: "bearer", value: "token-a" },
          principal: fixture.owner,
        },
      ]);
    const gateway = createCollaborationRealtimeGateway({
      authentication,
      repository: fixture.repositoryHarness.repository,
      sequencer: fixture.sequencer,
      policy,
    });
    const socket = peer("peer-a");
    await gateway.open({
      peer: socket.peer,
      credential: { scheme: "bearer", value: "token-a" },
      hello: {
        type: "hello",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        projectId: PROJECT_ID,
        sessionId: SESSION_A,
        lastServerSequence: 0,
      },
      nowUnixMs: NOW,
      auditEventId: audit(20),
    });
    const result = await gateway.receive({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      serializedFrame: JSON.stringify({ oversized: "x".repeat(100) }),
      nowUnixMs: NOW + 1,
      auditEventId: audit(21),
    });
    expect(result.ok).toBe(false);
    expect(socket.frames().at(-1)?.type).toBe("error");
  });

  it("21. enforces operation rate limits per project/account", async () => {
    const policy: CollaborationServerPolicy = {
      maxProjectNameLength: 160,
      maxMembersPerProject: 200,
      maxPendingInvitesPerProject: 100,
      inviteTtlMs: 1_000,
      maxReplayOperations: 20_000,
      maxConnectionsPerAccount: 8,
      maxConnectionsPerProject: 200,
      maxOperationsPerWindow: 1,
      operationRateWindowMs: 60_000,
      maxFrameBytes: 1024 * 1024,
    };
    const fixture = await sequencerFixture({ policy });
    const authentication =
      createInMemoryCollaborationAuthenticationProvider([
        {
          credential: { scheme: "bearer", value: "token-a" },
          principal: fixture.owner,
        },
      ]);
    const gateway = createCollaborationRealtimeGateway({
      authentication,
      repository: fixture.repositoryHarness.repository,
      sequencer: fixture.sequencer,
      policy,
    });
    const socket = peer("peer-a");
    await gateway.open({
      peer: socket.peer,
      credential: { scheme: "bearer", value: "token-a" },
      hello: {
        type: "hello",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        projectId: PROJECT_ID,
        sessionId: SESSION_A,
        lastServerSequence: 0,
      },
      nowUnixMs: NOW,
      auditEventId: audit(20),
    });
    const first = {
      type: "operation",
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      operation: operation(),
    } as const;
    const second = {
      type: "operation",
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      operation: operation({
        sequence: 2,
        vectorClock: { [String(ACTOR_A)]: 2 },
        lamport: 2,
      }),
    } as const;
    await gateway.receive({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      serializedFrame: serializeCollaborationFrame(first),
      nowUnixMs: NOW + 1,
      auditEventId: audit(21),
    });
    const limited = await gateway.receive({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      serializedFrame: serializeCollaborationFrame(second),
      nowUnixMs: NOW + 2,
      auditEventId: audit(22),
    });
    expect(limited.ok).toBe(false);
    if (!limited.ok) expect(limited.error.code).toBe("RATE_LIMITED");
  });

  it("22. broadcasts authenticated ephemeral presence without durability", async () => {
    const fixture = await sequencerFixture({ addEditorB: true });
    const authentication =
      createInMemoryCollaborationAuthenticationProvider([
        {
          credential: { scheme: "bearer", value: "token-a" },
          principal: fixture.owner,
        },
        {
          credential: { scheme: "bearer", value: "token-b" },
          principal: fixture.editorB,
        },
      ]);
    const gateway = createCollaborationRealtimeGateway({
      authentication,
      repository: fixture.repositoryHarness.repository,
      sequencer: fixture.sequencer,
    });
    const socketA = peer("peer-a");
    const socketB = peer("peer-b");
    await gateway.open({
      peer: socketA.peer,
      credential: { scheme: "bearer", value: "token-a" },
      hello: {
        type: "hello",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        projectId: PROJECT_ID,
        sessionId: SESSION_A,
        lastServerSequence: 0,
      },
      nowUnixMs: NOW,
      auditEventId: audit(20),
    });
    await gateway.open({
      peer: socketB.peer,
      credential: { scheme: "bearer", value: "token-b" },
      hello: {
        type: "hello",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        projectId: PROJECT_ID,
        sessionId: SESSION_B,
        lastServerSequence: 0,
      },
      nowUnixMs: NOW,
      auditEventId: audit(21),
    });
    await gateway.receive({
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
          selection: {
            noteIds: [],
            measureIds: [],
            staffIds: [],
          },
          heartbeatAtUnixMs: NOW + 1,
          expiresAtUnixMs: NOW + 10_001,
        },
      }),
      nowUnixMs: NOW + 1,
      auditEventId: audit(22),
    });
    expect(socketB.frames().at(-1)?.type).toBe("presence");
    expect(gateway.presence()).toHaveLength(1);
    expect(JSON.stringify(fixture.repositoryHarness.snapshot())).not.toContain(
      "heartbeatAtUnixMs"
    );
  });

  it("23. rejects presence identity spoofing", async () => {
    const fixture = await sequencerFixture({ addEditorB: true });
    const authentication =
      createInMemoryCollaborationAuthenticationProvider([
        {
          credential: { scheme: "bearer", value: "token-a" },
          principal: fixture.owner,
        },
      ]);
    const gateway = createCollaborationRealtimeGateway({
      authentication,
      repository: fixture.repositoryHarness.repository,
      sequencer: fixture.sequencer,
    });
    const socket = peer("peer-a");
    await gateway.open({
      peer: socket.peer,
      credential: { scheme: "bearer", value: "token-a" },
      hello: {
        type: "hello",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        projectId: PROJECT_ID,
        sessionId: SESSION_A,
        lastServerSequence: 0,
      },
      nowUnixMs: NOW,
      auditEventId: audit(20),
    });
    const spoofed = await gateway.receive({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      serializedFrame: serializeCollaborationFrame({
        type: "presence",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        presence: {
          actorId: ACTOR_B,
          sessionId: SESSION_A,
          displayName: "B",
          color: "#ff6633",
          surface: "fullScore",
          selection: { noteIds: [], measureIds: [], staffIds: [] },
          heartbeatAtUnixMs: NOW + 1,
          expiresAtUnixMs: NOW + 10_001,
        },
      }),
      nowUnixMs: NOW + 1,
      auditEventId: audit(21),
    });
    expect(spoofed.ok).toBe(false);
  });

  it("24. expires presence through explicit scheduler sweep", async () => {
    const fixture = await sequencerFixture();
    const authentication =
      createInMemoryCollaborationAuthenticationProvider([
        {
          credential: { scheme: "bearer", value: "token-a" },
          principal: fixture.owner,
        },
      ]);
    const gateway = createCollaborationRealtimeGateway({
      authentication,
      repository: fixture.repositoryHarness.repository,
      sequencer: fixture.sequencer,
    });
    const socket = peer("peer-a");
    await gateway.open({
      peer: socket.peer,
      credential: { scheme: "bearer", value: "token-a" },
      hello: {
        type: "hello",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        projectId: PROJECT_ID,
        sessionId: SESSION_A,
        lastServerSequence: 0,
      },
      nowUnixMs: NOW,
      auditEventId: audit(20),
    });
    await gateway.receive({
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
          heartbeatAtUnixMs: NOW + 1,
          expiresAtUnixMs: NOW + 10_001,
        },
      }),
      nowUnixMs: NOW + 1,
      auditEventId: audit(21),
    });
    expect(await gateway.sweepExpiredPresence(NOW + 10_001)).toBe(1);
  });

  it("25. closes sessions and removes runtime presence", async () => {
    const fixture = await sequencerFixture();
    const authentication =
      createInMemoryCollaborationAuthenticationProvider([
        {
          credential: { scheme: "bearer", value: "token-a" },
          principal: fixture.owner,
        },
      ]);
    const gateway = createCollaborationRealtimeGateway({
      authentication,
      repository: fixture.repositoryHarness.repository,
      sequencer: fixture.sequencer,
    });
    const socket = peer("peer-a");
    await gateway.open({
      peer: socket.peer,
      credential: { scheme: "bearer", value: "token-a" },
      hello: {
        type: "hello",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        projectId: PROJECT_ID,
        sessionId: SESSION_A,
        lastServerSequence: 0,
      },
      nowUnixMs: NOW,
      auditEventId: audit(20),
    });
    expect(
      await gateway.close({
        projectId: PROJECT_ID,
        sessionId: SESSION_A,
        nowUnixMs: NOW + 1,
        auditEventId: audit(21),
      })
    ).toBe(true);
    expect(gateway.connections()).toHaveLength(0);
    expect(socket.closed.at(-1)?.code).toBe(1000);
  });

  it("26. replaces an older peer that reconnects with the same session", async () => {
    const policy: CollaborationServerPolicy = {
      maxProjectNameLength: 160,
      maxMembersPerProject: 200,
      maxPendingInvitesPerProject: 100,
      inviteTtlMs: 1_000,
      maxReplayOperations: 20_000,
      maxConnectionsPerAccount: 1,
      maxConnectionsPerProject: 1,
      maxOperationsPerWindow: 240,
      operationRateWindowMs: 60_000,
      maxFrameBytes: 1024 * 1024,
    };
    const fixture = await sequencerFixture({ policy });
    const authentication =
      createInMemoryCollaborationAuthenticationProvider([
        {
          credential: { scheme: "bearer", value: "token-a" },
          principal: fixture.owner,
        },
      ]);
    const gateway = createCollaborationRealtimeGateway({
      authentication,
      repository: fixture.repositoryHarness.repository,
      sequencer: fixture.sequencer,
      policy,
    });
    const first = peer("peer-first");
    const second = peer("peer-second");
    const hello = {
      type: "hello",
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      projectId: PROJECT_ID,
      sessionId: asCollaborationSessionId(String(SESSION_A)),
      lastServerSequence: 0,
    } as const;
    await gateway.open({
      peer: first.peer,
      credential: { scheme: "bearer", value: "token-a" },
      hello,
      nowUnixMs: NOW,
      auditEventId: audit(20),
    });
    await gateway.open({
      peer: second.peer,
      credential: { scheme: "bearer", value: "token-a" },
      hello,
      nowUnixMs: NOW + 1,
      auditEventId: audit(21),
    });
    expect(first.closed.at(-1)?.reason).toContain("reconnect");
    expect(gateway.connections()).toHaveLength(1);
  });
});
