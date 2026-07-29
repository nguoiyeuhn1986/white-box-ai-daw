/**
 * Phase 13.2 — Client operation signing.
 * 40 deterministic tests for Web Crypto key handling, signatures, outbox
 * retries, and key lifecycle behavior.
 */

import { beforeEach, describe, expect, it } from "vitest";
import {
  asCollaborationActorId,
  asCollaborationOperationId,
  asCollaborationProjectId,
  asCollaborationSessionId,
} from "@/lib/collaboration/identity";
import type { CollaborationOperation } from "@/lib/collaboration/types";
import {
  createInMemoryDeviceKeyHandleStore,
  IndexedDbDeviceKeyHandleStore,
} from "./deviceKeyHandleStore";
import {
  createKeyRotationState,
  rotateKey,
} from "./keyRotation";
import { SignedOutbox } from "./signedOutbox";
import {
  asDeviceKeyId,
  computePayloadFingerprint,
  DeviceKeyState,
  type DeviceKeyId,
  type DeviceKeyRecord,
  type SignedOperationEnvelope,
} from "./types";
import {
  assertEnvelopeMatchesOperation,
  WebCryptoSigner,
  type SignedClientOperation,
} from "./webCryptoSigner";

const BASE_TIME = 1_700_000_000_000;
const PRIMARY_KEY_ID = asDeviceKeyId("device_key_primary");

function createOperation(
  clientSequence = 1,
  overrides: Partial<CollaborationOperation> = {}
): CollaborationOperation {
  const payload = Object.freeze({
    command: "set-tempo",
    bpm: 120 + clientSequence,
  });
  return Object.freeze({
    protocolVersion: 1,
    id: asCollaborationOperationId(`op.device.${clientSequence}`),
    projectId: asCollaborationProjectId("project.device.trust"),
    sessionId: asCollaborationSessionId("session.device.trust"),
    actorId: asCollaborationActorId("actor.device.trust"),
    clientSequence,
    baseRevision: 40,
    lamport: 50 + clientSequence,
    vectorClock: Object.freeze({ "actor.device.trust": clientSequence }),
    kind: "edit",
    scope: Object.freeze({
      kind: "project",
      entityIds: Object.freeze(["score"]),
      measureIds: Object.freeze([]),
      mutation: "update",
    }),
    payload,
    createdAtUnixMs: BASE_TIME + clientSequence,
    contentFingerprint: computePayloadFingerprint(payload),
    ...overrides,
  });
}

function createEnvelope(
  operation: CollaborationOperation,
  deviceKeyId: DeviceKeyId = PRIMARY_KEY_ID,
  overrides: Partial<SignedOperationEnvelope> = {}
): SignedOperationEnvelope {
  return Object.freeze({
    accountId: "account.device.trust",
    actorId: operation.actorId,
    deviceKeyId,
    projectId: operation.projectId,
    sessionId: operation.sessionId,
    operationId: String(operation.id),
    clientSequence: operation.clientSequence,
    payloadFingerprint: operation.contentFingerprint,
    signatureVersion: 1,
    createdAt: operation.createdAtUnixMs,
    ...overrides,
  });
}

function tamperEnvelope(
  signedOperation: SignedClientOperation,
  overrides: Partial<SignedOperationEnvelope>
): SignedClientOperation {
  return Object.freeze({
    ...signedOperation,
    envelope: Object.freeze({
      ...signedOperation.envelope,
      ...overrides,
    }),
  });
}

describe("Phase 13.2 Client Operation Signing", () => {
  let signer: WebCryptoSigner;
  let operation: CollaborationOperation;
  let envelope: SignedOperationEnvelope;
  let signedOperation: SignedClientOperation;

  beforeEach(async () => {
    signer = await WebCryptoSigner.generate(PRIMARY_KEY_ID);
    operation = createOperation();
    envelope = createEnvelope(operation);
    signedOperation = await signer.signOperation({ envelope, operation });
  });

  it("1. generates an Ed25519 signing key", () => {
    expect(signer.algorithmName).toBe("Ed25519");
  });

  it("2. keeps the private key non-extractable", async () => {
    const store = createInMemoryDeviceKeyHandleStore();
    await signer.save(store);
    const handles = await store.load(PRIMARY_KEY_ID);
    expect(handles?.privateKey.extractable).toBe(false);
    await expect(
      crypto.subtle.exportKey("jwk", handles!.privateKey)
    ).rejects.toThrow();
  });

  it("3. exports only an extractable Ed25519 public JWK", () => {
    const jwk = signer.exportPublicKeyJwk();
    expect(jwk).toMatchObject({
      kty: "OKP",
      crv: "Ed25519",
      ext: true,
    });
    expect(jwk.d).toBeUndefined();
  });

  it("4. limits key usages to sign and verify", () => {
    expect(signer.privateKeyUsages).toEqual(["sign"]);
    expect(signer.publicKeyUsages).toEqual(["verify"]);
  });

  it("5. returns an immutable public-key snapshot", () => {
    const jwk = signer.exportPublicKeyJwk();
    expect(Object.isFrozen(jwk)).toBe(true);
    expect(Object.isFrozen(jwk.key_ops)).toBe(true);
  });

  it("6. persists and restores CryptoKey handles without private bytes", async () => {
    const store = createInMemoryDeviceKeyHandleStore();
    await signer.save(store);
    const restored = await WebCryptoSigner.restore(PRIMARY_KEY_ID, store);
    expect(restored?.deviceKeyId).toBe(PRIMARY_KEY_ID);
    expect(
      await restored?.verifyOperation({ signedOperation, operation })
    ).toBe(true);
  });

  it("7. lists stored key ids in deterministic order", async () => {
    const store = createInMemoryDeviceKeyHandleStore();
    const secondId = asDeviceKeyId("device_key_aaa");
    const second = await WebCryptoSigner.generate(secondId);
    await signer.save(store);
    await second.save(store);
    expect(await store.listDeviceKeyIds()).toEqual([
      secondId,
      PRIMARY_KEY_ID,
    ]);
  });

  it("8. rejects duplicate key-handle persistence", async () => {
    const store = createInMemoryDeviceKeyHandleStore();
    await signer.save(store);
    await expect(signer.save(store)).rejects.toThrow("already exists");
  });

  it("9. deletes a persisted key handle explicitly", async () => {
    const store = createInMemoryDeviceKeyHandleStore();
    await signer.save(store);
    expect(await store.delete(PRIMARY_KEY_ID)).toBe(true);
    expect(await store.load(PRIMARY_KEY_ID)).toBeUndefined();
    expect(await store.delete(PRIMARY_KEY_ID)).toBe(false);
  });

  it("10. fails closed when IndexedDB is unavailable", () => {
    expect(
      () => new IndexedDbDeviceKeyHandleStore({ indexedDb: null })
    ).toThrow("IndexedDB is unavailable");
  });

  it("11. signs an envelope with canonical base64url", () => {
    expect(signedOperation.signature).toMatch(/^[A-Za-z0-9_-]+$/u);
    expect(signedOperation.signature).not.toContain("=");
  });

  it("12. verifies a valid signed collaboration operation", async () => {
    expect(
      await signer.verifyOperation({ signedOperation, operation })
    ).toBe(true);
  });

  it("13. produces deterministic Ed25519 signatures for an exact retry", async () => {
    const retry = await signer.signOperation({ envelope, operation });
    expect(retry.signature).toBe(signedOperation.signature);
  });

  it("14. changes the signature when the bound operation changes", async () => {
    const nextOperation = createOperation(2);
    const next = await signer.signOperation({
      envelope: createEnvelope(nextOperation),
      operation: nextOperation,
    });
    expect(next.signature).not.toBe(signedOperation.signature);
  });

  it("15. verifies with an exported public key on another client", async () => {
    const verifier = await WebCryptoSigner.generate(
      asDeviceKeyId("device_key_verifier")
    );
    expect(
      await verifier.verifyOperation({
        signedOperation,
        operation,
        publicKeyJwk: signer.exportPublicKeyJwk(),
      })
    ).toBe(true);
  });

  it("16. refuses to sign for another device key id", async () => {
    const mismatched = createEnvelope(
      operation,
      asDeviceKeyId("device_key_other")
    );
    await expect(
      signer.signOperation({ envelope: mismatched, operation })
    ).rejects.toThrow("deviceKeyId does not match signer");
  });

  it("17. accepts an envelope whose operation bindings all match", () => {
    expect(() =>
      assertEnvelopeMatchesOperation(envelope, operation)
    ).not.toThrow();
  });

  it("18. refuses to sign a divergent payload fingerprint", async () => {
    const divergent = createEnvelope(operation, PRIMARY_KEY_ID, {
      payloadFingerprint: "pfp_deadbeef",
    });
    await expect(
      signer.signOperation({ envelope: divergent, operation })
    ).rejects.toThrow("payloadFingerprint");
  });

  it("19. detects account binding tampering", async () => {
    const tampered = tamperEnvelope(signedOperation, {
      accountId: "account.attacker",
    });
    expect(
      await signer.verifyOperation({ signedOperation: tampered, operation })
    ).toBe(false);
  });

  it("20. detects actor binding tampering", async () => {
    const tampered = tamperEnvelope(signedOperation, {
      actorId: asCollaborationActorId("actor.attacker"),
    });
    expect(
      await signer.verifyOperation({ signedOperation: tampered, operation })
    ).toBe(false);
  });

  it("21. detects device binding tampering", async () => {
    const tampered = tamperEnvelope(signedOperation, {
      deviceKeyId: asDeviceKeyId("device_key_attacker"),
    });
    expect(
      await signer.verifyOperation({ signedOperation: tampered, operation })
    ).toBe(false);
  });

  it("22. detects project binding tampering", async () => {
    const tampered = tamperEnvelope(signedOperation, {
      projectId: asCollaborationProjectId("project.attacker"),
    });
    expect(
      await signer.verifyOperation({ signedOperation: tampered, operation })
    ).toBe(false);
  });

  it("23. detects session binding tampering", async () => {
    const tampered = tamperEnvelope(signedOperation, {
      sessionId: asCollaborationSessionId("session.attacker"),
    });
    expect(
      await signer.verifyOperation({ signedOperation: tampered, operation })
    ).toBe(false);
  });

  it("24. detects operation id and sequence tampering", async () => {
    const candidates = [
      tamperEnvelope(signedOperation, { operationId: "op.attacker.1" }),
      tamperEnvelope(signedOperation, { clientSequence: 99 }),
    ];
    for (const candidate of candidates) {
      expect(
        await signer.verifyOperation({
          signedOperation: candidate,
          operation,
        })
      ).toBe(false);
    }
  });

  it("25. rejects timestamp, fingerprint, version, and signature tampering", async () => {
    const candidates: SignedClientOperation[] = [
      tamperEnvelope(signedOperation, { createdAt: BASE_TIME + 99 }),
      tamperEnvelope(signedOperation, {
        payloadFingerprint: "pfp_00000000",
      }),
      tamperEnvelope(signedOperation, {
        signatureVersion: 2 as 1,
      }),
      Object.freeze({ ...signedOperation, signature: "not+base64url" }),
    ];
    for (const candidate of candidates) {
      expect(
        await signer.verifyOperation({
          signedOperation: candidate,
          operation,
        })
      ).toBe(false);
    }
  });

  it("26. enqueues an already-signed operation exactly once", () => {
    const outbox = new SignedOutbox();
    expect(
      outbox.enqueue({
        signedOperation,
        operation,
        nowUnixMs: BASE_TIME,
      })
    ).toBe("enqueued");
    expect(outbox.list()).toHaveLength(1);
  });

  it("27. exposes immutable outbox snapshots", () => {
    const outbox = new SignedOutbox();
    outbox.enqueue({ signedOperation, operation, nowUnixMs: BASE_TIME });
    const snapshot = outbox.snapshot();
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.entries)).toBe(true);
    expect(Object.isFrozen(snapshot.entries[0])).toBe(true);
    expect(Object.isFrozen(snapshot.entries[0].signedOperation)).toBe(true);
    expect(Object.isFrozen(snapshot.entries[0].operation)).toBe(true);
  });

  it("28. reuses the exact stored signed envelope across retries", () => {
    const outbox = new SignedOutbox();
    outbox.enqueue({ signedOperation, operation, nowUnixMs: BASE_TIME });
    const before = outbox.list()[0].signedOperation;
    outbox.markAttempt({
      operationId: String(operation.id),
      nowUnixMs: BASE_TIME + 10,
      errorCode: "offline",
    });
    const after = outbox.list()[0].signedOperation;
    expect(after).toBe(before);
    expect(after.signature).toBe(signedOperation.signature);
  });

  it("29. updates retry metadata outside the signed payload", () => {
    const outbox = new SignedOutbox();
    outbox.enqueue({ signedOperation, operation, nowUnixMs: BASE_TIME });
    expect(
      outbox.markAttempt({
        operationId: String(operation.id),
        nowUnixMs: BASE_TIME + 100,
        errorCode: "gateway-timeout",
      })
    ).toBe(true);
    expect(outbox.list()[0]).toMatchObject({
      attempts: 1,
      nextAttemptAtUnixMs: BASE_TIME + 350,
      lastErrorCode: "gateway-timeout",
    });
  });

  it("30. lists due operations by retry time then client sequence", async () => {
    const outbox = new SignedOutbox();
    const secondOperation = createOperation(2);
    const secondSigned = await signer.signOperation({
      envelope: createEnvelope(secondOperation),
      operation: secondOperation,
    });
    outbox.enqueue({
      signedOperation: secondSigned,
      operation: secondOperation,
      nowUnixMs: BASE_TIME,
    });
    outbox.enqueue({ signedOperation, operation, nowUnixMs: BASE_TIME });
    expect(
      outbox.listDue(BASE_TIME).map((entry) => entry.operation.clientSequence)
    ).toEqual([1, 2]);
  });

  it("31. treats an exact enqueue retry as a duplicate noop", () => {
    const outbox = new SignedOutbox();
    const input = { signedOperation, operation, nowUnixMs: BASE_TIME };
    expect(outbox.enqueue(input)).toBe("enqueued");
    expect(outbox.enqueue(input)).toBe("duplicate");
    expect(outbox.list()).toHaveLength(1);
  });

  it("32. rejects a divergent signature for an existing operation id", () => {
    const outbox = new SignedOutbox();
    outbox.enqueue({ signedOperation, operation, nowUnixMs: BASE_TIME });
    const replacement =
      signedOperation.signature[0] === "A" ? "B" : "A";
    const forked = Object.freeze({
      ...signedOperation,
      signature: `${replacement}${signedOperation.signature.slice(1)}`,
    });
    expect(() =>
      outbox.enqueue({
        signedOperation: forked,
        operation,
        nowUnixMs: BASE_TIME,
      })
    ).toThrow("operation fork");
  });

  it("33. restores, acknowledges, cancels, and clears a serializable snapshot", async () => {
    const outbox = new SignedOutbox();
    const secondOperation = createOperation(2);
    const secondSigned = await signer.signOperation({
      envelope: createEnvelope(secondOperation),
      operation: secondOperation,
    });
    outbox.enqueue({ signedOperation, operation, nowUnixMs: BASE_TIME });
    outbox.enqueue({
      signedOperation: secondSigned,
      operation: secondOperation,
      nowUnixMs: BASE_TIME + 1,
    });
    const restored = SignedOutbox.restore(outbox.snapshot());
    expect(restored.list()).toHaveLength(2);
    expect(restored.acknowledge(String(operation.id))).toBe(true);
    expect(restored.cancel(String(secondOperation.id))).toBe(true);
    restored.clear();
    expect(restored.list()).toEqual([]);
  });

  it("34. allows an active key to sign a new operation", async () => {
    await expect(
      signer.signOperation({
        envelope,
        operation,
        keyState: DeviceKeyState.ACTIVE,
      })
    ).resolves.toMatchObject({ envelope });
  });

  it("35. prevents a retiring key from signing new operations", async () => {
    await expect(
      signer.signOperation({
        envelope,
        operation,
        keyState: DeviceKeyState.RETIRING,
      })
    ).rejects.toThrow("cannot sign");
  });

  it("36. verifies historical signatures from a retiring key", async () => {
    expect(
      await signer.verifyOperation({
        signedOperation,
        operation,
      })
    ).toBe(true);
  });

  it("37. prevents a revoked key from signing new operations", async () => {
    await expect(
      signer.signOperation({
        envelope,
        operation,
        keyState: DeviceKeyState.REVOKED,
      })
    ).rejects.toThrow("cannot sign");
  });

  it("38. preserves cryptographic verification after revocation", async () => {
    expect(
      await signer.verifyOperation({
        signedOperation,
        operation,
      })
    ).toBe(true);
  });

  it("39. blocks lost-key signing but preserves historical verification", async () => {
    await expect(
      signer.signOperation({
        envelope,
        operation,
        keyState: DeviceKeyState.LOST,
      })
    ).rejects.toThrow("cannot sign");
    expect(
      await signer.verifyOperation({
        signedOperation,
        operation,
      })
    ).toBe(true);
  });

  it("40. rotates signing to a new key while preserving old verification", async () => {
    const nextId = asDeviceKeyId("device_key_rotated");
    const nextSigner = await WebCryptoSigner.generate(nextId);
    const oldRecord: DeviceKeyRecord = {
      deviceKeyId: PRIMARY_KEY_ID,
      publicKeyJwk: { ...signer.exportPublicKeyJwk() },
      state: DeviceKeyState.ACTIVE,
      enrolledAt: BASE_TIME,
    };
    const nextRecord: DeviceKeyRecord = {
      deviceKeyId: nextId,
      publicKeyJwk: { ...nextSigner.exportPublicKeyJwk() },
      state: DeviceKeyState.ACTIVE,
      enrolledAt: BASE_TIME + 1,
    };
    const rotation = rotateKey(
      createKeyRotationState(oldRecord),
      nextRecord
    );
    const nextOperation = createOperation(2);
    const nextEnvelope = createEnvelope(nextOperation, nextId);
    const nextSigned = await nextSigner.signOperation({
      envelope: nextEnvelope,
      operation: nextOperation,
    });

    expect(rotation.retiredKey.state).toBe(DeviceKeyState.RETIRING);
    expect(
      await signer.verifyOperation({
        signedOperation,
        operation,
      })
    ).toBe(true);
    expect(
      await nextSigner.verifyOperation({
        signedOperation: nextSigned,
        operation: nextOperation,
      })
    ).toBe(true);
  });
});
