/**
 * Phase 13.4 — Device trust enforcement.
 *
 * Run:
 * npx vitest run src/server/collaboration/__tests__/phase134DeviceTrustEnforcement.test.ts
 */

import { describe, expect, it } from "vitest";
import {
  COLLABORATION_PROTOCOL_VERSION,
  buildCollaborationBootstrapSnapshot,
  serializeCollaborationFrame,
  type CollaborationFrame,
  type CollaborationOperation,
} from "@/lib/collaboration";
import {
  asDeviceEnrollmentId,
  asDeviceKeyId,
  DeviceKeyState,
  type SignedClientOperation,
} from "@/lib/collaboration/deviceTrust";
import {
  asCollaborationAccountId,
  asCollaborationAuditEventId,
  asCollaborationAuthSessionId,
  createAuthoritativeCollaborationSequencer,
  createCollaborationRealtimeGateway,
  createDeviceTrustRejectionAudit,
  createDurableCollaborationProject,
  createHeadlessCommandBusCollaborationProjection,
  createInMemoryCollaborationAuthenticationProvider,
  createInMemoryCollaborationDurableRepository,
  isVerifiedDeviceOperationFor,
  verifyDeviceTrustedOperation,
  type AuthenticatedCollaborationPrincipal,
  type CollaborationGatewayPeer,
  type DeviceOperationVerificationResult,
  type DeviceTrustEnforcementErrorCode,
  type DeviceTrustRegistryService,
  type DurableDeviceKeyRecord,
  type VerifiedDeviceOperation,
} from "@/server/collaboration";
import {
  ACTOR_A,
  PROJECT_ID,
  SESSION_A,
  commandBridgeFixture,
  operation,
} from "@/lib/collaboration/__tests__/phase8CollaborationHarness";

const NOW = 1_847_000_000_000;
const ACCOUNT = asCollaborationAccountId("phase134-account");
const KEY = asDeviceKeyId("phase134-device");

const PRINCIPAL: AuthenticatedCollaborationPrincipal = Object.freeze({
  accountId: ACCOUNT,
  actorId: ACTOR_A,
  authSessionId: asCollaborationAuthSessionId("phase134-auth"),
  displayName: "Phase 13.4",
  authenticatedAtUnixMs: NOW - 1_000,
  expiresAtUnixMs: NOW + 600_000,
});

function audit(index: number) {
  return asCollaborationAuditEventId(`phase134-audit-${index}`);
}

function deviceKey(
  state: DeviceKeyState = DeviceKeyState.ACTIVE
): DurableDeviceKeyRecord {
  return Object.freeze({
    enrollmentId: asDeviceEnrollmentId("phase134-enrollment"),
    deviceKeyId: KEY,
    accountId: ACCOUNT,
    actorId: ACTOR_A,
    publicKeyJwk: Object.freeze({
      kty: "OKP",
      crv: "Ed25519",
      x: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
      ext: true,
      key_ops: ["verify"],
    }),
    publicKeyFingerprint: "ed25519-sha256:phase134",
    state,
    enrolledAtUnixMs: NOW - 10_000,
    updatedAtUnixMs: NOW,
    ...(state === DeviceKeyState.REVOKED || state === DeviceKeyState.LOST
      ? { revocationCutoffClientSequence: 1 }
      : {}),
  });
}

function registryReturning(
  result: DeviceOperationVerificationResult
): DeviceTrustRegistryService {
  return {
    verifyOperation: async () => result,
  } as unknown as DeviceTrustRegistryService;
}

function acceptingRegistry(
  state: DeviceKeyState = DeviceKeyState.ACTIVE
): DeviceTrustRegistryService {
  return registryReturning(
    Object.freeze({
      ok: true,
      code: "VERIFIED",
      deviceKey: deviceKey(state),
    })
  );
}

function rejectingRegistry(
  code: Exclude<DeviceOperationVerificationResult, { ok: true }>["code"]
): DeviceTrustRegistryService {
  return registryReturning(
    Object.freeze({
      ok: false,
      code,
      message: `registry:${code}`,
    })
  );
}

function signed(
  collaborationOperation: CollaborationOperation,
  overrides: Readonly<Record<string, unknown>> = {},
  signature = "phase134-signature"
): SignedClientOperation {
  return Object.freeze({
    envelope: Object.freeze({
      accountId: String(ACCOUNT),
      actorId: collaborationOperation.actorId,
      deviceKeyId: KEY,
      projectId: collaborationOperation.projectId,
      sessionId: collaborationOperation.sessionId,
      operationId: collaborationOperation.id,
      clientSequence: collaborationOperation.clientSequence,
      payloadFingerprint: collaborationOperation.contentFingerprint,
      signatureVersion: 1,
      createdAt: collaborationOperation.createdAtUnixMs,
      ...overrides,
    }),
    signature,
  }) as unknown as SignedClientOperation;
}

async function enforce(
  collaborationOperation: CollaborationOperation,
  options: {
    registry?: DeviceTrustRegistryService;
    principal?: AuthenticatedCollaborationPrincipal;
    signedOperation?: SignedClientOperation;
  } = {}
) {
  return verifyDeviceTrustedOperation({
    registry: options.registry,
    principal: options.principal ?? PRINCIPAL,
    projectId: PROJECT_ID,
    sessionId: SESSION_A,
    operation: collaborationOperation,
    signedOperation: options.signedOperation,
  });
}

async function trustedCapability(collaborationOperation: CollaborationOperation) {
  const result = await enforce(collaborationOperation, {
    registry: acceptingRegistry(),
    signedOperation: signed(collaborationOperation),
  });
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

async function sequencerFixture() {
  const repositoryHarness = createInMemoryCollaborationDurableRepository();
  const command = commandBridgeFixture();
  const initial = buildCollaborationBootstrapSnapshot({
    projectId: PROJECT_ID,
    state: command.state,
  });
  const created = await createDurableCollaborationProject({
    repository: repositoryHarness.repository,
    principal: PRINCIPAL,
    projectId: PROJECT_ID,
    name: "Phase 13.4",
    initialFingerprint: initial.sourceFingerprint,
    nowUnixMs: NOW,
    auditEventId: audit(1),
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
    repository: repositoryHarness.repository,
    projection,
  });
  return { repositoryHarness, projection, sequencer };
}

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

async function gatewayFixture(registry = acceptingRegistry()) {
  const base = await sequencerFixture();
  let sequencerCalls = 0;
  const sequencer = {
    ...base.sequencer,
    sequenceVerified: (
      request: Parameters<typeof base.sequencer.sequenceVerified>[0]
    ) => {
      sequencerCalls += 1;
      return base.sequencer.sequenceVerified(request);
    },
  };
  const published: unknown[] = [];
  const fanout = {
    originNodeId: "phase134-node",
    subscribe: () => () => undefined,
    publish: async (event: unknown) => {
      published.push(event);
    },
    health: () => undefined,
    close: async () => undefined,
  } as unknown as NonNullable<
    Parameters<typeof createCollaborationRealtimeGateway>[0]["fanout"]
  >;
  const authentication = createInMemoryCollaborationAuthenticationProvider([
    { credential: { scheme: "bearer", value: "phase134-token" }, principal: PRINCIPAL },
  ]);
  const gateway = createCollaborationRealtimeGateway({
    authentication,
    repository: base.repositoryHarness.repository,
    sequencer,
    deviceTrustRegistry: registry,
    fanout,
  });
  const socket = peer("phase134-peer");
  const opened = await gateway.open({
    peer: socket.peer,
    credential: { scheme: "bearer", value: "phase134-token" },
    hello: {
      type: "hello",
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      projectId: PROJECT_ID,
      sessionId: SESSION_A,
      lastServerSequence: 0,
    },
    nowUnixMs: NOW,
    auditEventId: audit(2),
  });
  if (!opened.ok) throw new Error(opened.error.message);
  return {
    ...base,
    gateway,
    socket,
    published,
    sequencerCalls: () => sequencerCalls,
  };
}

async function receive(
  fixture: Awaited<ReturnType<typeof gatewayFixture>>,
  collaborationOperation: CollaborationOperation,
  signedOperation: SignedClientOperation | undefined,
  auditIndex = 10
) {
  return fixture.gateway.receive({
    projectId: PROJECT_ID,
    sessionId: SESSION_A,
    serializedFrame: serializeCollaborationFrame({
      type: "operation",
      protocolVersion: COLLABORATION_PROTOCOL_VERSION,
      operation: collaborationOperation,
    }),
    signedOperation,
    nowUnixMs: NOW + auditIndex,
    auditEventId: audit(auditIndex),
  });
}

function expectCode(
  result:
    | Readonly<{ ok: true }>
    | Readonly<{ ok: false; error: Readonly<{ code: string }> }>,
  code: DeviceTrustEnforcementErrorCode
) {
  expect(result.ok).toBe(false);
  if (!result.ok) expect(result.error.code).toBe(code);
}

async function expectSequencerRejectedWithoutMutation(input: {
  principal?: AuthenticatedCollaborationPrincipal;
  operation: CollaborationOperation;
  capability: unknown;
}) {
  const fixture = await sequencerFixture();
  const beforeProject =
    await fixture.repositoryHarness.repository.getProject(PROJECT_ID);
  const beforeHead = await fixture.projection.head(PROJECT_ID);
  const result = await fixture.sequencer.sequenceVerified({
    principal: input.principal ?? PRINCIPAL,
    operation: input.operation,
    verifiedOperation: input.capability as VerifiedDeviceOperation,
    nowUnixMs: NOW + 1,
    auditEventId: audit(20),
  });
  expect(result.ok).toBe(false);
  expect(fixture.repositoryHarness.snapshot().operations).toHaveLength(0);
  expect(
    await fixture.repositoryHarness.repository.getProject(PROJECT_ID)
  ).toEqual(beforeProject);
  expect(await fixture.projection.head(PROJECT_ID)).toEqual(beforeHead);
}

describe("Phase 13.4 — contract and deterministic error mapping", () => {
  it("1. maps an absent signature to DEVICE_SIGNATURE_REQUIRED", async () => {
    expectCode(await enforce(operation()), "DEVICE_SIGNATURE_REQUIRED");
  });

  it("2. maps an unknown registry key deterministically", async () => {
    const op = operation();
    expectCode(
      await enforce(op, {
        registry: rejectingRegistry("DEVICE_KEY_UNKNOWN"),
        signedOperation: signed(op),
      }),
      "DEVICE_KEY_UNKNOWN"
    );
  });

  it("3. maps a registry binding mismatch deterministically", async () => {
    const op = operation();
    expectCode(
      await enforce(op, {
        registry: rejectingRegistry("DEVICE_BINDING_MISMATCH"),
        signedOperation: signed(op),
      }),
      "DEVICE_BINDING_MISMATCH"
    );
  });

  it("4. maps revoked keys deterministically", async () => {
    const op = operation();
    expectCode(
      await enforce(op, {
        registry: rejectingRegistry("DEVICE_KEY_REVOKED"),
        signedOperation: signed(op),
      }),
      "DEVICE_KEY_REVOKED"
    );
  });

  it("5. maps lost keys deterministically", async () => {
    const op = operation();
    expectCode(
      await enforce(op, {
        registry: rejectingRegistry("DEVICE_KEY_LOST"),
        signedOperation: signed(op),
      }),
      "DEVICE_KEY_LOST"
    );
  });

  it("6. maps invalid crypto signatures deterministically", async () => {
    const op = operation();
    expectCode(
      await enforce(op, {
        registry: rejectingRegistry("SIGNATURE_INVALID"),
        signedOperation: signed(op),
      }),
      "DEVICE_SIGNATURE_INVALID"
    );
  });

  it("7. accepts a fully bound registered-device operation", async () => {
    const op = operation();
    const result = await enforce(op, {
      registry: acceptingRegistry(),
      signedOperation: signed(op),
    });
    expect(result.ok).toBe(true);
    expect(result.ok && Object.isFrozen(result.value)).toBe(true);
  });

  it("8. rejects unsupported signature versions before registry lookup", async () => {
    const op = operation();
    expectCode(
      await enforce(op, {
        registry: acceptingRegistry(),
        signedOperation: signed(op, { signatureVersion: 2 }),
      }),
      "DEVICE_SIGNATURE_INVALID"
    );
  });
});

describe("Phase 13.4 — gateway enforcement", () => {
  it("9. rejects unsigned operations before the sequencer", async () => {
    const fixture = await gatewayFixture();
    expectCode(await receive(fixture, operation(), undefined), "DEVICE_SIGNATURE_REQUIRED");
    expect(fixture.sequencerCalls()).toBe(0);
  });

  it("10. rejects unknown keys before the sequencer", async () => {
    const fixture = await gatewayFixture(rejectingRegistry("DEVICE_KEY_UNKNOWN"));
    const op = operation();
    expectCode(await receive(fixture, op, signed(op)), "DEVICE_KEY_UNKNOWN");
    expect(fixture.sequencerCalls()).toBe(0);
  });

  it("11. rejects an account binding mismatch", async () => {
    const fixture = await gatewayFixture();
    const op = operation();
    expectCode(
      await receive(fixture, op, signed(op, { accountId: "other-account" })),
      "DEVICE_BINDING_MISMATCH"
    );
  });

  it("12. rejects an actor binding mismatch", async () => {
    const fixture = await gatewayFixture();
    const op = operation();
    expectCode(
      await receive(fixture, op, signed(op, { actorId: "other-actor" })),
      "DEVICE_BINDING_MISMATCH"
    );
  });

  it("13. rejects a project binding mismatch", async () => {
    const fixture = await gatewayFixture();
    const op = operation();
    expectCode(
      await receive(fixture, op, signed(op, { projectId: "other-project" })),
      "DEVICE_BINDING_MISMATCH"
    );
  });

  it("14. rejects a session binding mismatch", async () => {
    const fixture = await gatewayFixture();
    const op = operation();
    expectCode(
      await receive(fixture, op, signed(op, { sessionId: "other-session" })),
      "DEVICE_BINDING_MISMATCH"
    );
  });

  it("15. rejects an operation-id binding mismatch", async () => {
    const fixture = await gatewayFixture();
    const op = operation();
    expectCode(
      await receive(fixture, op, signed(op, { operationId: "other-operation" })),
      "DEVICE_BINDING_MISMATCH"
    );
  });

  it("16. rejects a client-sequence binding mismatch", async () => {
    const fixture = await gatewayFixture();
    const op = operation();
    expectCode(
      await receive(
        fixture,
        op,
        signed(op, { clientSequence: op.clientSequence + 1 })
      ),
      "DEVICE_BINDING_MISMATCH"
    );
  });

  it("17. rejects an operation-fingerprint binding mismatch", async () => {
    const fixture = await gatewayFixture();
    const op = operation();
    expectCode(
      await receive(
        fixture,
        op,
        signed(op, { payloadFingerprint: "sha256:tampered" })
      ),
      "DEVICE_BINDING_MISMATCH"
    );
  });

  it("18. sends a verified capability into the sequencer", async () => {
    const fixture = await gatewayFixture();
    const op = operation();
    const result = await receive(fixture, op, signed(op));
    expect(result.ok).toBe(true);
    expect(fixture.sequencerCalls()).toBe(1);
  });

  it("19. writes only a sanitized rejection audit", async () => {
    const fixture = await gatewayFixture(
      rejectingRegistry("SIGNATURE_INVALID")
    );
    const op = operation();
    const secret = "secret-signature-private-nonce";
    await receive(fixture, op, signed(op, {}, secret));
    const events =
      await fixture.repositoryHarness.repository.listAuditEvents(PROJECT_ID);
    const rejected = events.find((event) => event.action === "operation.rejected");
    expect(rejected?.metadata).toEqual({
      code: "DEVICE_SIGNATURE_INVALID",
      clientSequence: op.clientSequence,
    });
    expect(JSON.stringify(rejected)).not.toContain(secret);
  });

  it("20. never ACKs, broadcasts, or fans out a rejected operation", async () => {
    const fixture = await gatewayFixture();
    await receive(fixture, operation(), undefined);
    expect(fixture.socket.frames().some((frame) => frame.type === "ack")).toBe(false);
    expect(fixture.socket.frames().some((frame) => frame.type === "operation")).toBe(false);
    expect(fixture.published).toHaveLength(0);
  });
});

describe("Phase 13.4 — sequencer capability and no side effects", () => {
  it("21. rejects a missing verified-operation capability", async () => {
    await expectSequencerRejectedWithoutMutation({
      operation: operation(),
      capability: undefined,
    });
  });

  it("22. rejects a client boolean posing as verification", async () => {
    await expectSequencerRejectedWithoutMutation({
      operation: operation(),
      capability: true,
    });
  });

  it("23. rejects a frozen lookalike capability", async () => {
    const op = operation();
    await expectSequencerRejectedWithoutMutation({
      operation: op,
      capability: Object.freeze({
        accountId: String(ACCOUNT),
        actorId: String(op.actorId),
        operationFingerprint: op.contentFingerprint,
      }),
    });
  });

  it("24. rejects a capability used by another account", async () => {
    const op = operation();
    const capability = await trustedCapability(op);
    await expectSequencerRejectedWithoutMutation({
      principal: Object.freeze({
        ...PRINCIPAL,
        accountId: asCollaborationAccountId("other-account"),
      }),
      operation: op,
      capability,
    });
  });

  it("25. rejects a capability rebound to another actor", async () => {
    const op = operation();
    const capability = await trustedCapability(op);
    const changed = Object.freeze({ ...op, actorId: "other-actor" }) as typeof op;
    await expectSequencerRejectedWithoutMutation({
      operation: changed,
      capability,
    });
  });

  it("26. rejects a capability rebound to another project", async () => {
    const op = operation();
    const capability = await trustedCapability(op);
    const changed = Object.freeze({ ...op, projectId: "other-project" }) as typeof op;
    await expectSequencerRejectedWithoutMutation({
      operation: changed,
      capability,
    });
  });

  it("27. rejects a capability rebound to another session", async () => {
    const op = operation();
    const capability = await trustedCapability(op);
    const changed = Object.freeze({ ...op, sessionId: "other-session" }) as typeof op;
    await expectSequencerRejectedWithoutMutation({
      operation: changed,
      capability,
    });
  });

  it("28. rejects a capability rebound to another operation id", async () => {
    const op = operation();
    const capability = await trustedCapability(op);
    const changed = Object.freeze({ ...op, id: "other-operation" }) as typeof op;
    await expectSequencerRejectedWithoutMutation({
      operation: changed,
      capability,
    });
  });

  it("29. rejects a capability rebound to another sequence", async () => {
    const op = operation();
    const capability = await trustedCapability(op);
    const changed = Object.freeze({
      ...op,
      clientSequence: op.clientSequence + 1,
    }) as typeof op;
    await expectSequencerRejectedWithoutMutation({
      operation: changed,
      capability,
    });
  });

  it("30. rejects a capability rebound to another fingerprint", async () => {
    const op = operation();
    const capability = await trustedCapability(op);
    const changed = Object.freeze({
      ...op,
      contentFingerprint: "sha256:other",
    }) as typeof op;
    await expectSequencerRejectedWithoutMutation({
      operation: changed,
      capability,
    });
  });
});

describe("Phase 13.4 — lifecycle, retry, reconnect, and audit", () => {
  it("31. accepts a valid active device operation", async () => {
    const op = operation();
    expect(
      (
        await enforce(op, {
          registry: acceptingRegistry(DeviceKeyState.ACTIVE),
          signedOperation: signed(op),
        })
      ).ok
    ).toBe(true);
  });

  it("32. accepts a valid retiring device operation", async () => {
    const op = operation();
    expect(
      (
        await enforce(op, {
          registry: acceptingRegistry(DeviceKeyState.RETIRING),
          signedOperation: signed(op),
        })
      ).ok
    ).toBe(true);
  });

  it("33. accepts revoked-key history at the registry cutoff", async () => {
    const op = operation({ sequence: 1 });
    expect(
      (
        await enforce(op, {
          registry: acceptingRegistry(DeviceKeyState.REVOKED),
          signedOperation: signed(op),
        })
      ).ok
    ).toBe(true);
  });

  it("34. accepts lost-key history at the registry cutoff", async () => {
    const op = operation({ sequence: 1 });
    expect(
      (
        await enforce(op, {
          registry: acceptingRegistry(DeviceKeyState.LOST),
          signedOperation: signed(op),
        })
      ).ok
    ).toBe(true);
  });

  it("35. rejects revoked-key operations after cutoff", async () => {
    const op = operation({ sequence: 2 });
    expectCode(
      await enforce(op, {
        registry: rejectingRegistry("DEVICE_KEY_REVOKED"),
        signedOperation: signed(op),
      }),
      "DEVICE_KEY_REVOKED"
    );
  });

  it("36. rejects lost-key operations after cutoff", async () => {
    const op = operation({ sequence: 2 });
    expectCode(
      await enforce(op, {
        registry: rejectingRegistry("DEVICE_KEY_LOST"),
        signedOperation: signed(op),
      }),
      "DEVICE_KEY_LOST"
    );
  });

  it("37. retries the same signed operation without a duplicate commit", async () => {
    const fixture = await gatewayFixture();
    const op = operation();
    const signedOperation = signed(op);
    expect((await receive(fixture, op, signedOperation, 30)).ok).toBe(true);
    expect((await receive(fixture, op, signedOperation, 31)).ok).toBe(true);
    expect(fixture.repositoryHarness.snapshot().operations).toHaveLength(1);
  });

  it("38. reconnects and replays the same signature without a duplicate commit", async () => {
    const fixture = await gatewayFixture();
    const op = operation();
    const signedOperation = signed(op);
    await receive(fixture, op, signedOperation, 32);
    const replacement = peer("phase134-reconnected");
    const opened = await fixture.gateway.open({
      peer: replacement.peer,
      credential: { scheme: "bearer", value: "phase134-token" },
      hello: {
        type: "hello",
        protocolVersion: COLLABORATION_PROTOCOL_VERSION,
        projectId: PROJECT_ID,
        sessionId: SESSION_A,
        lastServerSequence: 1,
      },
      nowUnixMs: NOW + 33,
      auditEventId: audit(33),
    });
    expect(opened.ok).toBe(true);
    await receive(fixture, op, signedOperation, 34);
    expect(fixture.repositoryHarness.snapshot().operations).toHaveLength(1);
  });

  it("39. issues an immutable process-local capability", async () => {
    const op = operation();
    const capability = await trustedCapability(op);
    expect(Object.isFrozen(capability)).toBe(true);
    expect(isVerifiedDeviceOperationFor(capability, PRINCIPAL, op)).toBe(true);
    expect(
      isVerifiedDeviceOperationFor(Object.freeze({ ...capability }), PRINCIPAL, op)
    ).toBe(false);
  });

  it("40. builds a minimal sanitized rejection audit contract", () => {
    const op = operation();
    const event = createDeviceTrustRejectionAudit({
      id: audit(40),
      principal: PRINCIPAL,
      projectId: PROJECT_ID,
      operation: op,
      code: "DEVICE_SIGNATURE_INVALID",
      nowUnixMs: NOW,
    });
    expect(Object.keys(event.metadata).sort()).toEqual([
      "clientSequence",
      "code",
    ]);
    expect(JSON.stringify(event)).not.toMatch(
      /"signature"|"nonce"|"jwk"|"private"/iu
    );
  });

  it("41. never persists signature, nonce, JWK, or private material in rejection audit", async () => {
    const fixture = await gatewayFixture(
      rejectingRegistry("SIGNATURE_INVALID")
    );
    const op = operation();
    await receive(
      fixture,
      op,
      signed(op, {}, "signature-nonce-jwk-private-material"),
      41
    );
    const events =
      await fixture.repositoryHarness.repository.listAuditEvents(PROJECT_ID);
    const rejected = events.find((event) => event.action === "operation.rejected");
    expect(JSON.stringify(rejected)).not.toMatch(/nonce|jwk|private-material/iu);
    expect(rejected?.metadata.code).toBe("DEVICE_SIGNATURE_INVALID");
  });

  it("42. leaves every canonical side effect unchanged after rejection", async () => {
    const fixture = await gatewayFixture();
    const beforeProject =
      await fixture.repositoryHarness.repository.getProject(PROJECT_ID);
    const beforeHead = await fixture.projection.head(PROJECT_ID);
    await receive(fixture, operation(), undefined, 42);
    const afterProject =
      await fixture.repositoryHarness.repository.getProject(PROJECT_ID);
    expect(fixture.repositoryHarness.snapshot().operations).toHaveLength(0);
    expect(afterProject?.headRevision).toBe(beforeProject?.headRevision);
    expect(afterProject?.lastServerSequence).toBe(
      beforeProject?.lastServerSequence
    );
    expect(await fixture.projection.head(PROJECT_ID)).toEqual(beforeHead);
    expect(fixture.published).toHaveLength(0);
    expect(fixture.socket.frames().some((frame) => frame.type === "ack")).toBe(false);
  });
});
