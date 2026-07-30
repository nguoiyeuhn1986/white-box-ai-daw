import { describe, expect, it } from "vitest";
import {
  COLLABORATION_PROTOCOL_VERSION,
} from "@/lib/collaboration";
import {
  asDeviceEnrollmentId,
  asDeviceKeyId,
  DeviceKeyState,
  SignedOutbox,
} from "@/lib/collaboration/deviceTrust";
import {
  asCollaborationAccountId,
  asCollaborationAuditEventId,
  createDeviceTrustRejectionAudit,
  createInMemoryDeviceTrustRegistryRepository,
  createPostgresDeviceTrustRegistryRepository,
  verifyDeviceTrustedOperation,
  type DeviceEnrollmentChallenge,
  type DurableDeviceKeyRecord,
} from "@/server/collaboration";
import {
  HarnessPostgresPool,
  NOTE_SCOPE_B,
  PHASE13_ACCOUNT,
  PHASE13_NOW,
  PHASE13_PRINCIPAL,
  PROJECT_ID,
  SESSION_A,
  canonicalEnvelopeBytes,
  createOfflineOutbox,
  createPhase13DeviceTrustHarness,
  createPhase13GatewayHarness,
  emptyPostgresResult,
  envelopeFor,
  fakeSignedOperation,
  phase13Operation,
} from "./phase13DeviceTrustHarness";

async function signedFixture(sequence = 1) {
  const trust = await createPhase13DeviceTrustHarness();
  const device = await trust.enrollDevice(`signed-${String(sequence)}`);
  const collaborationOperation = phase13Operation(sequence);
  const signedOperation = await trust.signOperation(
    device,
    collaborationOperation
  );
  return { trust, device, collaborationOperation, signedOperation };
}

async function gatewayFixture(sequence = 1) {
  const signedState = await signedFixture(sequence);
  const gateway = await createPhase13GatewayHarness(
    signedState.trust.registry
  );
  return { ...signedState, gateway };
}

function tamperSignature(signature: string) {
  return `${signature[0] === "A" ? "B" : "A"}${signature.slice(1)}`;
}

function expectFailureCode(
  result: Awaited<ReturnType<typeof verifyDeviceTrustedOperation>>,
  code: string
) {
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error.code).toBe(code);
}

function challengeRow(
  overrides: Readonly<Record<string, unknown>> = {}
): Record<string, unknown> {
  return {
    enrollment_id: "phase135-db-enrollment",
    account_id: String(PHASE13_ACCOUNT),
    actor_id: String(PHASE13_PRINCIPAL.actorId),
    device_key_id: "phase135-db-key",
    nonce: "phase135-deterministic-nonce",
    issued_at_ms: String(PHASE13_NOW),
    expires_at_ms: String(PHASE13_NOW + 300_000),
    consumed_at_ms: null,
    ...overrides,
  };
}

function deviceRow(
  record: DurableDeviceKeyRecord,
  overrides: Readonly<Record<string, unknown>> = {}
): Record<string, unknown> {
  return {
    device_key_id: String(record.deviceKeyId),
    enrollment_id: String(record.enrollmentId),
    account_id: String(record.accountId),
    actor_id: String(record.actorId),
    public_key_jwk: record.publicKeyJwk,
    public_key_fingerprint: record.publicKeyFingerprint,
    state: record.state,
    enrolled_at_ms: String(record.enrolledAtUnixMs),
    updated_at_ms: String(record.updatedAtUnixMs),
    retired_at_ms: null,
    revoked_at_ms: null,
    lost_at_ms: null,
    revocation_cutoff_client_sequence: null,
    revocation_reason: null,
    ...overrides,
  };
}

describe("Phase 13.5 — device trust integration gate", () => {
  it("1. enrolls a device through a proof-bound challenge", async () => {
    const trust = await createPhase13DeviceTrustHarness();
    const device = await trust.enrollDevice("enrollment");
    expect(device.record.state).toBe(DeviceKeyState.ACTIVE);
  });

  it("2. persists the enrolled public key without private material", async () => {
    const trust = await createPhase13DeviceTrustHarness();
    const device = await trust.enrollDevice("public-only");
    expect(device.record.publicKeyJwk.d).toBeUndefined();
    expect(await trust.registry.getDeviceKey(device.keyId)).toEqual(
      device.record
    );
  });

  it("3. signs a canonical collaboration operation envelope", async () => {
    const fixture = await signedFixture();
    expect(fixture.signedOperation.signature.length).toBeGreaterThan(40);
    expect(canonicalEnvelopeBytes(fixture.signedOperation).length).toBeGreaterThan(
      20
    );
  });

  it("4. verifies the client signature with the signer public key", async () => {
    const fixture = await signedFixture();
    await expect(
      fixture.device.signer.verifyOperation({
        signedOperation: fixture.signedOperation,
        operation: fixture.collaborationOperation,
      })
    ).resolves.toBe(true);
  });

  it("5. verifies the signed operation through the registry", async () => {
    const fixture = await signedFixture();
    await expect(
      fixture.trust.registry.verifyOperation({
        signedOperation: fixture.signedOperation,
        operation: fixture.collaborationOperation,
      })
    ).resolves.toMatchObject({ ok: true, code: "VERIFIED" });
  });

  it("6. issues a process-local verified-operation capability", async () => {
    const fixture = await signedFixture();
    const result = await verifyDeviceTrustedOperation({
      registry: fixture.trust.registry,
      principal: PHASE13_PRINCIPAL,
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      operation: fixture.collaborationOperation,
      signedOperation: fixture.signedOperation,
    });
    expect(result.ok && Object.isFrozen(result.value)).toBe(true);
  });

  it("7. carries a signed operation through gateway and sequencer", async () => {
    const fixture = await gatewayFixture();
    await expect(
      fixture.gateway.receive(
        fixture.collaborationOperation,
        fixture.signedOperation
      )
    ).resolves.toMatchObject({ ok: true });
  });

  it("8. commits exactly one durable operation", async () => {
    const fixture = await gatewayFixture();
    await fixture.gateway.receive(
      fixture.collaborationOperation,
      fixture.signedOperation
    );
    expect(fixture.gateway.repositoryHarness.snapshot().operations).toHaveLength(
      1
    );
  });

  it("9. creates an integrity receipt for the committed operation", async () => {
    const fixture = await gatewayFixture();
    await fixture.gateway.receive(
      fixture.collaborationOperation,
      fixture.signedOperation
    );
    expect(fixture.gateway.receipts).toHaveLength(1);
    expect(fixture.gateway.receipts[0]).toMatchObject({
      operationId: String(fixture.collaborationOperation.id),
    });
  });

  it("10. ACKs and broadcasts only after the signed commit", async () => {
    const fixture = await gatewayFixture();
    await fixture.gateway.receive(
      fixture.collaborationOperation,
      fixture.signedOperation
    );
    expect(
      fixture.gateway.socket.frames().map((frame) => frame.type)
    ).toEqual(["operation", "ack"]);
  });

  it("11. verifies pre-retirement history with a retiring key", async () => {
    const fixture = await signedFixture();
    await fixture.trust.registry.transitionDeviceKey({
      principal: PHASE13_PRINCIPAL,
      deviceKeyId: fixture.device.keyId,
      nextState: DeviceKeyState.RETIRING,
      nowUnixMs: PHASE13_NOW + 10,
    });
    await expect(
      fixture.trust.registry.verifyOperation({
        signedOperation: fixture.signedOperation,
        operation: fixture.collaborationOperation,
      })
    ).resolves.toMatchObject({ ok: true });
  });

  it("12. prevents a retiring key from signing new operations", async () => {
    const fixture = await signedFixture();
    await expect(
      fixture.device.signer.signOperation({
        envelope: envelopeFor(
          fixture.collaborationOperation,
          fixture.device.keyId
        ),
        operation: fixture.collaborationOperation,
        keyState: DeviceKeyState.RETIRING,
      })
    ).rejects.toThrow("cannot sign");
  });

  it("13. accepts revoked-key history exactly at cutoff", async () => {
    const fixture = await signedFixture(3);
    await fixture.trust.registry.transitionDeviceKey({
      principal: PHASE13_PRINCIPAL,
      deviceKeyId: fixture.device.keyId,
      nextState: DeviceKeyState.REVOKED,
      nowUnixMs: PHASE13_NOW + 20,
      revocationCutoffClientSequence: 3,
    });
    await expect(
      fixture.trust.registry.verifyOperation({
        signedOperation: fixture.signedOperation,
        operation: fixture.collaborationOperation,
      })
    ).resolves.toMatchObject({ ok: true });
  });

  it("14. rejects revoked-key operations after cutoff", async () => {
    const fixture = await signedFixture(4);
    await fixture.trust.registry.transitionDeviceKey({
      principal: PHASE13_PRINCIPAL,
      deviceKeyId: fixture.device.keyId,
      nextState: DeviceKeyState.REVOKED,
      nowUnixMs: PHASE13_NOW + 20,
      revocationCutoffClientSequence: 3,
    });
    await expect(
      fixture.trust.registry.verifyOperation({
        signedOperation: fixture.signedOperation,
        operation: fixture.collaborationOperation,
      })
    ).resolves.toMatchObject({ ok: false, code: "DEVICE_KEY_REVOKED" });
  });

  it("15. accepts lost-key history exactly at cutoff", async () => {
    const fixture = await signedFixture(5);
    await fixture.trust.registry.transitionDeviceKey({
      principal: PHASE13_PRINCIPAL,
      deviceKeyId: fixture.device.keyId,
      nextState: DeviceKeyState.LOST,
      nowUnixMs: PHASE13_NOW + 20,
      revocationCutoffClientSequence: 5,
    });
    await expect(
      fixture.trust.registry.verifyOperation({
        signedOperation: fixture.signedOperation,
        operation: fixture.collaborationOperation,
      })
    ).resolves.toMatchObject({ ok: true });
  });

  it("16. rejects lost-key operations after cutoff", async () => {
    const fixture = await signedFixture(6);
    await fixture.trust.registry.transitionDeviceKey({
      principal: PHASE13_PRINCIPAL,
      deviceKeyId: fixture.device.keyId,
      nextState: DeviceKeyState.LOST,
      nowUnixMs: PHASE13_NOW + 20,
      revocationCutoffClientSequence: 5,
    });
    await expect(
      fixture.trust.registry.verifyOperation({
        signedOperation: fixture.signedOperation,
        operation: fixture.collaborationOperation,
      })
    ).resolves.toMatchObject({ ok: false, code: "DEVICE_KEY_LOST" });
  });

  it("17. verifies a newly rotated active device", async () => {
    const trust = await createPhase13DeviceTrustHarness();
    const first = await trust.enrollDevice("rotation-old");
    await trust.registry.transitionDeviceKey({
      principal: PHASE13_PRINCIPAL,
      deviceKeyId: first.keyId,
      nextState: DeviceKeyState.RETIRING,
      nowUnixMs: PHASE13_NOW + 20,
    });
    const current = await trust.enrollDevice("rotation-new", PHASE13_NOW + 30);
    const op = phase13Operation(7);
    const signedOperation = await trust.signOperation(current, op);
    await expect(
      trust.registry.verifyOperation({ signedOperation, operation: op })
    ).resolves.toMatchObject({ ok: true });
  });

  it("18. keeps the retiring device verifiable during rotation", async () => {
    const trust = await createPhase13DeviceTrustHarness();
    const old = await trust.enrollDevice("rotation-history");
    const op = phase13Operation(8);
    const signedOperation = await trust.signOperation(old, op);
    await trust.registry.transitionDeviceKey({
      principal: PHASE13_PRINCIPAL,
      deviceKeyId: old.keyId,
      nextState: DeviceKeyState.RETIRING,
      nowUnixMs: PHASE13_NOW + 20,
    });
    await expect(
      trust.registry.verifyOperation({ signedOperation, operation: op })
    ).resolves.toMatchObject({ ok: true });
  });

  it("19. rejects a syntactically valid envelope for an unknown key", async () => {
    const trust = await createPhase13DeviceTrustHarness();
    const op = phase13Operation(9);
    await expect(
      trust.registry.verifyOperation({
        signedOperation: fakeSignedOperation(
          op,
          asDeviceKeyId("phase13-unknown")
        ),
        operation: op,
      })
    ).resolves.toMatchObject({ ok: false, code: "DEVICE_KEY_UNKNOWN" });
  });

  it("20. maps revoked rejection through the gateway boundary", async () => {
    const fixture = await signedFixture(10);
    await fixture.trust.registry.transitionDeviceKey({
      principal: PHASE13_PRINCIPAL,
      deviceKeyId: fixture.device.keyId,
      nextState: DeviceKeyState.REVOKED,
      nowUnixMs: PHASE13_NOW + 20,
      revocationCutoffClientSequence: 9,
    });
    const gateway = await createPhase13GatewayHarness(fixture.trust.registry);
    await expect(
      gateway.receive(fixture.collaborationOperation, fixture.signedOperation)
    ).resolves.toMatchObject({
      ok: false,
      error: { code: "DEVICE_KEY_REVOKED" },
    });
  });

  it("21. queues a signed operation for offline delivery", async () => {
    const fixture = await signedFixture();
    const outbox = createOfflineOutbox(10);
    expect(
      outbox.enqueue({
        operation: fixture.collaborationOperation,
        signedOperation: fixture.signedOperation,
        nowUnixMs: PHASE13_NOW,
      })
    ).toBe("enqueued");
  });

  it("22. suppresses duplicate signed outbox entries", async () => {
    const fixture = await signedFixture();
    const outbox = createOfflineOutbox(10);
    const input = {
      operation: fixture.collaborationOperation,
      signedOperation: fixture.signedOperation,
      nowUnixMs: PHASE13_NOW,
    };
    outbox.enqueue(input);
    expect(outbox.enqueue(input)).toBe("duplicate");
    expect(outbox.list()).toHaveLength(1);
  });

  it("23. restores the exact signature from an offline snapshot", async () => {
    const fixture = await signedFixture();
    const outbox = createOfflineOutbox(10);
    outbox.enqueue({
      operation: fixture.collaborationOperation,
      signedOperation: fixture.signedOperation,
      nowUnixMs: PHASE13_NOW,
    });
    const restored = SignedOutbox.restore(outbox.snapshot(), 10);
    expect(restored.list()[0]?.signedOperation.signature).toBe(
      fixture.signedOperation.signature
    );
  });

  it("24. schedules retry without re-signing the operation", async () => {
    const fixture = await signedFixture();
    const outbox = createOfflineOutbox(10);
    outbox.enqueue({
      operation: fixture.collaborationOperation,
      signedOperation: fixture.signedOperation,
      nowUnixMs: PHASE13_NOW,
    });
    outbox.markAttempt({
      operationId: String(fixture.collaborationOperation.id),
      nowUnixMs: PHASE13_NOW + 1,
      errorCode: "OFFLINE",
    });
    expect(outbox.list()[0]?.signedOperation.signature).toBe(
      fixture.signedOperation.signature
    );
  });

  it("25. suppresses a duplicate commit on signed retry", async () => {
    const fixture = await gatewayFixture();
    await fixture.gateway.receive(
      fixture.collaborationOperation,
      fixture.signedOperation
    );
    await fixture.gateway.receive(
      fixture.collaborationOperation,
      fixture.signedOperation
    );
    expect(fixture.gateway.repositoryHarness.snapshot().operations).toHaveLength(
      1
    );
  });

  it("26. suppresses a duplicate commit after reconnect", async () => {
    const fixture = await gatewayFixture();
    await fixture.gateway.receive(
      fixture.collaborationOperation,
      fixture.signedOperation
    );
    await fixture.gateway.reconnect();
    await fixture.gateway.receive(
      fixture.collaborationOperation,
      fixture.signedOperation
    );
    expect(fixture.gateway.repositoryHarness.snapshot().operations).toHaveLength(
      1
    );
  });

  it("27. serializes concurrent signed retries into one commit", async () => {
    const fixture = await gatewayFixture();
    await Promise.all(
      Array.from({ length: 8 }, () =>
        fixture.gateway.receive(
          fixture.collaborationOperation,
          fixture.signedOperation
        )
      )
    );
    expect(fixture.gateway.repositoryHarness.snapshot().operations).toHaveLength(
      1
    );
  });

  it("28. rejects a retried operation with a tampered signature", async () => {
    const fixture = await signedFixture();
    const tampered = Object.freeze({
      ...fixture.signedOperation,
      signature: tamperSignature(fixture.signedOperation.signature),
    });
    await expect(
      fixture.trust.registry.verifyOperation({
        signedOperation: tampered,
        operation: fixture.collaborationOperation,
      })
    ).resolves.toMatchObject({ ok: false, code: "SIGNATURE_INVALID" });
  });

  it("29. rejects an actor-sequence fork despite valid signatures", async () => {
    const fixture = await gatewayFixture();
    await fixture.gateway.receive(
      fixture.collaborationOperation,
      fixture.signedOperation
    );
    const fork = phase13Operation(1, { scope: NOTE_SCOPE_B });
    const signedFork = await fixture.trust.signOperation(fixture.device, fork);
    await expect(fixture.gateway.receive(fork, signedFork)).resolves.toMatchObject({
      ok: false,
      error: { code: "OPERATION_FORK" },
    });
  });

  it("30. enforces the signed outbox capacity deterministically", async () => {
    const fixture = await signedFixture();
    const outbox = createOfflineOutbox(1);
    outbox.enqueue({
      operation: fixture.collaborationOperation,
      signedOperation: fixture.signedOperation,
      nowUnixMs: PHASE13_NOW,
    });
    const second = phase13Operation(2);
    const secondSigned = await fixture.trust.signOperation(
      fixture.device,
      second
    );
    expect(() =>
      outbox.enqueue({
        operation: second,
        signedOperation: secondSigned,
        nowUnixMs: PHASE13_NOW,
      })
    ).toThrow("capacity");
  });

  it("31. isolates the authenticated account binding", async () => {
    const fixture = await signedFixture();
    const result = await verifyDeviceTrustedOperation({
      registry: fixture.trust.registry,
      principal: {
        ...PHASE13_PRINCIPAL,
        accountId: asCollaborationAccountId("phase13-other-account"),
      },
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      operation: fixture.collaborationOperation,
      signedOperation: fixture.signedOperation,
    });
    expectFailureCode(result, "DEVICE_BINDING_MISMATCH");
  });

  it("32. isolates the authenticated actor binding", async () => {
    const fixture = await signedFixture();
    const result = await verifyDeviceTrustedOperation({
      registry: fixture.trust.registry,
      principal: {
        ...PHASE13_PRINCIPAL,
        actorId: "phase13-other-actor" as never,
      },
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      operation: fixture.collaborationOperation,
      signedOperation: fixture.signedOperation,
    });
    expectFailureCode(result, "DEVICE_BINDING_MISMATCH");
  });

  it("33. isolates the registered device binding", async () => {
    const fixture = await signedFixture();
    const result = await verifyDeviceTrustedOperation({
      registry: fixture.trust.registry,
      principal: PHASE13_PRINCIPAL,
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      operation: fixture.collaborationOperation,
      signedOperation: fakeSignedOperation(
        fixture.collaborationOperation,
        asDeviceKeyId("phase13-other-device")
      ),
    });
    expectFailureCode(result, "DEVICE_KEY_UNKNOWN");
  });

  it("34. isolates the project binding", async () => {
    const fixture = await signedFixture();
    const changed = Object.freeze({
      ...fixture.signedOperation,
      envelope: {
        ...fixture.signedOperation.envelope,
        projectId: "phase13-other-project",
      },
    }) as never;
    const result = await verifyDeviceTrustedOperation({
      registry: fixture.trust.registry,
      principal: PHASE13_PRINCIPAL,
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      operation: fixture.collaborationOperation,
      signedOperation: changed,
    });
    expectFailureCode(result, "DEVICE_BINDING_MISMATCH");
  });

  it("35. isolates the session binding", async () => {
    const fixture = await signedFixture();
    const result = await verifyDeviceTrustedOperation({
      registry: fixture.trust.registry,
      principal: PHASE13_PRINCIPAL,
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      operation: fixture.collaborationOperation,
      signedOperation: fakeSignedOperation(
        fixture.collaborationOperation,
        fixture.device.keyId,
        "fake",
        { sessionId: "phase13-other-session" }
      ),
    });
    expectFailureCode(result, "DEVICE_BINDING_MISMATCH");
  });

  it("36. isolates the operation-id binding", async () => {
    const fixture = await signedFixture();
    const result = await verifyDeviceTrustedOperation({
      registry: fixture.trust.registry,
      principal: PHASE13_PRINCIPAL,
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      operation: fixture.collaborationOperation,
      signedOperation: fakeSignedOperation(
        fixture.collaborationOperation,
        fixture.device.keyId,
        "fake",
        { operationId: "phase13-other-operation" }
      ),
    });
    expectFailureCode(result, "DEVICE_BINDING_MISMATCH");
  });

  it("37. isolates the client-sequence binding", async () => {
    const fixture = await signedFixture();
    const result = await verifyDeviceTrustedOperation({
      registry: fixture.trust.registry,
      principal: PHASE13_PRINCIPAL,
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      operation: fixture.collaborationOperation,
      signedOperation: fakeSignedOperation(
        fixture.collaborationOperation,
        fixture.device.keyId,
        "fake",
        { clientSequence: 999 }
      ),
    });
    expectFailureCode(result, "DEVICE_BINDING_MISMATCH");
  });

  it("38. isolates the operation fingerprint binding", async () => {
    const fixture = await signedFixture();
    const result = await verifyDeviceTrustedOperation({
      registry: fixture.trust.registry,
      principal: PHASE13_PRINCIPAL,
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      operation: fixture.collaborationOperation,
      signedOperation: fakeSignedOperation(
        fixture.collaborationOperation,
        fixture.device.keyId,
        "fake",
        { payloadFingerprint: "sha256:phase13-tampered" }
      ),
    });
    expectFailureCode(result, "DEVICE_BINDING_MISMATCH");
  });

  it("39. isolates the signature-version binding", async () => {
    const fixture = await signedFixture();
    const result = await verifyDeviceTrustedOperation({
      registry: fixture.trust.registry,
      principal: PHASE13_PRINCIPAL,
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      operation: fixture.collaborationOperation,
      signedOperation: fakeSignedOperation(
        fixture.collaborationOperation,
        fixture.device.keyId,
        "fake",
        { signatureVersion: 2 }
      ),
    });
    expectFailureCode(result, "DEVICE_SIGNATURE_INVALID");
  });

  it("40. rejects a signature produced by a different registered device", async () => {
    const trust = await createPhase13DeviceTrustHarness();
    const first = await trust.enrollDevice("binding-first");
    const second = await trust.enrollDevice("binding-second");
    const op = phase13Operation(40);
    const signedBySecond = await trust.signOperation(second, op);
    const rebound = Object.freeze({
      ...signedBySecond,
      envelope: envelopeFor(op, first.keyId),
    });
    await expect(
      trust.registry.verifyOperation({
        signedOperation: rebound,
        operation: op,
      })
    ).resolves.toMatchObject({ ok: false, code: "SIGNATURE_INVALID" });
  });

  it("41. rejects a one-bit-equivalent signature tamper", async () => {
    const fixture = await signedFixture();
    await expect(
      fixture.trust.registry.verifyOperation({
        signedOperation: {
          ...fixture.signedOperation,
          signature: tamperSignature(fixture.signedOperation.signature),
        },
        operation: fixture.collaborationOperation,
      })
    ).resolves.toMatchObject({ ok: false, code: "SIGNATURE_INVALID" });
  });

  it("42. rejects an empty signature at enforcement", async () => {
    const fixture = await signedFixture();
    const result = await verifyDeviceTrustedOperation({
      registry: fixture.trust.registry,
      principal: PHASE13_PRINCIPAL,
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      operation: fixture.collaborationOperation,
      signedOperation: {
        ...fixture.signedOperation,
        signature: "",
      },
    });
    expectFailureCode(result, "DEVICE_SIGNATURE_INVALID");
  });

  it("43. rejects an unknown key before attempting crypto verification", async () => {
    const trust = await createPhase13DeviceTrustHarness();
    const op = phase13Operation(43);
    const result = await verifyDeviceTrustedOperation({
      registry: trust.registry,
      principal: PHASE13_PRINCIPAL,
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      operation: op,
      signedOperation: fakeSignedOperation(
        op,
        asDeviceKeyId("phase13-definitely-unknown")
      ),
    });
    expectFailureCode(result, "DEVICE_KEY_UNKNOWN");
  });

  it("44. rejects a forged verified-operation object in the sequencer", async () => {
    const fixture = await gatewayFixture();
    await expect(
      fixture.gateway.sequencer.sequenceVerified({
        principal: PHASE13_PRINCIPAL,
        operation: fixture.collaborationOperation,
        verifiedOperation: Object.freeze({
          operationFingerprint:
            fixture.collaborationOperation.contentFingerprint,
        }) as never,
        nowUnixMs: PHASE13_NOW,
        auditEventId: asCollaborationAuditEventId("phase135-forged"),
      })
    ).resolves.toMatchObject({
      ok: false,
      error: { code: "DEVICE_SIGNATURE_INVALID" },
    });
  });

  it("45. rejects an unsigned production gateway operation", async () => {
    const fixture = await gatewayFixture();
    await expect(
      fixture.gateway.receive(fixture.collaborationOperation)
    ).resolves.toMatchObject({
      ok: false,
      error: { code: "DEVICE_SIGNATURE_REQUIRED" },
    });
  });

  it("46. redacts signature material from rejection audit metadata", async () => {
    const fixture = await gatewayFixture();
    await fixture.gateway.receive(fixture.collaborationOperation);
    const events =
      await fixture.gateway.repository.listAuditEvents(PROJECT_ID);
    const rejected = events.find((event) => event.action === "operation.rejected");
    expect(JSON.stringify(rejected)).not.toMatch(
      /"signature"|"nonce"|"jwk"|"private"/iu
    );
  });

  it("47. performs no durable operation write on rejection", async () => {
    const fixture = await gatewayFixture();
    await fixture.gateway.receive(fixture.collaborationOperation);
    expect(fixture.gateway.repositoryHarness.snapshot().operations).toHaveLength(
      0
    );
  });

  it("48. leaves canonical revision unchanged on rejection", async () => {
    const fixture = await gatewayFixture();
    const before = await fixture.gateway.repository.getProject(PROJECT_ID);
    await fixture.gateway.receive(fixture.collaborationOperation);
    const after = await fixture.gateway.repository.getProject(PROJECT_ID);
    expect(after?.headRevision).toBe(before?.headRevision);
  });

  it("49. leaves server sequence unchanged on rejection", async () => {
    const fixture = await gatewayFixture();
    const before = await fixture.gateway.repository.getProject(PROJECT_ID);
    await fixture.gateway.receive(fixture.collaborationOperation);
    const after = await fixture.gateway.repository.getProject(PROJECT_ID);
    expect(after?.lastServerSequence).toBe(before?.lastServerSequence);
  });

  it("50. creates no integrity receipt on rejection", async () => {
    const fixture = await gatewayFixture();
    await fixture.gateway.receive(fixture.collaborationOperation);
    expect(fixture.gateway.receipts).toHaveLength(0);
  });

  it("51. performs no fan-out on rejection", async () => {
    const fixture = await gatewayFixture();
    await fixture.gateway.receive(fixture.collaborationOperation);
    expect(fixture.gateway.published).toHaveLength(0);
  });

  it("52. sends no ACK on rejection", async () => {
    const fixture = await gatewayFixture();
    await fixture.gateway.receive(fixture.collaborationOperation);
    expect(
      fixture.gateway.socket.frames().some((frame) => frame.type === "ack")
    ).toBe(false);
  });

  it("53. persists PostgreSQL enrollment challenges with parameters", async () => {
    const pool = new HarnessPostgresPool(() => emptyPostgresResult(1));
    const repository = createPostgresDeviceTrustRegistryRepository(pool);
    const challenge: DeviceEnrollmentChallenge = Object.freeze({
      enrollmentId: asDeviceEnrollmentId("phase135-db-enrollment"),
      accountId: PHASE13_ACCOUNT,
      actorId: PHASE13_PRINCIPAL.actorId,
      deviceKeyId: asDeviceKeyId("phase135-db-key"),
      nonce: "phase135-deterministic-nonce",
      issuedAtUnixMs: PHASE13_NOW,
      expiresAtUnixMs: PHASE13_NOW + 300_000,
    });
    await repository.createChallenge(challenge);
    expect(pool.queries[0]?.values).toEqual([
      challenge.enrollmentId,
      challenge.accountId,
      challenge.actorId,
      challenge.deviceKeyId,
      challenge.nonce,
      challenge.issuedAtUnixMs,
      challenge.expiresAtUnixMs,
    ]);
  });

  it("54. restores PostgreSQL enrollment challenge persistence", async () => {
    const pool = new HarnessPostgresPool(() => ({
      rows: [challengeRow()],
      rowCount: 1,
    }));
    const repository = createPostgresDeviceTrustRegistryRepository(pool);
    const restored = await repository.getChallenge(
      asDeviceEnrollmentId("phase135-db-enrollment")
    );
    expect(restored?.nonce).toBe("phase135-deterministic-nonce");
  });

  it("55. isolates PostgreSQL device listing by account and actor", async () => {
    const fixture = await signedFixture();
    const pool = new HarnessPostgresPool(() => ({
      rows: [deviceRow(fixture.device.record)],
      rowCount: 1,
    }));
    const repository = createPostgresDeviceTrustRegistryRepository(pool);
    const listed = await repository.listDeviceKeys(
      PHASE13_ACCOUNT,
      PHASE13_PRINCIPAL.actorId
    );
    expect(listed).toHaveLength(1);
    expect(pool.queries[0]?.values).toEqual([
      PHASE13_ACCOUNT,
      PHASE13_PRINCIPAL.actorId,
    ]);
  });

  it("56. resolves an enrollment race with exactly one winner", async () => {
    const base = createInMemoryDeviceTrustRegistryRepository();
    const fixture = await signedFixture();
    const challenge: DeviceEnrollmentChallenge = Object.freeze({
      enrollmentId: asDeviceEnrollmentId("phase135-race-enrollment"),
      accountId: PHASE13_ACCOUNT,
      actorId: PHASE13_PRINCIPAL.actorId,
      deviceKeyId: asDeviceKeyId("phase135-race-key"),
      nonce: "phase135-race-nonce",
      issuedAtUnixMs: PHASE13_NOW,
      expiresAtUnixMs: PHASE13_NOW + 300_000,
    });
    await base.createChallenge(challenge);
    const record: DurableDeviceKeyRecord = Object.freeze({
      ...fixture.device.record,
      enrollmentId: challenge.enrollmentId,
      deviceKeyId: challenge.deviceKeyId,
    });
    const outcomes = await Promise.all([
      base.finalizeEnrollment({
        challenge,
        record,
        consumedAtUnixMs: PHASE13_NOW + 1,
      }),
      base.finalizeEnrollment({
        challenge,
        record,
        consumedAtUnixMs: PHASE13_NOW + 1,
      }),
    ]);
    expect(outcomes.filter((outcome) => outcome === "created")).toHaveLength(1);
  });

  it("57. resolves concurrent terminal transitions with CAS semantics", async () => {
    const trust = await createPhase13DeviceTrustHarness();
    const device = await trust.enrollDevice("transition-race");
    const outcomes = await Promise.allSettled([
      trust.registry.transitionDeviceKey({
        principal: PHASE13_PRINCIPAL,
        deviceKeyId: device.keyId,
        nextState: DeviceKeyState.REVOKED,
        nowUnixMs: PHASE13_NOW + 20,
        revocationCutoffClientSequence: 1,
      }),
      trust.registry.transitionDeviceKey({
        principal: PHASE13_PRINCIPAL,
        deviceKeyId: device.keyId,
        nextState: DeviceKeyState.LOST,
        nowUnixMs: PHASE13_NOW + 20,
        revocationCutoffClientSequence: 1,
      }),
    ]);
    expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(
      1
    );
  });

  it("58. keeps non-operation gateway protocol semantics signature-free", async () => {
    const fixture = await gatewayFixture();
    const result = await fixture.gateway.gateway.receive({
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      serializedFrame: JSON.stringify({
        type: "presence",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        presence: {
          actorId: PHASE13_PRINCIPAL.actorId,
          sessionId: SESSION_A,
          cursor: { scope: "project", offset: 0 },
          selection: [],
          updatedAtUnixMs: PHASE13_NOW,
        },
      }),
      nowUnixMs: PHASE13_NOW + 500,
      auditEventId: asCollaborationAuditEventId("phase135-presence"),
    });
    if (!result.ok) {
      expect(result.error.code).not.toBe("DEVICE_SIGNATURE_REQUIRED");
    }
  });

  it("59. preserves legacy sequencer merge semantics outside production boundary", async () => {
    const fixture = await gatewayFixture();
    const legacyOperation = phase13Operation(59);
    const result = await fixture.gateway.sequencer.sequence({
      principal: PHASE13_PRINCIPAL,
      operation: legacyOperation,
      nowUnixMs: PHASE13_NOW + 590,
      auditEventId: asCollaborationAuditEventId("phase135-legacy-merge"),
    });
    expect(result.ok).toBe(true);
  });

  it("60. returns the same deterministic rejection for identical retries", async () => {
    const fixture = await signedFixture();
    const request = {
      registry: fixture.trust.registry,
      principal: PHASE13_PRINCIPAL,
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      operation: fixture.collaborationOperation,
      signedOperation: {
        ...fixture.signedOperation,
        signature: "",
      },
    };
    const first = await verifyDeviceTrustedOperation(request);
    const second = await verifyDeviceTrustedOperation(request);
    expect(second).toEqual(first);
    expect(
      createDeviceTrustRejectionAudit({
        id: asCollaborationAuditEventId("phase135-final-audit"),
        principal: PHASE13_PRINCIPAL,
        projectId: PROJECT_ID,
        operation: fixture.collaborationOperation,
        code: "DEVICE_SIGNATURE_INVALID",
        nowUnixMs: PHASE13_NOW,
      }).metadata
    ).toEqual({
      code: "DEVICE_SIGNATURE_INVALID",
      clientSequence: fixture.collaborationOperation.clientSequence,
    });
  });
});
