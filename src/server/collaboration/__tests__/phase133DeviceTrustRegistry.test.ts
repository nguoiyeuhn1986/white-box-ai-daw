/**
 * Phase 13.3 — Server device trust registry gate.
 *
 * Run:
 * npx vitest run src/server/collaboration/__tests__/phase133DeviceTrustRegistry.test.ts
 */

import { describe, expect, it } from "vitest";
import {
  ACTOR_A,
  ACTOR_B,
  operation,
} from "@/lib/collaboration/__tests__/phase8CollaborationHarness";
import {
  asDeviceEnrollmentId,
  asDeviceKeyId,
  createCanonicalPayload,
  DeviceKeyState,
  type DeviceKeyId,
  type SignedClientOperation,
} from "@/lib/collaboration/deviceTrust";
import {
  applyDeviceTrustPostgresMigration,
  asCollaborationAccountId,
  asCollaborationAuthSessionId,
  computeDevicePublicKeyFingerprint,
  createDeviceEnrollmentProofPayload,
  createDeviceTrustRegistryService,
  createInMemoryDeviceTrustRegistryRepository,
  createPostgresDeviceTrustRegistryRepository,
  DEVICE_TRUST_POSTGRES_UP_MIGRATION,
  mapDeviceEnrollmentChallengeRow,
  mapDurableDeviceKeyRow,
  rollbackDeviceTrustPostgresMigration,
  validateDeviceTrustPostgresMigration,
  type AuthenticatedCollaborationPrincipal,
  type DeviceEnrollmentChallenge,
  type DeviceTrustRegistryRepository,
  type DeviceTrustRegistryService,
  type DurableDeviceKeyRecord,
  type PostgresPool,
  type PostgresPoolClient,
  type PostgresQueryResult,
} from "@/server/collaboration";

const NOW = 1_846_000_000_000;
const ACCOUNT = asCollaborationAccountId("phase133-account");
const OTHER_ACCOUNT = asCollaborationAccountId("phase133-other");
const KEY_A = asDeviceKeyId("device-key-a");
const KEY_B = asDeviceKeyId("device-key-b");

const PRINCIPAL: AuthenticatedCollaborationPrincipal = Object.freeze({
  accountId: ACCOUNT,
  actorId: ACTOR_A,
  authSessionId: asCollaborationAuthSessionId("phase133-session"),
  displayName: "Phase 133",
  authenticatedAtUnixMs: NOW - 1_000,
  expiresAtUnixMs: NOW + 3_600_000,
});

const OTHER_PRINCIPAL: AuthenticatedCollaborationPrincipal = Object.freeze({
  accountId: OTHER_ACCOUNT,
  actorId: ACTOR_B,
  authSessionId: asCollaborationAuthSessionId("phase133-other-session"),
  displayName: "Phase 133 Other",
  authenticatedAtUnixMs: NOW - 1_000,
  expiresAtUnixMs: NOW + 3_600_000,
});

type TestKeyPair = Readonly<{
  pair: CryptoKeyPair;
  publicKeyJwk: JsonWebKey;
}>;

async function generateTestKeyPair(): Promise<TestKeyPair> {
  const pair = (await globalThis.crypto.subtle.generateKey(
    { name: "Ed25519" },
    false,
    ["sign", "verify"]
  )) as CryptoKeyPair;
  const publicKeyJwk = await globalThis.crypto.subtle.exportKey(
    "jwk",
    pair.publicKey
  );
  return { pair, publicKeyJwk };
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

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function signPayload(
  privateKey: CryptoKey,
  payload: Uint8Array
): Promise<string> {
  const signature = await globalThis.crypto.subtle.sign(
    { name: "Ed25519" },
    privateKey,
    toArrayBuffer(payload)
  );
  return bytesToBase64Url(new Uint8Array(signature));
}

function tamperBase64Url(value: string): string {
  const base64 = value.replace(/-/gu, "+").replace(/_/gu, "/");
  const binary = globalThis.atob(
    base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")
  );
  const bytes = Uint8Array.from(
    binary,
    (character) => character.charCodeAt(0)
  );
  bytes[0] ^= 0x01;
  return bytesToBase64Url(bytes);
}

function createService(
  repository: DeviceTrustRegistryRepository =
    createInMemoryDeviceTrustRegistryRepository(),
  overrides: Partial<Parameters<typeof createDeviceTrustRegistryService>[0]> =
    {}
): DeviceTrustRegistryService {
  let enrollmentSequence = 0;
  return createDeviceTrustRegistryService({
    repository,
    createEnrollmentId: () => {
      enrollmentSequence += 1;
      return asDeviceEnrollmentId(`enrollment-${enrollmentSequence}`);
    },
    createNonce: () => "phase133-nonce-0123456789abcdef",
    ...overrides,
  });
}

async function proofFor(
  challenge: DeviceEnrollmentChallenge,
  key: TestKeyPair
): Promise<string> {
  const publicKeyFingerprint = await computeDevicePublicKeyFingerprint(
    key.publicKeyJwk
  );
  return signPayload(
    key.pair.privateKey,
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
}

async function enroll(
  service: DeviceTrustRegistryService,
  keyId: DeviceKeyId,
  key: TestKeyPair,
  principal = PRINCIPAL,
  nowUnixMs = NOW
): Promise<DurableDeviceKeyRecord> {
  const challenge = await service.issueEnrollmentChallenge({
    principal,
    deviceKeyId: keyId,
    nowUnixMs,
  });
  return service.completeEnrollment({
    principal,
    enrollmentId: challenge.enrollmentId,
    deviceKeyId: keyId,
    publicKeyJwk: key.publicKeyJwk,
    proofSignature: await proofFor(challenge, key),
    nowUnixMs: nowUnixMs + 1,
  });
}

async function signedOperationFor(
  key: TestKeyPair,
  keyId: DeviceKeyId,
  sequence = 1,
  accountId = String(ACCOUNT)
): Promise<Readonly<{
  signedOperation: SignedClientOperation;
  collaborationOperation: ReturnType<typeof operation>;
}>> {
  const collaborationOperation = operation({
    sequence,
    createdAtUnixMs: NOW + sequence,
  });
  const envelope = Object.freeze({
    accountId,
    actorId: collaborationOperation.actorId,
    deviceKeyId: keyId,
    projectId: collaborationOperation.projectId,
    sessionId: collaborationOperation.sessionId,
    operationId: collaborationOperation.id,
    clientSequence: collaborationOperation.clientSequence,
    payloadFingerprint: collaborationOperation.contentFingerprint,
    signatureVersion: 1 as const,
    createdAt: collaborationOperation.createdAtUnixMs,
  });
  return Object.freeze({
    collaborationOperation,
    signedOperation: Object.freeze({
      envelope,
      signature: await signPayload(
        key.pair.privateKey,
        createCanonicalPayload(envelope)
      ),
    }),
  });
}

type RecordedQuery = Readonly<{
  sql: string;
  values?: readonly unknown[];
}>;

type QueryHandler = (
  sql: string,
  values?: readonly unknown[]
) => PostgresQueryResult | Promise<PostgresQueryResult>;

class FakePostgresClient implements PostgresPoolClient {
  readonly queries: RecordedQuery[] = [];
  released = false;

  constructor(private readonly handler: QueryHandler) {}

  async query<TRow extends Record<string, unknown>>(
    sql: string,
    values?: readonly unknown[]
  ): Promise<PostgresQueryResult<TRow>> {
    this.queries.push({ sql, values });
    return (await this.handler(sql, values)) as PostgresQueryResult<TRow>;
  }

  release(): void {
    this.released = true;
  }
}

class FakePostgresPool implements PostgresPool {
  readonly queries: RecordedQuery[] = [];
  readonly clients: FakePostgresClient[] = [];

  constructor(private readonly handler: QueryHandler) {}

  async query<TRow extends Record<string, unknown>>(
    sql: string,
    values?: readonly unknown[]
  ): Promise<PostgresQueryResult<TRow>> {
    this.queries.push({ sql, values });
    return (await this.handler(sql, values)) as PostgresQueryResult<TRow>;
  }

  async connect(): Promise<PostgresPoolClient> {
    const client = new FakePostgresClient(this.handler);
    this.clients.push(client);
    return client;
  }
}

function emptyResult(rowCount = 0): PostgresQueryResult {
  return { rows: [], rowCount };
}

function challengeRow(
  overrides: Partial<Record<string, unknown>> = {}
): Record<string, unknown> {
  return {
    enrollment_id: "enrollment-db",
    account_id: String(ACCOUNT),
    actor_id: String(ACTOR_A),
    device_key_id: String(KEY_A),
    nonce: "phase133-nonce-0123456789abcdef",
    issued_at_ms: String(NOW),
    expires_at_ms: String(NOW + 300_000),
    consumed_at_ms: null,
    ...overrides,
  };
}

function deviceRow(
  publicKeyJwk: JsonWebKey,
  overrides: Partial<Record<string, unknown>> = {}
): Record<string, unknown> {
  return {
    device_key_id: String(KEY_A),
    enrollment_id: "enrollment-db",
    account_id: String(ACCOUNT),
    actor_id: String(ACTOR_A),
    public_key_jwk: publicKeyJwk,
    public_key_fingerprint: "ed25519-sha256:test",
    state: "active",
    enrolled_at_ms: String(NOW + 1),
    updated_at_ms: String(NOW + 1),
    retired_at_ms: null,
    revoked_at_ms: null,
    lost_at_ms: null,
    revocation_cutoff_client_sequence: null,
    revocation_reason: null,
    ...overrides,
  };
}

describe("Phase 13.3 device trust registry", () => {
  it("1. Issues an immutable challenge bound to principal and device", async () => {
    const service = createService();
    const challenge = await service.issueEnrollmentChallenge({
      principal: PRINCIPAL,
      deviceKeyId: KEY_A,
      nowUnixMs: NOW,
    });
    expect(challenge.accountId).toBe(ACCOUNT);
    expect(challenge.actorId).toBe(ACTOR_A);
    expect(challenge.deviceKeyId).toBe(KEY_A);
    expect(Object.isFrozen(challenge)).toBe(true);
  });

  it("2. Applies deterministic default and requested challenge TTLs", async () => {
    const service = createService();
    const first = await service.issueEnrollmentChallenge({
      principal: PRINCIPAL,
      deviceKeyId: KEY_A,
      nowUnixMs: NOW,
    });
    const second = await service.issueEnrollmentChallenge({
      principal: PRINCIPAL,
      deviceKeyId: KEY_B,
      nowUnixMs: NOW,
      ttlMs: 10_000,
    });
    expect(first.expiresAtUnixMs - first.issuedAtUnixMs).toBe(300_000);
    expect(second.expiresAtUnixMs - second.issuedAtUnixMs).toBe(10_000);
  });

  it("3. Rejects challenge issuance for an expired principal", async () => {
    const service = createService();
    await expect(
      service.issueEnrollmentChallenge({
        principal: { ...PRINCIPAL, expiresAtUnixMs: NOW },
        deviceKeyId: KEY_A,
        nowUnixMs: NOW,
      })
    ).rejects.toMatchObject({ code: "PRINCIPAL_MISMATCH" });
  });

  it("4. Rejects an invalid enrollment challenge TTL", async () => {
    const service = createService();
    await expect(
      service.issueEnrollmentChallenge({
        principal: PRINCIPAL,
        deviceKeyId: KEY_A,
        nowUnixMs: NOW,
        ttlMs: 0,
      })
    ).rejects.toThrow("ttlMs must be a safe integer");
  });

  it("5. Rejects a weak challenge nonce from an injected factory", async () => {
    const service = createService(undefined, {
      createNonce: () => "too-short",
    });
    await expect(
      service.issueEnrollmentChallenge({
        principal: PRINCIPAL,
        deviceKeyId: KEY_A,
        nowUnixMs: NOW,
      })
    ).rejects.toMatchObject({ code: "CHALLENGE_INVALID" });
  });

  it("6. Enrolls a proof-of-possession key in active state", async () => {
    const service = createService();
    const record = await enroll(service, KEY_A, await generateTestKeyPair());
    expect(record.state).toBe(DeviceKeyState.ACTIVE);
    expect(record.accountId).toBe(ACCOUNT);
    expect(record.actorId).toBe(ACTOR_A);
  });

  it("7. Consumes an enrollment challenge exactly once", async () => {
    const service = createService();
    const key = await generateTestKeyPair();
    const challenge = await service.issueEnrollmentChallenge({
      principal: PRINCIPAL,
      deviceKeyId: KEY_A,
      nowUnixMs: NOW,
    });
    const input = {
      principal: PRINCIPAL,
      enrollmentId: challenge.enrollmentId,
      deviceKeyId: KEY_A,
      publicKeyJwk: key.publicKeyJwk,
      proofSignature: await proofFor(challenge, key),
      nowUnixMs: NOW + 1,
    };
    await expect(service.completeEnrollment(input)).resolves.toBeDefined();
    await expect(service.completeEnrollment(input)).rejects.toMatchObject({
      code: "CHALLENGE_CONSUMED",
    });
  });

  it("8. Produces a stable SHA-256 public-key fingerprint", async () => {
    const key = await generateTestKeyPair();
    const first = await computeDevicePublicKeyFingerprint(key.publicKeyJwk);
    const second = await computeDevicePublicKeyFingerprint({
      ...key.publicKeyJwk,
      alg: undefined,
      key_ops: undefined,
    });
    expect(first).toBe(second);
    expect(first).toMatch(/^ed25519-sha256:[A-Za-z0-9_-]{43}$/u);
  });

  it("9. Rejects a malformed public JWK", async () => {
    const service = createService();
    const key = await generateTestKeyPair();
    const challenge = await service.issueEnrollmentChallenge({
      principal: PRINCIPAL,
      deviceKeyId: KEY_A,
      nowUnixMs: NOW,
    });
    await expect(
      service.completeEnrollment({
        principal: PRINCIPAL,
        enrollmentId: challenge.enrollmentId,
        deviceKeyId: KEY_A,
        publicKeyJwk: { ...key.publicKeyJwk, crv: "X25519" },
        proofSignature: await proofFor(challenge, key),
        nowUnixMs: NOW + 1,
      })
    ).rejects.toMatchObject({ code: "PUBLIC_KEY_INVALID" });
  });

  it("10. Rejects public registration containing private key material", async () => {
    const service = createService();
    const key = await generateTestKeyPair();
    const challenge = await service.issueEnrollmentChallenge({
      principal: PRINCIPAL,
      deviceKeyId: KEY_A,
      nowUnixMs: NOW,
    });
    await expect(
      service.completeEnrollment({
        principal: PRINCIPAL,
        enrollmentId: challenge.enrollmentId,
        deviceKeyId: KEY_A,
        publicKeyJwk: { ...key.publicKeyJwk, d: "forbidden-private-value" },
        proofSignature: await proofFor(challenge, key),
        nowUnixMs: NOW + 1,
      })
    ).rejects.toMatchObject({ code: "PUBLIC_KEY_INVALID" });
  });

  it("11. Rejects a tampered enrollment proof signature", async () => {
    const service = createService();
    const key = await generateTestKeyPair();
    const challenge = await service.issueEnrollmentChallenge({
      principal: PRINCIPAL,
      deviceKeyId: KEY_A,
      nowUnixMs: NOW,
    });
    await expect(
      service.completeEnrollment({
        principal: PRINCIPAL,
        enrollmentId: challenge.enrollmentId,
        deviceKeyId: KEY_A,
        publicKeyJwk: key.publicKeyJwk,
        proofSignature: tamperBase64Url(await proofFor(challenge, key)),
        nowUnixMs: NOW + 1,
      })
    ).rejects.toMatchObject({ code: "ENROLLMENT_PROOF_INVALID" });
  });

  it("12. Rejects enrollment by a different authenticated principal", async () => {
    const service = createService();
    const key = await generateTestKeyPair();
    const challenge = await service.issueEnrollmentChallenge({
      principal: PRINCIPAL,
      deviceKeyId: KEY_A,
      nowUnixMs: NOW,
    });
    await expect(
      service.completeEnrollment({
        principal: OTHER_PRINCIPAL,
        enrollmentId: challenge.enrollmentId,
        deviceKeyId: KEY_A,
        publicKeyJwk: key.publicKeyJwk,
        proofSignature: await proofFor(challenge, key),
        nowUnixMs: NOW + 1,
      })
    ).rejects.toMatchObject({ code: "PRINCIPAL_MISMATCH" });
  });

  it("13. Rejects proof completion at the challenge expiry boundary", async () => {
    const service = createService();
    const key = await generateTestKeyPair();
    const challenge = await service.issueEnrollmentChallenge({
      principal: PRINCIPAL,
      deviceKeyId: KEY_A,
      nowUnixMs: NOW,
      ttlMs: 10,
    });
    await expect(
      service.completeEnrollment({
        principal: PRINCIPAL,
        enrollmentId: challenge.enrollmentId,
        deviceKeyId: KEY_A,
        publicKeyJwk: key.publicKeyJwk,
        proofSignature: await proofFor(challenge, key),
        nowUnixMs: NOW + 10,
      })
    ).rejects.toMatchObject({ code: "CHALLENGE_EXPIRED" });
  });

  it("14. Converts an atomic duplicate outcome to DEVICE_KEY_EXISTS", async () => {
    const base = createInMemoryDeviceTrustRegistryRepository();
    const repository: DeviceTrustRegistryRepository = {
      ...base,
      async finalizeEnrollment() {
        return "device-key-exists";
      },
    };
    await expect(
      enroll(createService(repository), KEY_A, await generateTestKeyPair())
    ).rejects.toMatchObject({ code: "DEVICE_KEY_EXISTS" });
  });

  it("15. Returns a defensive immutable device record", async () => {
    const service = createService();
    await enroll(service, KEY_A, await generateTestKeyPair());
    const stored = await service.getDeviceKey(KEY_A);
    expect(Object.isFrozen(stored)).toBe(true);
    expect(Object.isFrozen(stored?.publicKeyJwk)).toBe(true);
  });

  it("16. Lists device keys only for the authenticated principal", async () => {
    const service = createService();
    await enroll(service, KEY_A, await generateTestKeyPair());
    await enroll(
      service,
      KEY_B,
      await generateTestKeyPair(),
      OTHER_PRINCIPAL,
      NOW + 10
    );
    expect(await service.listDeviceKeys(PRINCIPAL)).toHaveLength(1);
    expect(await service.listDeviceKeys(OTHER_PRINCIPAL)).toHaveLength(1);
  });

  it("17. Lists principal keys in stable enrollment order", async () => {
    const service = createService();
    await enroll(service, KEY_B, await generateTestKeyPair(), PRINCIPAL, NOW);
    await enroll(
      service,
      KEY_A,
      await generateTestKeyPair(),
      PRINCIPAL,
      NOW + 10
    );
    const records = await service.listDeviceKeys(PRINCIPAL);
    expect(records.map((record) => record.deviceKeyId)).toEqual([
      KEY_B,
      KEY_A,
    ]);
  });

  it("18. Rejects re-enrollment of an existing device key", async () => {
    const service = createService();
    await enroll(service, KEY_A, await generateTestKeyPair());
    await expect(
      enroll(service, KEY_A, await generateTestKeyPair(), PRINCIPAL, NOW + 10)
    ).rejects.toMatchObject({ code: "DEVICE_KEY_EXISTS" });
  });

  it("19. Returns undefined for an unknown device key", async () => {
    expect(await createService().getDeviceKey(KEY_A)).toBeUndefined();
  });

  it("20. Does not retain mutations to the caller public JWK", async () => {
    const service = createService();
    const key = await generateTestKeyPair();
    const expectedX = key.publicKeyJwk.x;
    await enroll(service, KEY_A, key);
    key.publicKeyJwk.x = "caller-mutated-value";
    expect((await service.getDeviceKey(KEY_A))?.publicKeyJwk.x).toBe(expectedX);
  });

  it("21. Transitions active keys to retiring with a timestamp", async () => {
    const service = createService();
    await enroll(service, KEY_A, await generateTestKeyPair());
    const record = await service.transitionDeviceKey({
      principal: PRINCIPAL,
      deviceKeyId: KEY_A,
      nextState: DeviceKeyState.RETIRING,
      nowUnixMs: NOW + 100,
    });
    expect(record.state).toBe(DeviceKeyState.RETIRING);
    expect(record.retiredAtUnixMs).toBe(NOW + 100);
  });

  it("22. Revokes an active key with sequence cutoff and reason", async () => {
    const service = createService();
    await enroll(service, KEY_A, await generateTestKeyPair());
    const record = await service.transitionDeviceKey({
      principal: PRINCIPAL,
      deviceKeyId: KEY_A,
      nextState: DeviceKeyState.REVOKED,
      nowUnixMs: NOW + 100,
      revocationCutoffClientSequence: 12,
      reason: " user requested ",
    });
    expect(record.revocationCutoffClientSequence).toBe(12);
    expect(record.revocationReason).toBe("user requested");
  });

  it("23. Marks a retiring key lost with an explicit cutoff", async () => {
    const service = createService();
    await enroll(service, KEY_A, await generateTestKeyPair());
    await service.transitionDeviceKey({
      principal: PRINCIPAL,
      deviceKeyId: KEY_A,
      nextState: DeviceKeyState.RETIRING,
      nowUnixMs: NOW + 50,
    });
    const record = await service.transitionDeviceKey({
      principal: PRINCIPAL,
      deviceKeyId: KEY_A,
      nextState: DeviceKeyState.LOST,
      nowUnixMs: NOW + 100,
      revocationCutoffClientSequence: 4,
    });
    expect(record.state).toBe(DeviceKeyState.LOST);
    expect(record.lostAtUnixMs).toBe(NOW + 100);
  });

  it("24. Rejects transitions from a terminal device state", async () => {
    const service = createService();
    await enroll(service, KEY_A, await generateTestKeyPair());
    await service.transitionDeviceKey({
      principal: PRINCIPAL,
      deviceKeyId: KEY_A,
      nextState: DeviceKeyState.REVOKED,
      nowUnixMs: NOW + 50,
      revocationCutoffClientSequence: 1,
    });
    await expect(
      service.transitionDeviceKey({
        principal: PRINCIPAL,
        deviceKeyId: KEY_A,
        nextState: DeviceKeyState.LOST,
        nowUnixMs: NOW + 100,
        revocationCutoffClientSequence: 1,
      })
    ).rejects.toMatchObject({ code: "DEVICE_KEY_STATE_INVALID" });
  });

  it("25. Requires a cutoff for revoked and lost states", async () => {
    const service = createService();
    await enroll(service, KEY_A, await generateTestKeyPair());
    await expect(
      service.transitionDeviceKey({
        principal: PRINCIPAL,
        deviceKeyId: KEY_A,
        nextState: DeviceKeyState.REVOKED,
        nowUnixMs: NOW + 100,
      })
    ).rejects.toMatchObject({ code: "DEVICE_KEY_STATE_INVALID" });
  });

  it("26. Rejects lifecycle changes by another principal", async () => {
    const service = createService();
    await enroll(service, KEY_A, await generateTestKeyPair());
    await expect(
      service.transitionDeviceKey({
        principal: OTHER_PRINCIPAL,
        deviceKeyId: KEY_A,
        nextState: DeviceKeyState.RETIRING,
        nowUnixMs: NOW + 100,
      })
    ).rejects.toMatchObject({ code: "PRINCIPAL_MISMATCH" });
  });

  it("27. Verifies an active registered device signature", async () => {
    const service = createService();
    const key = await generateTestKeyPair();
    await enroll(service, KEY_A, key);
    const signed = await signedOperationFor(key, KEY_A);
    await expect(
      service.verifyOperation({
        signedOperation: signed.signedOperation,
        operation: signed.collaborationOperation,
      })
    ).resolves.toMatchObject({ ok: true, code: "VERIFIED" });
  });

  it("28. Verifies queued signatures while a key is retiring", async () => {
    const service = createService();
    const key = await generateTestKeyPair();
    await enroll(service, KEY_A, key);
    const signed = await signedOperationFor(key, KEY_A);
    await service.transitionDeviceKey({
      principal: PRINCIPAL,
      deviceKeyId: KEY_A,
      nextState: DeviceKeyState.RETIRING,
      nowUnixMs: NOW + 100,
    });
    expect(
      await service.verifyOperation({
        signedOperation: signed.signedOperation,
        operation: signed.collaborationOperation,
      })
    ).toMatchObject({ ok: true });
  });

  it("29. Rejects a tampered operation signature", async () => {
    const service = createService();
    const key = await generateTestKeyPair();
    await enroll(service, KEY_A, key);
    const signed = await signedOperationFor(key, KEY_A);
    const result = await service.verifyOperation({
      signedOperation: {
        ...signed.signedOperation,
        signature: tamperBase64Url(signed.signedOperation.signature),
      },
      operation: signed.collaborationOperation,
    });
    expect(result).toMatchObject({ ok: false, code: "SIGNATURE_INVALID" });
  });

  it("30. Rejects envelope and operation divergence before crypto", async () => {
    const service = createService();
    const key = await generateTestKeyPair();
    await enroll(service, KEY_A, key);
    const signed = await signedOperationFor(key, KEY_A, 1);
    const result = await service.verifyOperation({
      signedOperation: signed.signedOperation,
      operation: operation({ sequence: 2, createdAtUnixMs: NOW + 2 }),
    });
    expect(result).toMatchObject({ ok: false, code: "ENVELOPE_INVALID" });
  });

  it("31. Rejects signatures from an unknown device key", async () => {
    const service = createService();
    const key = await generateTestKeyPair();
    const signed = await signedOperationFor(key, KEY_A);
    expect(
      await service.verifyOperation({
        signedOperation: signed.signedOperation,
        operation: signed.collaborationOperation,
      })
    ).toMatchObject({ ok: false, code: "DEVICE_KEY_UNKNOWN" });
  });

  it("32. Rejects an account binding that differs from the registry", async () => {
    const service = createService();
    const key = await generateTestKeyPair();
    await enroll(service, KEY_A, key);
    const signed = await signedOperationFor(
      key,
      KEY_A,
      1,
      String(OTHER_ACCOUNT)
    );
    expect(
      await service.verifyOperation({
        signedOperation: signed.signedOperation,
        operation: signed.collaborationOperation,
      })
    ).toMatchObject({ ok: false, code: "DEVICE_BINDING_MISMATCH" });
  });

  it("33. Accepts a historical signature exactly at revocation cutoff", async () => {
    const service = createService();
    const key = await generateTestKeyPair();
    await enroll(service, KEY_A, key);
    const signed = await signedOperationFor(key, KEY_A, 5);
    await service.transitionDeviceKey({
      principal: PRINCIPAL,
      deviceKeyId: KEY_A,
      nextState: DeviceKeyState.REVOKED,
      nowUnixMs: NOW + 100,
      revocationCutoffClientSequence: 5,
    });
    expect(
      await service.verifyOperation({
        signedOperation: signed.signedOperation,
        operation: signed.collaborationOperation,
      })
    ).toMatchObject({ ok: true, code: "VERIFIED" });
  });

  it("34. Rejects a post-cutoff operation from a lost device", async () => {
    const service = createService();
    const key = await generateTestKeyPair();
    await enroll(service, KEY_A, key);
    const signed = await signedOperationFor(key, KEY_A, 6);
    await service.transitionDeviceKey({
      principal: PRINCIPAL,
      deviceKeyId: KEY_A,
      nextState: DeviceKeyState.LOST,
      nowUnixMs: NOW + 100,
      revocationCutoffClientSequence: 5,
    });
    expect(
      await service.verifyOperation({
        signedOperation: signed.signedOperation,
        operation: signed.collaborationOperation,
      })
    ).toMatchObject({ ok: false, code: "DEVICE_KEY_LOST" });
  });

  it("35. Defines a public-only device trust PostgreSQL schema", () => {
    expect(validateDeviceTrustPostgresMigration()).toEqual([]);
    expect(DEVICE_TRUST_POSTGRES_UP_MIGRATION).toContain(
      "collaboration_device_keys"
    );
    expect(DEVICE_TRUST_POSTGRES_UP_MIGRATION).not.toMatch(
      /private_key|password|auth_token/u
    );
  });

  it("36. Applies and rolls back the device trust migration", async () => {
    const pool = new FakePostgresPool(() => emptyResult());
    const applied = await applyDeviceTrustPostgresMigration(pool);
    expect(applied.schemaVersion).toBe(1);
    expect(applied.appliedStatements).toHaveLength(4);
    const rolledBack = await rollbackDeviceTrustPostgresMigration(pool);
    expect(rolledBack.schemaVersion).toBe(0);
    expect(rolledBack.appliedStatements).toHaveLength(2);
  });

  it("37. Maps PostgreSQL enrollment challenge bigint fields", () => {
    const mapped = mapDeviceEnrollmentChallengeRow(
      challengeRow({ consumed_at_ms: String(NOW + 2) }) as never
    );
    expect(mapped.enrollmentId).toBe("enrollment-db");
    expect(mapped.consumedAtUnixMs).toBe(NOW + 2);
    expect(Object.isFrozen(mapped)).toBe(true);
  });

  it("38. Maps PostgreSQL device key lifecycle fields", async () => {
    const key = await generateTestKeyPair();
    const mapped = mapDurableDeviceKeyRow(
      deviceRow(key.publicKeyJwk, {
        state: "revoked",
        revoked_at_ms: String(NOW + 10),
        revocation_cutoff_client_sequence: "42",
        revocation_reason: "compromised",
      }) as never
    );
    expect(mapped.state).toBe(DeviceKeyState.REVOKED);
    expect(mapped.revocationCutoffClientSequence).toBe(42);
    expect(mapped.publicKeyJwk.d).toBeUndefined();
  });

  it("39. Uses parameterized PostgreSQL challenge and list queries", async () => {
    const key = await generateTestKeyPair();
    const handler: QueryHandler = (sql) => {
      if (sql.includes("WHERE enrollment_id = $1")) {
        return { rows: [challengeRow()], rowCount: 1 };
      }
      if (sql.includes("ORDER BY enrolled_at_ms")) {
        return { rows: [deviceRow(key.publicKeyJwk)], rowCount: 1 };
      }
      return emptyResult(1);
    };
    const pool = new FakePostgresPool(handler);
    const repository = createPostgresDeviceTrustRegistryRepository(pool);
    const challenge = mapDeviceEnrollmentChallengeRow(challengeRow() as never);
    await repository.createChallenge(challenge);
    await repository.getChallenge(challenge.enrollmentId);
    const listed = await repository.listDeviceKeys(ACCOUNT, ACTOR_A);
    expect(listed).toHaveLength(1);
    expect(pool.queries[0]?.sql).toContain("VALUES ($1, $2, $3");
    expect(pool.queries[0]?.values?.[0]).toBe(challenge.enrollmentId);
    expect(pool.queries[1]?.values).toEqual([challenge.enrollmentId]);
    expect(pool.queries[2]?.values).toEqual([ACCOUNT, ACTOR_A]);
  });

  it("40. Finalizes enrollment transactionally and updates state with CAS", async () => {
    const key = await generateTestKeyPair();
    const challenge = mapDeviceEnrollmentChallengeRow(challengeRow() as never);
    const record = mapDurableDeviceKeyRow(
      deviceRow(key.publicKeyJwk) as never
    );
    const handler: QueryHandler = (sql) => {
      if (sql === "BEGIN" || sql === "COMMIT") return emptyResult();
      if (sql.includes("FOR UPDATE")) {
        return { rows: [challengeRow()], rowCount: 1 };
      }
      if (
        sql.includes("FROM collaboration_device_keys") &&
        sql.includes("WHERE device_key_id = $1")
      ) {
        return emptyResult();
      }
      if (sql.includes("UPDATE collaboration_device_enrollment_challenges")) {
        return emptyResult(1);
      }
      if (sql.includes("UPDATE collaboration_device_keys")) {
        return emptyResult(1);
      }
      return emptyResult(1);
    };
    const pool = new FakePostgresPool(handler);
    const repository = createPostgresDeviceTrustRegistryRepository(pool);
    await expect(
      repository.finalizeEnrollment({
        challenge,
        record,
        consumedAtUnixMs: NOW + 1,
      })
    ).resolves.toBe("created");
    await expect(
      repository.updateDeviceKey(DeviceKeyState.ACTIVE, {
        ...record,
        state: DeviceKeyState.RETIRING,
        retiredAtUnixMs: NOW + 2,
        updatedAtUnixMs: NOW + 2,
      })
    ).resolves.toBe("updated");
    expect(pool.clients[0]?.queries.map((query) => query.sql)).toEqual(
      expect.arrayContaining([
        "BEGIN",
        expect.stringContaining("FOR UPDATE"),
        expect.stringContaining("INSERT INTO collaboration_device_keys"),
        expect.stringContaining(
          "UPDATE collaboration_device_enrollment_challenges"
        ),
        "COMMIT",
      ])
    );
    expect(pool.clients[0]?.released).toBe(true);
    expect(pool.queries.at(-1)?.values?.at(-1)).toBe(DeviceKeyState.ACTIVE);
  });
});
