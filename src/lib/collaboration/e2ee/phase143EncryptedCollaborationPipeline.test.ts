import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  CollaborationOperation,
  CollaborationProjectId,
  CollaborationSessionId,
} from "../types";
import {
  DeviceKeyState,
  WebCryptoSigner,
  asDeviceKeyId,
} from "../deviceTrust";
import {
  OpenMlsDeviceCredentialProvider,
} from "./deviceCredential";
import {
  EncryptedOutbox,
} from "./encryptedOutbox";
import {
  canonicalEncryptedEnvelopeSignaturePayload,
  ciphertextFromBase64Url,
  computeCiphertextFingerprint,
  encryptOperationForSend,
  receiveEncryptedOperation,
  type EncryptedOperationEnvelope,
  type EncryptedOperationRouting,
  type MlsApplicationCipher,
} from "./encryptedOperationPipeline";
import {
  createEncryptedCheckpoint,
  restoreEncryptedCheckpoint,
} from "./encryptedCheckpoint";
import { createClientProjectionBridge } from "./clientProjectionBridge";
import { OpenMlsGroupClient } from "./openMlsGroupClient";
import {
  loadOpenMlsWasm,
  type OpenMlsWasmModule,
} from "./openMlsWasmLoader";
import {
  asMlsEpoch,
  asMlsGroupId,
  MLS_CIPHER_SUITE_ID,
} from "./types";
import {
  createBlindEncryptedCollaborationSequencer,
  createBlindEncryptedCheckpointStore,
} from "../../../server/collaboration/sequencer";
import {
  validateBlindEncryptedEnvelope,
} from "../../../server/collaboration/gateway";
import type {
  AuthenticatedCollaborationPrincipal,
} from "../../../server/collaboration/types";

const PROJECT_ID = "project-phase143" as CollaborationProjectId;
const SESSION_ID = "session-phase143" as CollaborationSessionId;
const GROUP_ID = asMlsGroupId("mlsgroupid_phase143");
const DEVICE_KEY_ID = asDeviceKeyId("device-phase143");
const encoder = new TextEncoder();

function unsigned(
  envelope: EncryptedOperationEnvelope
): Omit<EncryptedOperationEnvelope, "deviceSignature"> {
  return {
    routing: envelope.routing,
    ciphertext: envelope.ciphertext,
    ciphertextByteLength: envelope.ciphertextByteLength,
    ciphertextFingerprint: envelope.ciphertextFingerprint,
    signatureVersion: envelope.signatureVersion,
  };
}

async function importRealWasm(): Promise<OpenMlsWasmModule> {
  const bindings = await import(
    "./openmls-wasm/pkg/white_box_openmls_device_credentials.js"
  );
  const bytes = await readFile(
    new URL(
      "./openmls-wasm/pkg/white_box_openmls_device_credentials_bg.wasm",
      import.meta.url
    )
  );
  await bindings.default({ module_or_path: bytes });
  return bindings;
}

function provider(): OpenMlsDeviceCredentialProvider {
  return new OpenMlsDeviceCredentialProvider(() =>
    loadOpenMlsWasm({
      allowNodeTestRuntime: true,
      importer: importRealWasm,
    })
  );
}

function operation(
  operationId = "operation-phase143",
  clientSequence = 1
): CollaborationOperation {
  return Object.freeze({
    protocolVersion: 1,
    id: operationId,
    projectId: PROJECT_ID,
    sessionId: SESSION_ID,
    actorId: "actor-phase143",
    clientSequence,
    baseRevision: 0,
    lamport: clientSequence,
    vectorClock: { "actor-phase143": clientSequence },
    kind: "comment",
    scope: {
      kind: "comment",
      entityIds: [],
      measureIds: [],
      mutation: "insert",
    },
    payload: { text: "encrypted value" },
    createdAtUnixMs: 1_750_000_000_000 + clientSequence,
    contentFingerprint: `plaintext-hidden-${String(clientSequence)}`,
  }) as unknown as CollaborationOperation;
}

function routing(
  target = operation(),
  contentType: "operation" | "checkpoint" = "operation"
): EncryptedOperationRouting {
  return Object.freeze({
    encryptionMode: "mls-e2ee",
    protocolVersion: 1,
    cipherSuiteId: MLS_CIPHER_SUITE_ID,
    projectId: PROJECT_ID,
    sessionId: SESSION_ID,
    groupId: GROUP_ID,
    epoch: asMlsEpoch(7),
    operationId: String(target.id),
    actorId: String(target.actorId),
    accountId: "account-phase143",
    deviceKeyId: DEVICE_KEY_ID,
    clientSequence: target.clientSequence,
    createdAtUnixMs: target.createdAtUnixMs,
    contentType,
  });
}

class DeterministicTestCipher implements MlsApplicationCipher {
  protectCalls = 0;
  unprotectCalls = 0;
  readonly #aad = new Map<string, Uint8Array>();

  async protectApplicationMessage(input: {
    plaintext: Uint8Array;
    authenticatedData: Uint8Array;
  }): Promise<Uint8Array> {
    this.protectCalls += 1;
    const ciphertext = Uint8Array.from(input.plaintext, (byte) => byte ^ 0xa5);
    this.#aad.set([...ciphertext].join(","), Uint8Array.from(input.authenticatedData));
    return ciphertext;
  }

  async unprotectApplicationMessage(input: {
    privateMessage: Uint8Array;
  }): Promise<{
    plaintext: Uint8Array;
    authenticatedData: Uint8Array;
    epoch: number;
  }> {
    this.unprotectCalls += 1;
    const key = [...input.privateMessage].join(",");
    const aad = this.#aad.get(key);
    if (!aad) throw new Error("TEST_CIPHERTEXT_UNKNOWN");
    return {
      plaintext: Uint8Array.from(input.privateMessage, (byte) => byte ^ 0xa5),
      authenticatedData: Uint8Array.from(aad),
      epoch: 7,
    };
  }
}

function principal(): AuthenticatedCollaborationPrincipal {
  return Object.freeze({
    accountId: "account-phase143",
    actorId: "actor-phase143",
    authSessionId: "auth-session-phase143",
    displayName: "Phase 14.3",
    authenticatedAtUnixMs: 1,
    expiresAtUnixMs: Number.MAX_SAFE_INTEGER,
  }) as AuthenticatedCollaborationPrincipal;
}

async function encryptedFixture(input?: {
  operation?: CollaborationOperation;
  cipher?: DeterministicTestCipher;
  signer?: WebCryptoSigner;
  outbox?: EncryptedOutbox;
}) {
  const target = input?.operation ?? operation();
  const cipher = input?.cipher ?? new DeterministicTestCipher();
  const signer =
    input?.signer ?? (await WebCryptoSigner.generate(DEVICE_KEY_ID));
  const outbox = input?.outbox ?? new EncryptedOutbox();
  const envelope = await encryptOperationForSend({
    operation: target,
    routing: routing(target),
    groupHandle: "test-group",
    cipher,
    signer,
    outbox,
    keyState: DeviceKeyState.ACTIVE,
  });
  return { target, cipher, signer, outbox, envelope };
}

let aliceCredential: Awaited<
  ReturnType<OpenMlsDeviceCredentialProvider["createDeviceCredential"]>
>;
let bobCredential: typeof aliceCredential;
let charlieCredential: typeof aliceCredential;
let alice: OpenMlsGroupClient;
let bob: OpenMlsGroupClient;
let charlie: OpenMlsGroupClient;
let aliceGroup: ReturnType<OpenMlsGroupClient["createGroup"]>;
let bobGroup: ReturnType<OpenMlsGroupClient["createGroup"]>;
let charlieGroup: ReturnType<OpenMlsGroupClient["createGroup"]>;
let firstAdd: ReturnType<OpenMlsGroupClient["addMember"]>;
let secondAdd: ReturnType<OpenMlsGroupClient["addMember"]>;
let staleCiphertext: Uint8Array;
let protectedMessage: Uint8Array;
let openedMessage: Awaited<
  ReturnType<OpenMlsGroupClient["unprotectApplicationMessage"]>
>;

beforeAll(async () => {
  const aliceProvider = provider();
  const bobProvider = provider();
  const charlieProvider = provider();
  [aliceCredential, bobCredential, charlieCredential] = await Promise.all([
    aliceProvider.createDeviceCredential({
      identity: "white-box-mls-device/v1\u0000alice",
    }),
    bobProvider.createDeviceCredential({
      identity: "white-box-mls-device/v1\u0000bob",
    }),
    charlieProvider.createDeviceCredential({
      identity: "white-box-mls-device/v1\u0000charlie",
    }),
  ]);
  [alice, bob, charlie] = await Promise.all([
    OpenMlsGroupClient.create(aliceCredential.handle, {
      allowNodeTestRuntime: true,
    }),
    OpenMlsGroupClient.create(bobCredential.handle, {
      allowNodeTestRuntime: true,
    }),
    OpenMlsGroupClient.create(charlieCredential.handle, {
      allowNodeTestRuntime: true,
    }),
  ]);
  aliceGroup = alice.createGroup();
  firstAdd = alice.addMember(aliceGroup.handle, bobCredential.keyPackage.encoded);
  bobGroup = bob.joinGroup(firstAdd.welcome);
  staleCiphertext = await alice.protectApplicationMessage({
    groupHandle: aliceGroup.handle,
    plaintext: encoder.encode("stale"),
    authenticatedData: encoder.encode("stale-aad"),
  });
  secondAdd = alice.addMember(
    aliceGroup.handle,
    charlieCredential.keyPackage.encoded
  );
  bob.processCommit(bobGroup.handle, secondAdd.commit);
  charlieGroup = charlie.joinGroup(secondAdd.welcome);
  protectedMessage = await alice.protectApplicationMessage({
    groupHandle: aliceGroup.handle,
    plaintext: encoder.encode("operation-bytes"),
    authenticatedData: encoder.encode("routing-aad"),
  });
  openedMessage = await bob.unprotectApplicationMessage({
    groupHandle: bobGroup.handle,
    privateMessage: protectedMessage,
  });
});

afterAll(async () => {
  alice.disposeGroup(aliceGroup.handle);
  bob.disposeGroup(bobGroup.handle);
  charlie.disposeGroup(charlieGroup.handle);
});

describe("Phase 14.3 encrypted collaboration pipeline", () => {
  it("1. creates a real OpenMLS group", () => {
    expect(aliceGroup.handle).toMatch(/^mlsgroup_[a-f0-9]{32}$/u);
  });

  it("2. fixes the group ciphersuite to 0x0001", () => {
    expect(MLS_CIPHER_SUITE_ID).toBe(0x0001);
  });

  it("3. adds a member and emits a commit", () => {
    expect(firstAdd.commit.byteLength).toBeGreaterThan(0);
  });

  it("4. emits a Welcome for the added member", () => {
    expect(firstAdd.welcome.byteLength).toBeGreaterThan(0);
  });

  it("5. joins from Welcome with the same group id", () => {
    expect(bobGroup.groupId).toBe(aliceGroup.groupId);
  });

  it("6. advances and synchronizes epochs through commit processing", () => {
    expect([
      alice.currentEpoch(aliceGroup.handle),
      bob.currentEpoch(bobGroup.handle),
      charlie.currentEpoch(charlieGroup.handle),
    ]).toEqual([2, 2, 2]);
  });

  it("7. protects application bytes as a private MLS message", () => {
    expect(protectedMessage.byteLength).toBeGreaterThan("operation-bytes".length);
  });

  it("8. unprotects the application operation bytes", () => {
    expect(new TextDecoder().decode(openedMessage.plaintext)).toBe(
      "operation-bytes"
    );
  });

  it("9. authenticates and returns MLS authenticated data", () => {
    expect(new TextDecoder().decode(openedMessage.authenticatedData)).toBe(
      "routing-aad"
    );
  });

  it("10. reports the protected message epoch", () => {
    expect(openedMessage.epoch).toBe(2);
  });

  it("11. rejects an invalid group handle with a typed error", async () => {
    await expect(
      alice.protectApplicationMessage({
        groupHandle: "mlsgroup_invalid",
        plaintext: encoder.encode("x"),
        authenticatedData: encoder.encode("aad"),
      })
    ).rejects.toThrow(/MLS_GROUP_HANDLE_INVALID/u);
  });

  it("12. rejects a private message from the wrong epoch", async () => {
    await expect(
      bob.unprotectApplicationMessage({
        groupHandle: bobGroup.handle,
        privateMessage: staleCiphertext,
      })
    ).rejects.toThrow(/MLS_EPOCH_MISMATCH/u);
  });

  it("13. signs the complete outer encrypted envelope", async () => {
    const fixture = await encryptedFixture();
    expect(
      await fixture.signer.verifyCanonicalPayload({
        payload: canonicalEncryptedEnvelopeSignaturePayload(
          unsigned(fixture.envelope)
        ),
        signature: fixture.envelope.deviceSignature,
      })
    ).toBe(true);
  });

  it("14. uses a 256-bit SHA-256 ciphertext fingerprint", async () => {
    const { envelope } = await encryptedFixture();
    expect(envelope.ciphertextFingerprint).toMatch(/^sha256-[a-f0-9]{64}$/u);
  });

  it("15. binds routing metadata into the Device Trust signature", async () => {
    const fixture = await encryptedFixture();
    const tampered = {
      ...fixture.envelope,
      routing: { ...fixture.envelope.routing, epoch: asMlsEpoch(8) },
    };
    const tamperedUnsigned = unsigned(tampered);
    expect(
      await fixture.signer.verifyCanonicalPayload({
        payload: canonicalEncryptedEnvelopeSignaturePayload(tamperedUnsigned),
        signature: fixture.envelope.deviceSignature,
      })
    ).toBe(false);
  });

  it("16. detects ciphertext tampering by SHA-256", async () => {
    const { envelope } = await encryptedFixture();
    const bytes = ciphertextFromBase64Url(envelope.ciphertext);
    bytes[0] ^= 1;
    expect(await computeCiphertextFingerprint(bytes)).not.toBe(
      envelope.ciphertextFingerprint
    );
  });

  it("17. rejects a tampered outer signature", async () => {
    const fixture = await encryptedFixture();
    await expect(
      receiveEncryptedOperation({
        envelope: { ...fixture.envelope, deviceSignature: "invalid" },
        expected: routing(),
        groupHandle: "test-group",
        cipher: fixture.cipher,
        verifier: fixture.signer,
        project: () => {},
      })
    ).rejects.toThrow("E2EE_DEVICE_SIGNATURE_INVALID");
  });

  it("18. rejects ciphertext substitution before MLS unprotect", async () => {
    const fixture = await encryptedFixture();
    const substituted = {
      ...fixture.envelope,
      ciphertext: fixture.envelope.ciphertext.slice(0, -1) + "A",
    };
    await expect(
      receiveEncryptedOperation({
        envelope: substituted,
        expected: routing(),
        groupHandle: "test-group",
        cipher: fixture.cipher,
        verifier: fixture.signer,
        project: () => {},
      })
    ).rejects.toThrow();
    expect(fixture.cipher.unprotectCalls).toBe(0);
  });

  it("19. blind gateway accepts a valid signed envelope", async () => {
    const fixture = await encryptedFixture();
    const result = await validateBlindEncryptedEnvelope({
      envelope: fixture.envelope,
      principal: principal(),
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      maxCiphertextBytes: 1_000_000,
      verifyDeviceSignature: async ({ canonicalPayload }) =>
        fixture.signer.verifyCanonicalPayload({
          payload: canonicalPayload,
          signature: fixture.envelope.deviceSignature,
        }),
    });
    expect(result.ok).toBe(true);
  });

  it("20. blind gateway rejects a wrong project binding", async () => {
    const fixture = await encryptedFixture();
    const result = await validateBlindEncryptedEnvelope({
      envelope: fixture.envelope,
      principal: principal(),
      projectId: "project-other" as CollaborationProjectId,
      sessionId: SESSION_ID,
      maxCiphertextBytes: 1_000_000,
      verifyDeviceSignature: async () => true,
    });
    expect(result.ok).toBe(false);
  });

  it("21. blind gateway rejects ciphertext over the bound", async () => {
    const fixture = await encryptedFixture();
    const result = await validateBlindEncryptedEnvelope({
      envelope: fixture.envelope,
      principal: principal(),
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      maxCiphertextBytes: 1,
      verifyDeviceSignature: async () => true,
    });
    expect(result.ok).toBe(false);
  });

  it("22. blind gateway rejects a fingerprint mismatch", async () => {
    const fixture = await encryptedFixture();
    const result = await validateBlindEncryptedEnvelope({
      envelope: {
        ...fixture.envelope,
        ciphertextFingerprint: `sha256-${"0".repeat(64)}` as never,
      },
      principal: principal(),
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      maxCiphertextBytes: 1_000_000,
      verifyDeviceSignature: async () => true,
    });
    expect(result.ok).toBe(false);
  });

  it("23. blind gateway rejects an invalid device signature", async () => {
    const fixture = await encryptedFixture();
    const result = await validateBlindEncryptedEnvelope({
      envelope: fixture.envelope,
      principal: principal(),
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      maxCiphertextBytes: 1_000_000,
      verifyDeviceSignature: async () => false,
    });
    expect(result.ok && result.value).toBe(false);
  });

  it("24. blind gateway validation never decrypts application bytes", async () => {
    const fixture = await encryptedFixture();
    await validateBlindEncryptedEnvelope({
      envelope: fixture.envelope,
      principal: principal(),
      projectId: PROJECT_ID,
      sessionId: SESSION_ID,
      maxCiphertextBytes: 1_000_000,
      verifyDeviceSignature: async () => true,
    });
    expect(fixture.cipher.unprotectCalls).toBe(0);
  });

  it("25. blind sequencer assigns an authoritative sequence", async () => {
    const fixture = await encryptedFixture();
    const result = await createBlindEncryptedCollaborationSequencer().sequence({
      envelope: fixture.envelope,
      nowUnixMs: 10,
    });
    expect(result.ok && result.value.record.serverSequence).toBe(1);
  });

  it("26. exact retry returns the original sequence", async () => {
    const fixture = await encryptedFixture();
    const sequencer = createBlindEncryptedCollaborationSequencer();
    await sequencer.sequence({ envelope: fixture.envelope, nowUnixMs: 10 });
    const retry = await sequencer.sequence({
      envelope: fixture.envelope,
      nowUnixMs: 11,
    });
    expect(retry.ok && [retry.value.record.serverSequence, retry.value.duplicate])
      .toEqual([1, true]);
    const resent = await encryptOperationForSend({
      operation: fixture.target,
      routing: routing(fixture.target),
      groupHandle: "test-group",
      cipher: fixture.cipher,
      signer: fixture.signer,
      outbox: fixture.outbox,
    });
    expect(resent).toBe(fixture.envelope);
    expect(fixture.cipher.protectCalls).toBe(1);
  });

  it("27. conflicting operation-id retry is rejected", async () => {
    const fixture = await encryptedFixture();
    const sequencer = createBlindEncryptedCollaborationSequencer();
    await sequencer.sequence({ envelope: fixture.envelope, nowUnixMs: 10 });
    const conflict = await sequencer.sequence({
      envelope: { ...fixture.envelope, deviceSignature: "different" },
      nowUnixMs: 11,
    });
    expect(conflict.ok).toBe(false);
    await expect(
      encryptOperationForSend({
        operation: fixture.target,
        routing: {
          ...routing(fixture.target),
          groupId: asMlsGroupId("conflict-group-id"),
        },
        groupHandle: "test-group",
        cipher: fixture.cipher,
        signer: fixture.signer,
        outbox: fixture.outbox,
      })
    ).rejects.toThrow("E2EE_CONFLICTING_RETRY");
    expect(fixture.cipher.protectCalls).toBe(1);
  });

  it("28. conflicting actor sequence is rejected", async () => {
    const first = await encryptedFixture();
    const secondOperation = operation("operation-phase143-second", 1);
    const second = await encryptedFixture({ operation: secondOperation });
    const sequencer = createBlindEncryptedCollaborationSequencer();
    await sequencer.sequence({ envelope: first.envelope, nowUnixMs: 10 });
    expect(
      (
        await sequencer.sequence({
          envelope: second.envelope,
          nowUnixMs: 11,
        })
      ).ok
    ).toBe(false);
  });

  it("29. out-of-order replay is rejected", async () => {
    const high = await encryptedFixture({
      operation: operation("operation-high", 2),
    });
    const low = await encryptedFixture({
      operation: operation("operation-low", 1),
    });
    const sequencer = createBlindEncryptedCollaborationSequencer();
    await sequencer.sequence({ envelope: high.envelope, nowUnixMs: 10 });
    expect(
      (await sequencer.sequence({ envelope: low.envelope, nowUnixMs: 11 })).ok
    ).toBe(false);
  });

  it("30. blind storage preserves the exact encrypted envelope", async () => {
    const fixture = await encryptedFixture();
    const sequencer = createBlindEncryptedCollaborationSequencer();
    await sequencer.sequence({ envelope: fixture.envelope, nowUnixMs: 10 });
    expect(sequencer.records(PROJECT_ID)[0]?.envelope).toBe(fixture.envelope);
  });

  it("31. receive verifies signature before unprotect", async () => {
    const fixture = await encryptedFixture();
    await expect(
      receiveEncryptedOperation({
        envelope: { ...fixture.envelope, deviceSignature: "bad" },
        expected: routing(),
        groupHandle: "test-group",
        cipher: fixture.cipher,
        verifier: fixture.signer,
        project: () => {},
      })
    ).rejects.toThrow();
    expect(fixture.cipher.unprotectCalls).toBe(0);
  });

  it("32. receive verifies fingerprint before unprotect", async () => {
    const fixture = await encryptedFixture();
    const bad = {
      ...fixture.envelope,
      ciphertextFingerprint: `sha256-${"1".repeat(64)}` as never,
    };
    const badUnsigned = unsigned(bad);
    const signed = {
      ...bad,
      deviceSignature: await fixture.signer.signCanonicalPayload({
        payload: canonicalEncryptedEnvelopeSignaturePayload(badUnsigned),
      }),
    };
    await expect(
      receiveEncryptedOperation({
        envelope: signed,
        expected: routing(),
        groupHandle: "test-group",
        cipher: fixture.cipher,
        verifier: fixture.signer,
        project: () => {},
      })
    ).rejects.toThrow("E2EE_CIPHERTEXT_FINGERPRINT_INVALID");
    expect(fixture.cipher.unprotectCalls).toBe(0);
  });

  it("33. receive compares authenticated routing before projection", async () => {
    const fixture = await encryptedFixture();
    const badCipher: MlsApplicationCipher = {
      protectApplicationMessage: (value) =>
        fixture.cipher.protectApplicationMessage(value),
      unprotectApplicationMessage: async (value) => ({
        ...(await fixture.cipher.unprotectApplicationMessage(value)),
        authenticatedData: encoder.encode("wrong"),
      }),
    };
    let projected = 0;
    await expect(
      receiveEncryptedOperation({
        envelope: fixture.envelope,
        expected: routing(),
        groupHandle: "test-group",
        cipher: badCipher,
        verifier: fixture.signer,
        project: () => {
          projected += 1;
        },
      })
    ).rejects.toThrow("E2EE_AUTHENTICATED_ROUTING_MISMATCH");
    expect(projected).toBe(0);
  });

  it("34. receive decrypts before deterministic projection", async () => {
    const fixture = await encryptedFixture();
    const events: string[] = [];
    const cipher: MlsApplicationCipher = {
      protectApplicationMessage: (value) =>
        fixture.cipher.protectApplicationMessage(value),
      unprotectApplicationMessage: async (value) => {
        events.push("decrypt");
        return fixture.cipher.unprotectApplicationMessage(value);
      },
    };
    await receiveEncryptedOperation({
      envelope: fixture.envelope,
      expected: routing(),
      groupHandle: "test-group",
      cipher,
      verifier: fixture.signer,
      project: () => {
        events.push("project");
      },
    });
    expect(events).toEqual(["decrypt", "project"]);
  });

  it("35. projection bridge orders projection before merge", async () => {
    const events: string[] = [];
    const bridge = createClientProjectionBridge({
      projection: {
        project: () => {
          events.push("project");
        },
      },
      merge: () => {
        events.push("merge");
      },
    });
    await bridge.apply(operation());
    expect(events).toEqual(["project", "merge"]);
  });

  it("36. creates an MLS-protected encrypted checkpoint", async () => {
    const signer = await WebCryptoSigner.generate(DEVICE_KEY_ID);
    const cipher = new DeterministicTestCipher();
    const checkpoint = await createEncryptedCheckpoint({
      checkpoint: { revision: 9 },
      routing: routing(operation(), "checkpoint"),
      groupHandle: "test-group",
      cipher,
      signer,
      outbox: new EncryptedOutbox(),
    });
    expect(checkpoint.routing.contentType).toBe("checkpoint");
  });

  it("37. stores the opaque checkpoint envelope unchanged", async () => {
    const signer = await WebCryptoSigner.generate(DEVICE_KEY_ID);
    const cipher = new DeterministicTestCipher();
    const outbox = new EncryptedOutbox();
    const checkpoint = await createEncryptedCheckpoint({
      checkpoint: { revision: 9 },
      routing: routing(operation(), "checkpoint"),
      groupHandle: "test-group",
      cipher,
      signer,
      outbox,
    });
    const stored = createBlindEncryptedCheckpointStore().store({
      envelope: checkpoint,
      serverSequence: 12,
      nowUnixMs: 20,
    });
    expect(outbox.entries()[0]?.envelope).toBe(checkpoint);
    expect(stored.envelope).toBe(checkpoint);
  });

  it("38. decrypts an encrypted checkpoint before restore", async () => {
    const signer = await WebCryptoSigner.generate(DEVICE_KEY_ID);
    const cipher = new DeterministicTestCipher();
    const envelope = await createEncryptedCheckpoint({
      checkpoint: { revision: 9 },
      routing: routing(operation(), "checkpoint"),
      groupHandle: "test-group",
      cipher,
      signer,
      outbox: new EncryptedOutbox(),
    });
    let restored = 0;
    await restoreEncryptedCheckpoint<{ revision: number }>({
      envelope,
      expected: routing(operation(), "checkpoint"),
      groupHandle: "test-group",
      cipher,
      verifier: signer,
      restore: (checkpoint) => {
        restored = checkpoint.revision;
      },
    });
    expect(restored).toBe(9);
  });

  it("39. rejects wrong project, session, group, and epoch scopes", async () => {
    const fixture = await encryptedFixture();
    for (const expected of [
      { ...routing(), projectId: "wrong-project" as CollaborationProjectId },
      { ...routing(), sessionId: "wrong-session" as CollaborationSessionId },
      { ...routing(), groupId: asMlsGroupId("wrong-group-id") },
      { ...routing(), epoch: asMlsEpoch(8) },
    ]) {
      await expect(
        receiveEncryptedOperation({
          envelope: fixture.envelope,
          expected,
          groupHandle: "test-group",
          cipher: fixture.cipher,
          verifier: fixture.signer,
          project: () => {},
        })
      ).rejects.toThrow("E2EE_RECEIVE_SCOPE_MISMATCH");
    }
  });

  it("40. keeps the existing plaintext gateway operation branch", async () => {
    const source = await readFile(
      new URL("../../../server/collaboration/gateway.ts", import.meta.url),
      "utf8"
    );
    expect(source).toContain('if (frame.type === "operation")');
    expect(source).toContain("input.sequencer.sequence");
  });

  it("41. server E2EE branch imports no WASM and performs no unprotect or merge", async () => {
    const [gateway, sequencer] = await Promise.all([
      readFile(
        new URL("../../../server/collaboration/gateway.ts", import.meta.url),
        "utf8"
      ),
      readFile(
        new URL("../../../server/collaboration/sequencer.ts", import.meta.url),
        "utf8"
      ),
    ]);
    expect(`${gateway}${sequencer}`).not.toMatch(/openMlsWasm|openmls-wasm/iu);
    expect(gateway.slice(gateway.indexOf("async receiveEncrypted"))).not.toMatch(
      /unprotect|semanticMerge/iu
    );
    expect(
      sequencer.slice(
        sequencer.indexOf("createBlindEncryptedCollaborationSequencer")
      )
    ).not.toMatch(/projection|semanticMerge/iu);
  });

  it("42. rejection creates no projection, history, or merge side effect", async () => {
    const fixture = await encryptedFixture();
    const sideEffects = { project: 0, history: 0, merge: 0 };
    await expect(
      receiveEncryptedOperation({
        envelope: {
          ...fixture.envelope,
          routing: {
            ...fixture.envelope.routing,
            projectId: "wrong-project" as CollaborationProjectId,
          },
        },
        expected: routing(),
        groupHandle: "test-group",
        cipher: fixture.cipher,
        verifier: fixture.signer,
        project: () => {
          sideEffects.project += 1;
          sideEffects.history += 1;
          sideEffects.merge += 1;
        },
      })
    ).rejects.toThrow();
    expect(sideEffects).toEqual({ project: 0, history: 0, merge: 0 });
  });
});
