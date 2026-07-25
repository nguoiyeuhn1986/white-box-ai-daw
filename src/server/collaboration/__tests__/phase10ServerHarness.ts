/**
 * Phase 10.10 — Production collaboration server integration harness.
 */

import * as jose from "jose";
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
  createInMemoryCollaborationFanoutRegistry,
  type CollaborationFanoutBus,
} from "@/server/collaboration/fanout";
import {
  COLLABORATION_DEPLOYMENT_ENV_KEYS,
  asCollaborationAccountId,
  asCollaborationAuditEventId,
  asCollaborationAuthSessionId,
  createAuthoritativeCollaborationSequencer,
  createCollaborationHealthController,
  createCollaborationProductionSecurityPolicy,
  createCollaborationRealtimeGateway,
  createCollaborationSessionTicketKeyRing,
  createDurableCollaborationProject,
  createHeadlessCommandBusCollaborationProjection,
  createInMemoryCollaborationAuthenticationProvider,
  createInMemoryCollaborationDurableRepository,
  createInMemoryCollaborationSessionRevocationStore,
  createOidcCollaborationAuthenticationProvider,
  createSessionTicketCollaborationAuthenticationProvider,
  createTestOidcJwks,
  createTestOperationIntegrityService,
  generateSessionTicketKeyPair,
  parseDeploymentConfig,
  type AuthenticatedCollaborationPrincipal,
  type CollaborationAuthenticationProvider,
  type CollaborationDeploymentConfig,
  type CollaborationGatewayPeer,
  type CollaborationHealthController,
  type CollaborationProductionSecurityPolicy,
  type CollaborationServerPolicy,
  type DurableCollaborationAuditEvent,
  type DurableCollaborationMember,
  type OidcSubjectMapper,
  type OperationIntegrityService,
} from "@/server/collaboration";

export const PHASE10_NOW = 1_870_000_000_000;
export const PHASE10_ISSUER = "https://issuer.example.com";
export const PHASE10_AUDIENCE = "collaboration";
export const PHASE10_ALLOWED_ORIGIN = "https://collab.example.test";
export const PHASE10_ACCOUNT_A = asCollaborationAccountId("phase10-gate-account-a");
export const PHASE10_ACCOUNT_B = asCollaborationAccountId("phase10-gate-account-b");

const KEYS = COLLABORATION_DEPLOYMENT_ENV_KEYS;

export function phase10Audit(index: number) {
  return asCollaborationAuditEventId(`phase10-gate-audit-${index}`);
}

export function phase10Principal(
  actor: "a" | "b"
): AuthenticatedCollaborationPrincipal {
  return {
    accountId: actor === "a" ? PHASE10_ACCOUNT_A : PHASE10_ACCOUNT_B,
    actorId: actor === "a" ? ACTOR_A : ACTOR_B,
    authSessionId: asCollaborationAuthSessionId(`phase10-gate-auth-${actor}`),
    displayName: `Phase 10 ${actor.toUpperCase()}`,
    authenticatedAtUnixMs: PHASE10_NOW - 1_000,
    expiresAtUnixMs: PHASE10_NOW + 3_600_000,
  };
}

export function createPhase10GatewayPeer(id: string) {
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

export function phase10ProductionEnv(
  overrides: Record<string, string | undefined> = {}
): Record<string, string | undefined> {
  return {
    [KEYS.NODE_ID]: "node-prod-gate-1",
    [KEYS.ENVIRONMENT]: "production",
    [KEYS.ALLOWED_ORIGINS]: PHASE10_ALLOWED_ORIGIN,
    [KEYS.PUBLIC_WS_URL]: "wss://collab.example.com/ws",
    [KEYS.DATABASE_URL]:
      "postgresql://collab:prod-secret@db.example.com:5432/collab",
    [KEYS.REDIS_URL]: "rediss://redis.example.com:6379",
    [KEYS.OIDC_ISSUER]: PHASE10_ISSUER,
    [KEYS.OIDC_AUDIENCE]: PHASE10_AUDIENCE,
    [KEYS.OPERATION_TIMEOUT_MS]: "45000",
    [KEYS.CONNECTION_TIMEOUT_MS]: "15000",
    [KEYS.MAX_CONNECTIONS]: "2048",
    [KEYS.MAX_ROOMS]: "512",
    [KEYS.MAX_CLIENTS_PER_ROOM]: "64",
    ...overrides,
  };
}

export function phase10DeploymentConfig(): CollaborationDeploymentConfig {
  const parsed = parseDeploymentConfig(phase10ProductionEnv());
  if (!parsed.ok || !parsed.config) {
    throw new Error("phase10 deployment config fixture invalid");
  }
  return parsed.config;
}

function phase10SubjectMapper(
  actor: "a" | "b" = "a"
): OidcSubjectMapper {
  const principal = phase10Principal(actor);
  return ({ subject }) => ({
    ok: true,
    value: {
      accountId: principal.accountId,
      actorId: principal.actorId,
      authSessionId: principal.authSessionId,
      displayName: principal.displayName ?? `Mapped ${subject}`,
    },
  });
}

export async function createPhase10OidcAuthFixture(actor: "a" | "b" = "a") {
  const { privateKey, publicKey } = await jose.generateKeyPair("RS256");
  const { jwks, signToken } = await createTestOidcJwks({
    kid: "phase10-oidc-key",
    privateKey,
    publicKey,
  });
  const provider = createOidcCollaborationAuthenticationProvider({
    issuer: PHASE10_ISSUER,
    audience: PHASE10_AUDIENCE,
    jwks,
    mapSubject: phase10SubjectMapper(actor),
  });
  const token = await signToken({
    subject: `phase10-oidc-${actor}`,
    issuer: PHASE10_ISSUER,
    audience: PHASE10_AUDIENCE,
    issuedAtSeconds: Math.floor(PHASE10_NOW / 1_000),
    expiresInSeconds: 3_600,
    tokenId: `phase10-oidc-token-${actor}`,
  });
  return {
    provider,
    token,
    credential: { scheme: "bearer" as const, value: token },
    principal: phase10Principal(actor),
  };
}

export async function createPhase10SessionAuthFixture(input?: {
  actor?: "a" | "b";
  tokenId?: string;
  withRevocationStore?: boolean;
}) {
  const actor = input?.actor ?? "a";
  const principal = phase10Principal(actor);
  const { privateKey, publicKey } = await generateSessionTicketKeyPair();
  const keyRing = await createCollaborationSessionTicketKeyRing({
    keys: [{ kid: "phase10-ticket-key", state: "active", privateKey, publicKey }],
  });
  const revocationStore = createInMemoryCollaborationSessionRevocationStore();
  const provider = createSessionTicketCollaborationAuthenticationProvider({
    keyRing,
    revocationStore,
  });
  const issued = await keyRing.issueTicket({
    principal,
    nowUnixMs: PHASE10_NOW,
    tokenId: input?.tokenId ?? `phase10-ticket-${actor}`,
    ttlMs: 3_600_000,
  });
  if (!issued.ok) throw new Error(issued.error.message);
  return {
    provider,
    keyRing,
    revocationStore,
    ticket: issued.value,
    credential: { scheme: "session" as const, value: issued.value },
    principal,
  };
}

export type Phase10ServerHarness = Awaited<
  ReturnType<typeof createPhase10ServerHarness>
>;

export async function createPhase10ServerHarness(input: {
  addEditorB?: boolean;
  auth?: "memory" | "oidc" | "session";
  nodeId?: string;
  withFanout?: boolean;
  policy?: CollaborationServerPolicy;
  healthController?: CollaborationHealthController;
} = {}) {
  const integrity: OperationIntegrityService = await createTestOperationIntegrityService(
    "phase10-integrity-key",
    PHASE10_NOW
  );
  const repositoryHarness = createInMemoryCollaborationDurableRepository({
    integrity,
  });
  const command = commandBridgeFixture();
  const initial = buildCollaborationBootstrapSnapshot({
    projectId: PROJECT_ID,
    state: command.state,
  });
  const owner = phase10Principal("a");
  const editor = phase10Principal("b");
  const created = await createDurableCollaborationProject({
    repository: repositoryHarness.repository,
    principal: owner,
    projectId: PROJECT_ID,
    name: "Phase 10 Gate",
    initialFingerprint: initial.sourceFingerprint,
    nowUnixMs: PHASE10_NOW,
    auditEventId: phase10Audit(1),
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
      joinedAtUnixMs: PHASE10_NOW,
      updatedAtUnixMs: PHASE10_NOW,
    };
    const event: DurableCollaborationAuditEvent = {
      id: phase10Audit(2),
      projectId: PROJECT_ID,
      actorAccountId: owner.accountId,
      action: "member.role_changed",
      occurredAtUnixMs: PHASE10_NOW,
      targetId: String(editor.accountId),
      metadata: { bootstrap: true },
    };
    const added = await repositoryHarness.repository.upsertMember({
      member,
      auditEvent: event,
    });
    if (!added.ok) throw new Error(added.error.message);
  }

  const projection = createHeadlessCommandBusCollaborationProjection({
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

  const authMode = input.auth ?? "session";
  let authentication: CollaborationAuthenticationProvider;
  let ownerCredential: { scheme: "bearer" | "session"; value: string };
  let editorCredential: { scheme: "bearer" | "session"; value: string };
  let sessionAuth:
    | Awaited<ReturnType<typeof createPhase10SessionAuthFixture>>
    | undefined;
  let oidcAuth:
    | Awaited<ReturnType<typeof createPhase10OidcAuthFixture>>
    | undefined;

  if (authMode === "oidc") {
    oidcAuth = await createPhase10OidcAuthFixture("a");
    const editorOidc = await createPhase10OidcAuthFixture("b");
    authentication = oidcAuth.provider;
    ownerCredential = oidcAuth.credential;
    editorCredential = editorOidc.credential;
  } else if (authMode === "session") {
    const { privateKey, publicKey } = await generateSessionTicketKeyPair();
    const keyRing = await createCollaborationSessionTicketKeyRing({
      keys: [{ kid: "phase10-ticket-key", state: "active", privateKey, publicKey }],
    });
    const revocationStore = createInMemoryCollaborationSessionRevocationStore();
    authentication = createSessionTicketCollaborationAuthenticationProvider({
      keyRing,
      revocationStore,
    });
    const ownerIssued = await keyRing.issueTicket({
      principal: owner,
      nowUnixMs: PHASE10_NOW,
      tokenId: "phase10-ticket-a",
      ttlMs: 3_600_000,
    });
    const editorIssued = await keyRing.issueTicket({
      principal: editor,
      nowUnixMs: PHASE10_NOW,
      tokenId: "phase10-ticket-b",
      ttlMs: 3_600_000,
    });
    if (!ownerIssued.ok || !editorIssued.ok) {
      throw new Error("failed to issue session tickets");
    }
    ownerCredential = { scheme: "session", value: ownerIssued.value };
    editorCredential = { scheme: "session", value: editorIssued.value };
    sessionAuth = {
      provider: authentication,
      keyRing,
      revocationStore,
      ticket: ownerIssued.value,
      credential: { scheme: "session", value: ownerIssued.value },
      principal: owner,
    };
  } else {
    authentication = createInMemoryCollaborationAuthenticationProvider([
      {
        credential: { scheme: "bearer", value: "phase10-token-a" },
        principal: owner,
      },
      {
        credential: { scheme: "bearer", value: "phase10-token-b" },
        principal: editor,
      },
    ]);
    ownerCredential = { scheme: "bearer", value: "phase10-token-a" };
    editorCredential = { scheme: "bearer", value: "phase10-token-b" };
  }

  const deploymentConfig = phase10DeploymentConfig();
  const health =
    input.healthController ??
    createCollaborationHealthController({
      config: deploymentConfig,
      initialState: "ready",
    });
  const securityPolicy: CollaborationProductionSecurityPolicy =
    createCollaborationProductionSecurityPolicy();
  const fanoutRegistry = input.withFanout
    ? createInMemoryCollaborationFanoutRegistry()
    : undefined;
  const fanout: CollaborationFanoutBus | undefined = fanoutRegistry?.createBus(
    input.nodeId ?? deploymentConfig.nodeId
  );
  const gateway = createCollaborationRealtimeGateway({
    authentication,
    repository: repositoryHarness.repository,
    sequencer,
    policy: input.policy,
    fanout,
    healthController: health,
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
    ownerCredential,
    editorCredential,
    helloA,
    helloB,
    integrity,
    deploymentConfig,
    health,
    securityPolicy,
    fanoutRegistry,
    fanout,
    sessionAuth,
    oidcAuth,
  };
}

export async function createPhase10TwoNodeHarness(input?: {
  auth?: "memory" | "oidc" | "session";
}) {
  const sharedRegistry = createInMemoryCollaborationFanoutRegistry();
  const nodeA = await createPhase10ServerHarness({
    ...input,
    nodeId: "phase10-node-a",
    withFanout: false,
    healthController: createCollaborationHealthController({
      config: phase10DeploymentConfig(),
      initialState: "ready",
    }),
  });
  const nodeB = await createPhase10ServerHarness({
    ...input,
    addEditorB: false,
    nodeId: "phase10-node-b",
    withFanout: false,
    healthController: createCollaborationHealthController({
      config: phase10DeploymentConfig(),
      initialState: "ready",
    }),
  });

  const fanoutA = sharedRegistry.createBus("phase10-node-a");
  const fanoutB = sharedRegistry.createBus("phase10-node-b");
  const gatewayA = createCollaborationRealtimeGateway({
    authentication: nodeA.authentication,
    repository: nodeA.repositoryHarness.repository,
    sequencer: nodeA.sequencer,
    fanout: fanoutA,
    healthController: nodeA.health,
  });
  const gatewayB = createCollaborationRealtimeGateway({
    authentication: nodeA.authentication,
    repository: nodeA.repositoryHarness.repository,
    sequencer: nodeA.sequencer,
    fanout: fanoutB,
    healthController: nodeB.health,
  });

  return {
    ...nodeA,
    sharedRegistry,
    fanoutA,
    fanoutB,
    gatewayA,
    gatewayB,
    nodeBHealth: nodeB.health,
  };
}
