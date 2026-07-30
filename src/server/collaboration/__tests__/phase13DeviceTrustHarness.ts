import {
  COLLABORATION_PROTOCOL_VERSION,
  buildCollaborationBootstrapSnapshot,
  serializeCollaborationFrame,
  type CollaborationFrame,
  type CollaborationOperation,
} from "@/lib/collaboration";
import {
  asDeviceKeyId,
  computePayloadFingerprint,
  createCanonicalPayload,
  DeviceKeyState,
  SignedOutbox,
  WebCryptoSigner,
  type DeviceKeyId,
  type SignedClientOperation,
  type SignedOperationEnvelope,
} from "@/lib/collaboration/deviceTrust";
import {
  asCollaborationAccountId,
  asCollaborationAuditEventId,
  asCollaborationAuthSessionId,
  computeDevicePublicKeyFingerprint,
  createAuthoritativeCollaborationSequencer,
  createCollaborationRealtimeGateway,
  createDeviceEnrollmentProofPayload,
  createDeviceTrustRegistryService,
  createDurableCollaborationProject,
  createHeadlessCommandBusCollaborationProjection,
  createInMemoryCollaborationAuthenticationProvider,
  createInMemoryCollaborationDurableRepository,
  createInMemoryDeviceTrustRegistryRepository,
  type AuthenticatedCollaborationPrincipal,
  type CollaborationGatewayPeer,
  type DeviceTrustRegistryRepository,
  type DeviceTrustRegistryService,
  type DurableDeviceKeyRecord,
  type PostgresPool,
  type PostgresPoolClient,
  type PostgresQueryResult,
} from "@/server/collaboration";
import {
  ACTOR_A,
  NOTE_SCOPE_B,
  PROJECT_ID,
  SESSION_A,
  commandBridgeFixture,
  operation,
} from "@/lib/collaboration/__tests__/phase8CollaborationHarness";

export const PHASE13_NOW = 1_848_000_000_000;
export const PHASE13_ACCOUNT = asCollaborationAccountId(
  "phase13-integration-account"
);

export const PHASE13_PRINCIPAL: AuthenticatedCollaborationPrincipal =
  Object.freeze({
    accountId: PHASE13_ACCOUNT,
    actorId: ACTOR_A,
    authSessionId: asCollaborationAuthSessionId("phase13-integration-auth"),
    displayName: "Phase 13 Integration",
    authenticatedAtUnixMs: PHASE13_NOW - 1_000,
    expiresAtUnixMs: PHASE13_NOW + 3_600_000,
  });

export type HarnessDevice = Readonly<{
  keyId: DeviceKeyId;
  pair: CryptoKeyPair;
  signer: WebCryptoSigner;
  record: DurableDeviceKeyRecord;
}>;

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return globalThis
    .btoa(binary)
    .replace(/\+/gu, "-")
    .replace(/\//gu, "_")
    .replace(/=+$/u, "");
}

async function signBytes(privateKey: CryptoKey, bytes: Uint8Array) {
  const signature = await globalThis.crypto.subtle.sign(
    { name: "Ed25519" },
    privateKey,
    toArrayBuffer(bytes)
  );
  return bytesToBase64Url(new Uint8Array(signature));
}

export function phase13Operation(
  sequence = 1,
  overrides: Readonly<Record<string, unknown>> = {}
): CollaborationOperation {
  return operation({
    sequence,
    createdAtUnixMs: PHASE13_NOW + sequence,
    ...overrides,
  } as Parameters<typeof operation>[0]);
}

export function envelopeFor(
  collaborationOperation: CollaborationOperation,
  keyId: DeviceKeyId,
  overrides: Readonly<Record<string, unknown>> = {}
): SignedOperationEnvelope {
  return Object.freeze({
    accountId: String(PHASE13_ACCOUNT),
    actorId: collaborationOperation.actorId,
    deviceKeyId: keyId,
    projectId: collaborationOperation.projectId,
    sessionId: collaborationOperation.sessionId,
    operationId: collaborationOperation.id,
    clientSequence: collaborationOperation.clientSequence,
    payloadFingerprint: collaborationOperation.contentFingerprint,
    signatureVersion: 1,
    createdAt: collaborationOperation.createdAtUnixMs,
    ...overrides,
  }) as SignedOperationEnvelope;
}

export function fakeSignedOperation(
  collaborationOperation: CollaborationOperation,
  keyId: DeviceKeyId,
  signature = "phase13-deterministic-signature",
  overrides: Readonly<Record<string, unknown>> = {}
): SignedClientOperation {
  return Object.freeze({
    envelope: envelopeFor(collaborationOperation, keyId, overrides),
    signature,
  });
}

export async function createPhase13DeviceTrustHarness(input?: {
  repository?: DeviceTrustRegistryRepository;
  principal?: AuthenticatedCollaborationPrincipal;
}) {
  const repository =
    input?.repository ?? createInMemoryDeviceTrustRegistryRepository();
  const principal = input?.principal ?? PHASE13_PRINCIPAL;
  let enrollmentSequence = 0;
  const registry = createDeviceTrustRegistryService({
    repository,
    createEnrollmentId: () => {
      enrollmentSequence += 1;
      return `phase13-enrollment-${String(enrollmentSequence)}` as never;
    },
    createNonce: () =>
      `phase13-nonce-${String(enrollmentSequence).padStart(16, "0")}`,
  });

  async function enrollDevice(
    suffix: string,
    nowUnixMs = PHASE13_NOW
  ): Promise<HarnessDevice> {
    const keyId = asDeviceKeyId(`phase13-device-${suffix}`);
    const pair = (await globalThis.crypto.subtle.generateKey(
      { name: "Ed25519" },
      false,
      ["sign", "verify"]
    )) as CryptoKeyPair;
    const publicKeyJwk = await globalThis.crypto.subtle.exportKey(
      "jwk",
      pair.publicKey
    );
    const signer = new WebCryptoSigner({
      deviceKeyId: keyId,
      privateKey: pair.privateKey,
      publicKey: pair.publicKey,
      publicKeyJwk,
    });
    const challenge = await registry.issueEnrollmentChallenge({
      principal,
      deviceKeyId: keyId,
      nowUnixMs,
    });
    const publicKeyFingerprint =
      await computeDevicePublicKeyFingerprint(publicKeyJwk);
    const proofSignature = await signBytes(
      pair.privateKey,
      createDeviceEnrollmentProofPayload({
        enrollmentId: challenge.enrollmentId,
        accountId: challenge.accountId,
        actorId: challenge.actorId,
        deviceKeyId: challenge.deviceKeyId,
        nonce: challenge.nonce,
        issuedAtUnixMs: challenge.issuedAtUnixMs,
        expiresAtUnixMs: challenge.expiresAtUnixMs,
        publicKeyFingerprint,
      })
    );
    const record = await registry.completeEnrollment({
      principal,
      enrollmentId: challenge.enrollmentId,
      deviceKeyId: keyId,
      publicKeyJwk,
      proofSignature,
      nowUnixMs: nowUnixMs + 1,
    });
    return Object.freeze({ keyId, pair, signer, record });
  }

  async function signOperation(
    device: HarnessDevice,
    collaborationOperation: CollaborationOperation,
    overrides: Readonly<Record<string, unknown>> = {}
  ) {
    return device.signer.signOperation({
      envelope: envelopeFor(collaborationOperation, device.keyId, overrides),
      operation: collaborationOperation,
    });
  }

  return {
    principal,
    repository,
    registry,
    enrollDevice,
    signOperation,
  };
}

function phase13Peer(id: string) {
  const sent: string[] = [];
  const closed: Array<{ code: number; reason: string }> = [];
  const peer: CollaborationGatewayPeer = {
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
    peer,
    sent,
    closed,
    frames: () => sent.map((item) => JSON.parse(item) as CollaborationFrame),
  };
}

export async function createPhase13GatewayHarness(
  registry: DeviceTrustRegistryService
) {
  const repositoryHarness = createInMemoryCollaborationDurableRepository();
  const receipts: unknown[] = [];
  const repository = {
    ...repositoryHarness.repository,
    async commitOperation(
      request: Parameters<
        typeof repositoryHarness.repository.commitOperation
      >[0]
    ) {
      const result =
        await repositoryHarness.repository.commitOperation(request);
      if (result.ok) receipts.push(result.value.integrityReceipt);
      return result;
    },
  };
  const command = commandBridgeFixture();
  const initial = buildCollaborationBootstrapSnapshot({
    projectId: PROJECT_ID,
    state: command.state,
  });
  const created = await createDurableCollaborationProject({
    repository,
    principal: PHASE13_PRINCIPAL,
    projectId: PROJECT_ID,
    name: "Phase 13 Integration",
    initialFingerprint: initial.sourceFingerprint,
    nowUnixMs: PHASE13_NOW,
    auditEventId: asCollaborationAuditEventId("phase13-project"),
  });
  if (!created.ok) throw new Error(created.error.message);
  const projection = createHeadlessCommandBusCollaborationProjection({
    projects: [{ projectId: PROJECT_ID, state: command.state }],
    registry: command.registry,
    contextFor: ({ state }) => ({
      ...command.context,
      currentRevision: state.editRevision,
    }),
  });
  const sequencer = createAuthoritativeCollaborationSequencer({
    repository,
    projection,
  });
  const authentication = createInMemoryCollaborationAuthenticationProvider([
    {
      credential: { scheme: "bearer", value: "phase13-token" },
      principal: PHASE13_PRINCIPAL,
    },
  ]);
  const published: unknown[] = [];
  const fanout = {
    originNodeId: "phase13-node",
    subscribe: () => () => undefined,
    publish: async (event: unknown) => {
      published.push(event);
    },
    health: () => undefined,
    close: async () => undefined,
  } as unknown as NonNullable<
    Parameters<typeof createCollaborationRealtimeGateway>[0]["fanout"]
  >;
  const gateway = createCollaborationRealtimeGateway({
    authentication,
    repository,
    sequencer,
    deviceTrustRegistry: registry,
    fanout,
  });
  const socket = phase13Peer("phase13-peer");
  const opened = await gateway.open({
    peer: socket.peer,
    credential: { scheme: "bearer", value: "phase13-token" },
    hello: {
      type: "hello",
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      lastServerSequence: 0,
    },
    nowUnixMs: PHASE13_NOW,
    auditEventId: asCollaborationAuditEventId("phase13-open"),
  });
  if (!opened.ok) throw new Error(opened.error.message);
  let receiveSequence = 0;

  async function receive(
    collaborationOperation: CollaborationOperation,
    signedOperation?: SignedClientOperation
  ) {
    receiveSequence += 1;
    return gateway.receive({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      serializedFrame: serializeCollaborationFrame({
        type: "operation",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        operation: collaborationOperation,
      }),
      signedOperation,
      nowUnixMs: PHASE13_NOW + 100 + receiveSequence,
      auditEventId: asCollaborationAuditEventId(
        `phase13-receive-${String(receiveSequence)}`
      ),
    });
  }

  return {
    repositoryHarness,
    repository,
    projection,
    sequencer,
    gateway,
    socket,
    published,
    receipts,
    receive,
    reconnect: async () => {
      const replacement = phase13Peer("phase13-reconnected");
      const result = await gateway.open({
        peer: replacement.peer,
        credential: { scheme: "bearer", value: "phase13-token" },
        hello: {
          type: "hello",
          protocolVersion: COLLABORATION_PROTOCOL_VERSION,
          projectId: PROJECT_ID,
          sessionId: SESSION_A,
          lastServerSequence:
            (await repository.getProject(PROJECT_ID))?.lastServerSequence ?? 0,
        },
        nowUnixMs: PHASE13_NOW + 10_000,
        auditEventId: asCollaborationAuditEventId("phase13-reconnect"),
      });
      if (!result.ok) throw new Error(result.error.message);
      return replacement;
    },
  };
}

export function createSeededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

export function deterministicFingerprint(index: number) {
  return computePayloadFingerprint({
    phase: 13,
    index,
    seed: 0x135,
  });
}

export function createOfflineOutbox(capacity: number) {
  return new SignedOutbox(capacity);
}

export type RecordedPostgresQuery = Readonly<{
  sql: string;
  values?: readonly unknown[];
}>;

export type PostgresQueryHandler = (
  sql: string,
  values?: readonly unknown[]
) => PostgresQueryResult | Promise<PostgresQueryResult>;

class HarnessPostgresClient implements PostgresPoolClient {
  readonly queries: RecordedPostgresQuery[] = [];
  released = false;

  constructor(private readonly handler: PostgresQueryHandler) {}

  async query<TRow extends Record<string, unknown>>(
    sql: string,
    values?: readonly unknown[]
  ): Promise<PostgresQueryResult<TRow>> {
    this.queries.push({ sql, values });
    return (await this.handler(sql, values)) as PostgresQueryResult<TRow>;
  }

  release() {
    this.released = true;
  }
}

export class HarnessPostgresPool implements PostgresPool {
  readonly queries: RecordedPostgresQuery[] = [];
  readonly clients: HarnessPostgresClient[] = [];

  constructor(private readonly handler: PostgresQueryHandler) {}

  async query<TRow extends Record<string, unknown>>(
    sql: string,
    values?: readonly unknown[]
  ): Promise<PostgresQueryResult<TRow>> {
    this.queries.push({ sql, values });
    return (await this.handler(sql, values)) as PostgresQueryResult<TRow>;
  }

  async connect(): Promise<PostgresPoolClient> {
    const client = new HarnessPostgresClient(this.handler);
    this.clients.push(client);
    return client;
  }
}

export function emptyPostgresResult(rowCount = 0): PostgresQueryResult {
  return { rows: [], rowCount };
}

export function canonicalEnvelopeBytes(
  signedOperation: SignedClientOperation
) {
  return createCanonicalPayload(signedOperation.envelope);
}

export { DeviceKeyState, NOTE_SCOPE_B, PROJECT_ID, SESSION_A };
