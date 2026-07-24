import {
  COLLABORATION_PROTOCOL_VERSION,
  buildCollaborationBootstrapSnapshot,
  type CollaborationFrame,
  type CollaborationHelloFrame,
} from "@/lib/collaboration";
import {
  ACTOR_A,
  ACTOR_B,
  PROJECT_ID,
  SESSION_A,
  SESSION_B,
  commandBridgeFixture,
} from "@/lib/collaboration/__tests__/phase8CollaborationHarness";
import {
  asCollaborationAccountId,
  asCollaborationAuditEventId,
  asCollaborationAuthSessionId,
  createAuthoritativeCollaborationSequencer,
  createCollaborationRealtimeGateway,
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

export const PHASE9_NOW = 1_820_000_000_000;
export const PHASE9_ACCOUNT_A =
  asCollaborationAccountId("phase9-gate-account-a");
export const PHASE9_ACCOUNT_B =
  asCollaborationAccountId("phase9-gate-account-b");

export function phase9Audit(index: number) {
  return asCollaborationAuditEventId(`phase9-gate-audit-${index}`);
}

export function phase9Principal(
  actor: "a" | "b"
): AuthenticatedCollaborationPrincipal {
  return {
    accountId: actor === "a" ? PHASE9_ACCOUNT_A : PHASE9_ACCOUNT_B,
    actorId: actor === "a" ? ACTOR_A : ACTOR_B,
    authSessionId: asCollaborationAuthSessionId(
      `phase9-gate-auth-${actor}`
    ),
    displayName: `Phase 9 ${actor.toUpperCase()}`,
    authenticatedAtUnixMs: PHASE9_NOW - 1_000,
    expiresAtUnixMs: PHASE9_NOW + 3_600_000,
  };
}

export function createPhase9GatewayPeer(id: string) {
  const serialized: string[] = [];
  const closes: Array<{ code: number; reason: string }> = [];
  let bufferedBytes = 0;
  const peer: CollaborationGatewayPeer = {
    id,
    async send(frame) {
      serialized.push(frame);
    },
    async close(code, reason) {
      closes.push({ code, reason });
    },
    bufferedBytes: () => bufferedBytes,
  };
  return {
    peer,
    serialized,
    closes,
    frames: () =>
      serialized.map((item) => JSON.parse(item) as CollaborationFrame),
    setBufferedBytes(value: number) {
      bufferedBytes = value;
    },
  };
}

export async function createPhase9ServerHarness(input: {
  addEditorB?: boolean;
  policy?: CollaborationServerPolicy;
} = {}) {
  const repositoryHarness =
    createInMemoryCollaborationDurableRepository();
  const command = commandBridgeFixture();
  const initial = buildCollaborationBootstrapSnapshot({
    projectId: PROJECT_ID,
    state: command.state,
  });
  const owner = phase9Principal("a");
  const editor = phase9Principal("b");
  const created = await createDurableCollaborationProject({
    repository: repositoryHarness.repository,
    principal: owner,
    projectId: PROJECT_ID,
    name: "Phase 9 Gate",
    initialFingerprint: initial.sourceFingerprint,
    nowUnixMs: PHASE9_NOW,
    auditEventId: phase9Audit(1),
    policy: input.policy,
  });
  if (!created.ok) throw new Error(created.error.message);

  if (input.addEditorB !== false) {
    const member: DurableCollaborationMember = {
      projectId: PROJECT_ID,
      accountId: editor.accountId,
      actorId: editor.actorId,
      displayName: editor.displayName,
      role: "editor",
      joinedAtUnixMs: PHASE9_NOW,
      updatedAtUnixMs: PHASE9_NOW,
    };
    const event: DurableCollaborationAuditEvent = {
      id: phase9Audit(2),
      projectId: PROJECT_ID,
      actorAccountId: owner.accountId,
      action: "member.role_changed",
      occurredAtUnixMs: PHASE9_NOW,
      targetId: String(editor.accountId),
      metadata: { bootstrap: true },
    };
    const added = await repositoryHarness.repository.upsertMember({
      member,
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
    policy: input.policy,
  });
  const authentication =
    createInMemoryCollaborationAuthenticationProvider([
      {
        credential: { scheme: "bearer", value: "phase9-token-a" },
        principal: owner,
      },
      {
        credential: { scheme: "bearer", value: "phase9-token-b" },
        principal: editor,
      },
    ]);
  const gateway = createCollaborationRealtimeGateway({
    authentication,
    repository: repositoryHarness.repository,
    sequencer,
    policy: input.policy,
  });

  const helloA: CollaborationHelloFrame = {
    type: "hello",
    protocolVersion: COLLABORATION_PROTOCOL_VERSION,
    projectId: PROJECT_ID,
    sessionId: SESSION_A,
    lastServerSequence: 0,
  };
  const helloB: CollaborationHelloFrame = {
    ...helloA,
    sessionId: SESSION_B,
  };
  return {
    repositoryHarness,
    command,
    projection,
    sequencer,
    authentication,
    gateway,
    owner,
    editor,
    helloA,
    helloB,
  };
}
