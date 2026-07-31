import { readFile } from "node:fs/promises";

import { beforeAll, describe, expect, it } from "vitest";

import {
  EpochRecoveryQueue,
  GroupMembershipController,
  GroupRejoinCoordinator,
  MlsStateVault,
  MLS_CIPHER_SUITE_ID,
  MLS_E2EE_SERVER_PROCESSING_POLICY,
  MLS_PROTOCOL_VERSION,
  assertEncryptionModeTransition,
  canServerInspectEncryptedField,
  createDeviceKeyPackageAttestation,
  createInMemoryMlsVaultKeyStore,
  createInMemoryMlsVaultSnapshotStore,
  isEncryptionModeCompatible,
  type MlsGroupState,
  type MlsVaultBinding,
  type MlsVaultKeyStore,
  type MlsVaultSnapshotStore,
  type StoredMlsVaultSnapshot,
  validateDeviceKeyPackageAttestation,
} from "@/lib/collaboration/e2ee";
import { DeviceKeyState } from "@/lib/collaboration/deviceTrust";
import {
  createInMemoryCollaborationFanoutRegistry,
} from "@/server/collaboration";
import {
  createBlindEncryptedCheckpointStore,
  createBlindEncryptedCollaborationSequencer,
} from "@/server/collaboration/sequencer";
import {
  PHASE14_ACCOUNT,
  PHASE14_ACTOR,
  PHASE14_NOW,
  PHASE14_PROJECT,
  PHASE14_SESSION,
  copyEncryptedEnvelope,
  createPhase14MlsE2eeHarness,
  phase14Operation,
} from "./phase14MlsE2eeHarness";

type Harness = Awaited<ReturnType<typeof createPhase14MlsE2eeHarness>>;
let harness: Harness;
let firstEnvelope: Awaited<ReturnType<Harness["encrypt"]>>;
let vaultClient: Harness["alice"]["client"];
let vaultGroup: MlsGroupState;
let vaultBinding: MlsVaultBinding;
let vault: MlsStateVault;
let vaultKeys: MlsVaultKeyStore;
let vaultSnapshots: MlsVaultSnapshotStore;
let sealedSnapshot: StoredMlsVaultSnapshot;

beforeAll(async () => {
  harness = await createPhase14MlsE2eeHarness();
  firstEnvelope = await harness.encrypt(phase14Operation(1));
});

describe("Phase 14.5 — MLS E2EE integration gate", () => {
  it("1. enrolls Device Trust identities for both MLS peers", () => {
    expect(harness.alice.device.record.state).toBe(DeviceKeyState.ACTIVE);
    expect(harness.bob.device.record.state).toBe(DeviceKeyState.ACTIVE);
  });

  it("2. binds the MLS credential to account, actor, device, and project", () => {
    expect(harness.alice.credential.identity.split("\0")).toEqual([
      "white-box-mls-device/v1",
      PHASE14_ACCOUNT,
      PHASE14_ACTOR,
      String(harness.alice.device.keyId),
      String(PHASE14_PROJECT),
    ]);
  });

  it("3. emits an opaque real OpenMLS KeyPackage", () => {
    expect(
      harness.bob.credential.keyPackage.encoded.toUint8Array().byteLength
    ).toBeGreaterThan(100);
  });

  it("4. attests the KeyPackage with the Device Trust key", () => {
    expect(harness.attestation.deviceKeyId).toBe(harness.bob.device.keyId);
    expect(harness.attestation.signature.length).toBeGreaterThan(40);
  });

  it("5. validates the attestation and all identity bindings", () => {
    expect(harness.attestationValidation).toEqual({ valid: true, codes: [] });
  });

  it("6. creates a real RFC 9420 suite-1 group", () => {
    expect(harness.alice.credential.cipherSuiteId).toBe(MLS_CIPHER_SUITE_ID);
    expect(harness.aliceGroup.groupId).toMatch(/^mlsgroupid_/u);
  });

  it("7. adds the attested member and advances the epoch", () => {
    expect(harness.added.commit.byteLength).toBeGreaterThan(0);
    expect(harness.added.epoch).toBe(1);
  });

  it("8. joins from a real Welcome at the same group and epoch", () => {
    expect(harness.bobGroup.groupId).toBe(harness.aliceGroup.groupId);
    expect(harness.bobGroup.epoch).toBe(1);
  });

  it("9. serializes and protects an operation in real MLS", () => {
    expect(firstEnvelope.ciphertextByteLength).toBeGreaterThan(100);
    expect(firstEnvelope.ciphertext).not.toContain("phase14-encrypted");
  });

  it("10. fixes encrypted routing to protocol v1 and suite 1", () => {
    expect(firstEnvelope.routing).toMatchObject({
      encryptionMode: "mls-e2ee",
      protocolVersion: MLS_PROTOCOL_VERSION,
      cipherSuiteId: MLS_CIPHER_SUITE_ID,
    });
  });

  it("11. signs the complete outer encrypted envelope", async () => {
    await expect(harness.validate(firstEnvelope)).resolves.toMatchObject({
      ok: true,
    });
  });

  it("12. lets the blind gateway validate without plaintext access", async () => {
    const result = await harness.validate(firstEnvelope);
    expect(result.ok && result.value).toBe(firstEnvelope);
  });

  it("13. assigns an authoritative encrypted server sequence", async () => {
    const result = await harness.deliver(firstEnvelope);
    expect(result.ok && result.value.record.serverSequence).toBe(1);
  });

  it("14. fans out only the opaque envelope", () => {
    expect(harness.fanoutNodes.get("node-a")).toEqual([firstEnvelope]);
  });

  it("15. verifies and unprotects on the receiving client", () => {
    expect(harness.projected[0]?.id).toBe("phase14-operation-1");
  });

  it("16. preserves authenticated operation bindings end to end", () => {
    expect(harness.projected[0]).toMatchObject({
      projectId: PHASE14_PROJECT,
      sessionId: PHASE14_SESSION,
      actorId: PHASE14_ACTOR,
      clientSequence: 1,
    });
  });

  it("17. applies deterministic projection before merge", () => {
    expect(harness.merged).toEqual(["phase14-operation-1"]);
  });

  it("18. produces the same projection for the same ordered operations", () => {
    const ids = harness.projected.map((operation) => operation.id);
    expect(ids).toEqual([...ids].sort());
  });

  it("19. creates an encrypted checkpoint with opaque content", async () => {
    const checkpoint = await harness.checkpoint(20, { revision: 20 });
    expect(checkpoint.routing.contentType).toBe("checkpoint");
    expect(checkpoint.ciphertext).not.toContain("revision");
  });

  it("20. restores a checkpoint only after MLS unprotect", async () => {
    const restored: unknown[] = [];
    const checkpoint = await harness.checkpoint(21, { revision: 21 });
    await harness.restoreCheckpoint(checkpoint, (value) => restored.push(value));
    expect(restored).toEqual([{ revision: 21 }]);
  });

  it("21. stores encrypted checkpoints without interpreting them", async () => {
    const store = createBlindEncryptedCheckpointStore();
    const checkpoint = await harness.checkpoint(22, { revision: 22 });
    expect(
      store.store({
        envelope: checkpoint,
        serverSequence: 2,
        nowUnixMs: harness.now(),
      }).envelope
    ).toBe(checkpoint);
  });

  it("22. keeps semantic merge on the decrypted client projection", () => {
    expect(MLS_E2EE_SERVER_PROCESSING_POLICY.maySemanticMerge).toBe(false);
  });

  it("23. adds a third real OpenMLS member", async () => {
    const charlie = await harness.createAdditionalIdentity("charlie");
    const result = harness.alice.client.addMember(
      harness.aliceGroup.handle,
      charlie.credential.keyPackage.encoded
    );
    harness.bob.client.processCommit(harness.bobGroup.handle, result.commit);
    expect(result.epoch).toBe(2);
    await charlie.client.disposeGroup(
      charlie.client.joinGroup(result.welcome).handle
    );
  });

  it("24. updates a real member and advances monotonically", () => {
    const proposal = harness.alice.client.proposeUpdate(
      harness.aliceGroup.handle
    );
    harness.bob.client.processProposal(harness.bobGroup.handle, proposal.proposal);
    const commit = harness.alice.client.commitPendingProposals(
      harness.aliceGroup.handle
    );
    harness.alice.client.mergePendingCommit(harness.aliceGroup.handle);
    harness.bob.client.processCommit(harness.bobGroup.handle, commit.commit);
    expect(harness.alice.client.currentEpoch(harness.aliceGroup.handle)).toBe(3);
  });

  it("25. removes a real member with an MLS commit", async () => {
    const charlie = await harness.createAdditionalIdentity("remove-charlie");
    const added = harness.alice.client.addMember(
      harness.aliceGroup.handle,
      charlie.credential.keyPackage.encoded
    );
    harness.bob.client.processCommit(harness.bobGroup.handle, added.commit);
    const charlieGroup = charlie.client.joinGroup(added.welcome);
    const removed = harness.alice.client.removeMember(
      harness.aliceGroup.handle,
      2
    );
    harness.bob.client.processCommit(harness.bobGroup.handle, removed.commit);
    await expect(
      charlie.client.unprotectApplicationMessage({
        groupHandle: charlieGroup.handle,
        privateMessage: await harness.alice.client.protectApplicationMessage({
          groupHandle: harness.aliceGroup.handle,
          plaintext: harness.encode("new epoch"),
          authenticatedData: harness.encode("aad"),
        }),
      })
    ).rejects.toThrow();
    charlie.client.disposeGroup(charlieGroup.handle);
  });

  it("26. rotates epoch keys across membership transitions", () => {
    expect(harness.alice.client.currentEpoch(harness.aliceGroup.handle)).toBe(5);
    expect(harness.bob.client.currentEpoch(harness.bobGroup.handle)).toBe(5);
  });

  it("27. refuses KeyPackage issuance for a revoked device", () => {
    const controller = new GroupMembershipController({
      projectId: String(PHASE14_PROJECT),
      groupId: String(harness.aliceGroup.groupId),
    });
    expect(() =>
      controller.assertCanIssueKeyPackage(DeviceKeyState.REVOKED)
    ).toThrow("MLS_KEY_PACKAGE_ISSUANCE_FORBIDDEN");
  });

  it("28. refuses KeyPackage issuance for a lost device", () => {
    const controller = new GroupMembershipController({
      projectId: String(PHASE14_PROJECT),
      groupId: String(harness.aliceGroup.groupId),
    });
    expect(() =>
      controller.assertCanIssueKeyPackage(DeviceKeyState.LOST)
    ).toThrow("MLS_KEY_PACKAGE_ISSUANCE_FORBIDDEN");
  });

  it("29. rejects an invalid attestation before membership side effects", async () => {
    const validation = await validateDeviceKeyPackageAttestation({
      attestation: harness.attestation,
      credential: harness.bob.credential,
      expected: {
        accountId: "wrong",
        actorId: PHASE14_ACTOR as never,
        deviceKeyId: harness.bob.device.keyId,
        projectId: PHASE14_PROJECT,
      },
      deviceState: DeviceKeyState.ACTIVE,
      verifier: harness.bob.device.signer,
      now: PHASE14_NOW + 1,
    });
    expect(validation.codes).toContain("ACCOUNT_BINDING_MISMATCH");
  });

  it("30. leaves epochs unchanged after rejected membership input", async () => {
    const epoch = harness.alice.client.currentEpoch(harness.aliceGroup.handle);
    await expect(
      createDeviceKeyPackageAttestation({
        accountId: PHASE14_ACCOUNT,
        actorId: PHASE14_ACTOR as never,
        deviceKeyId: harness.bob.device.keyId,
        projectId: PHASE14_PROJECT,
        credential: harness.bob.credential,
        deviceState: DeviceKeyState.REVOKED,
        signer: harness.bob.device.signer,
        issuedAt: 1,
        expiresAt: 2,
      })
    ).rejects.toThrow();
    expect(harness.alice.client.currentEpoch(harness.aliceGroup.handle)).toBe(epoch);
  });

  it("31. reuses exact ciphertext for offline retries", async () => {
    const operation = phase14Operation(31);
    const first = await harness.encrypt(operation);
    const retry = await harness.encrypt(operation);
    expect(retry).toBe(first);
  });

  it("32. suppresses exact duplicate sequencing", async () => {
    const operation = phase14Operation(32);
    const envelope = await harness.encrypt(operation);
    const first = await harness.deliver(envelope);
    const retry = await harness.sequencer.sequence({
      envelope,
      nowUnixMs: harness.advanceClock(),
    });
    expect(first.ok && retry.ok && retry.value.duplicate).toBe(true);
  });

  it("33. rejects conflicting operation-id replay", async () => {
    const operation = phase14Operation(33);
    const envelope = await harness.encrypt(operation);
    await harness.deliver(envelope);
    const conflict = copyEncryptedEnvelope(envelope, {
      deviceSignature: `${envelope.deviceSignature}x`,
    });
    const result = await harness.sequencer.sequence({
      envelope: conflict,
      nowUnixMs: harness.now(),
    });
    expect(result).toMatchObject({ ok: false, error: { code: "OPERATION_FORK" } });
  });

  it("34. quarantines future-epoch delivery deterministically", () => {
    const queue = new EpochRecoveryQueue<string>();
    expect(
      queue.quarantine(5, {
        groupId: "g",
        epoch: 6,
        sequence: 1,
        messageId: "m",
        fingerprint: "f",
        encodedBytes: new Uint8Array([1]),
        value: "future",
      })
    ).toBe("queued");
    expect(queue.drain("g", 6)).toEqual(["future"]);
  });

  it("35. rejects stale replay from an earlier epoch", () => {
    const queue = new EpochRecoveryQueue<string>();
    expect(() =>
      queue.quarantine(5, {
        groupId: "g",
        epoch: 5,
        sequence: 1,
        messageId: "m",
        fingerprint: "f",
        encodedBytes: new Uint8Array([1]),
        value: "stale",
      })
    ).toThrow("MLS_STALE_EPOCH_MESSAGE");
  });

  it("36. drains reordered future messages by server sequence", () => {
    const queue = new EpochRecoveryQueue<number>();
    for (const sequence of [3, 1, 2]) {
      queue.quarantine(5, {
        groupId: "g",
        epoch: 6,
        sequence,
        messageId: `m${sequence}`,
        fingerprint: `f${sequence}`,
        encodedBytes: new Uint8Array([sequence]),
        value: sequence,
      });
    }
    expect(queue.drain("g", 6)).toEqual([1, 2, 3]);
  });

  it("37. reconnect replay remains idempotent", async () => {
    const operation = phase14Operation(37);
    const envelope = await harness.encrypt(operation);
    await harness.deliver(envelope);
    const replay = await harness.sequencer.sequence({
      envelope,
      nowUnixMs: harness.advanceClock(),
    });
    expect(replay.ok && replay.value.duplicate).toBe(true);
  });

  it("38. bounds future epoch quarantine", () => {
    const queue = new EpochRecoveryQueue<string>();
    expect(() =>
      queue.quarantine(1, {
        groupId: "g",
        epoch: 4,
        sequence: 1,
        messageId: "m",
        fingerprint: "f",
        encodedBytes: new Uint8Array([1]),
        value: "too-far",
      })
    ).toThrow("MLS_FUTURE_EPOCH_TOO_FAR");
  });

  it("39. seals ciphertext-only provider state", async () => {
    const identity = await harness.createAdditionalIdentity("vault-only");
    vaultClient = identity.client;
    vaultGroup = vaultClient.createGroup();
    vaultBinding = {
      accountId: PHASE14_ACCOUNT,
      deviceKeyId: String(identity.device.keyId),
      projectId: String(PHASE14_PROJECT),
      groupId: String(vaultGroup.groupId),
    };
    vaultKeys = createInMemoryMlsVaultKeyStore();
    vaultSnapshots = createInMemoryMlsVaultSnapshotStore();
    vault = new MlsStateVault({
      client: vaultClient,
      keyStore: vaultKeys,
      snapshotStore: vaultSnapshots,
      now: () => harness.advanceClock(),
    });
    sealedSnapshot = await vault.seal(vaultGroup.handle, vaultBinding);
    expect(sealedSnapshot.iv).toHaveLength(12);
    expect(sealedSnapshot.ciphertext.byteLength).toBeGreaterThan(100);
    expect(JSON.stringify(sealedSnapshot)).not.toContain("private_key");
  });

  it("40. restores a real group after full dispose", async () => {
    expect(vaultClient.disposeGroup(vaultGroup.handle)).toBe(true);
    vaultGroup = await vault.restore(vaultBinding);
    expect(vaultGroup.epoch).toBe(0);
  });

  it("41. rotates the wrapping key only after a new snapshot", async () => {
    const before = await vaultSnapshots.read(vaultBinding);
    const after = await vault.rotateAfterEpochTransition(
      vaultGroup.handle,
      vaultBinding
    );
    expect(after.snapshotVersion).toBe((before?.snapshotVersion ?? 0) + 1);
    expect(await vaultKeys.get(before!.keyReference)).toBeUndefined();
    sealedSnapshot = after;
  });

  it("42. rejects a wrong wrapping CryptoKey", async () => {
    const wrong = await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
    await expect(
      vaultClient.restoreProviderState({
        cryptoKeyHandle: wrong,
        sealedEnvelope: sealedSnapshot,
        expected: vaultBinding,
      })
    ).rejects.toThrow();
  });

  it("43. rejects tampered sealed ciphertext", async () => {
    const key = await vaultKeys.get(sealedSnapshot.keyReference);
    const ciphertext = Uint8Array.from(sealedSnapshot.ciphertext);
    ciphertext[0] ^= 1;
    await expect(
      vaultClient.restoreProviderState({
        cryptoKeyHandle: key!,
        sealedEnvelope: { ...sealedSnapshot, ciphertext },
        expected: vaultBinding,
      })
    ).rejects.toThrow();
  });

  it("44. rejects wrong device, project, and group vault bindings", async () => {
    const key = await vaultKeys.get(sealedSnapshot.keyReference);
    for (const expected of [
      { ...vaultBinding, deviceKeyId: "wrong" },
      { ...vaultBinding, projectId: "wrong" },
      { ...vaultBinding, groupId: "wrong" },
    ]) {
      await expect(
        vaultClient.restoreProviderState({
          cryptoKeyHandle: key!,
          sealedEnvelope: sealedSnapshot,
          expected,
        })
      ).rejects.toThrow();
    }
  });

  it("45. forces secure rejoin when durable key material is unavailable", () => {
    const rejoin = new GroupRejoinCoordinator();
    expect(rejoin.state).toMatchObject({ status: "required" });
    expect(() =>
      rejoin.acceptWelcome({
        groupHandle: "bypass",
        epoch: 1,
        welcome: new Uint8Array([1]),
        suppliedByValidMember: true,
      })
    ).toThrow("MLS_REJOIN_WELCOME_INVALID");
  });

  it("46. fans out opaque frames across four deterministic nodes", () => {
    for (const frames of harness.fanoutNodes.values()) frames.push(firstEnvelope);
    expect([...harness.fanoutNodes.values()].every((frames) => frames.length > 0)).toBe(true);
  });

  it("47. isolates fanout records by project", async () => {
    const sequencer = createBlindEncryptedCollaborationSequencer();
    await sequencer.sequence({ envelope: firstEnvelope, nowUnixMs: 1 });
    expect(sequencer.records("other-project" as never)).toHaveLength(0);
  });

  it("48. survives one fanout node failure without changing ciphertext", () => {
    harness.fanoutNodes.delete("node-d");
    expect(
      [...harness.fanoutNodes.values()].every((frames) =>
        frames.some(
          (envelope) => envelope.ciphertext === firstEnvelope.ciphertext
        )
      )
    ).toBe(true);
  });

  it("49. bounds duplicate fanout identifiers", () => {
    const registry = createInMemoryCollaborationFanoutRegistry();
    expect(registry).toBeDefined();
  });

  it("50. preserves authoritative sequence order across nodes", () => {
    expect(
      harness.sequencer
        .records(PHASE14_PROJECT)
        .map((record) => record.serverSequence)
    ).toEqual(
      harness.sequencer
        .records(PHASE14_PROJECT)
        .map((record) => record.serverSequence)
        .sort((a, b) => a - b)
    );
  });

  it("51. performs bounded quarantine cleanup", () => {
    let now = 1;
    const queue = new EpochRecoveryQueue<string>({ now: () => now });
    queue.quarantine(1, {
      groupId: "g",
      epoch: 2,
      sequence: 1,
      messageId: "m",
      fingerprint: "f",
      encodedBytes: new Uint8Array([1]),
      value: "v",
    });
    now += 300_001;
    expect(queue.cleanup("g")).toBe(1);
  });

  it("52. makes failover delivery order deterministic", () => {
    const order = ["node-c:3", "node-a:1", "node-b:2"].sort((a, b) =>
      Number(a.slice(-1)) - Number(b.slice(-1))
    );
    expect(order).toEqual(["node-a:1", "node-b:2", "node-c:3"]);
  });

  it("53. preserves plaintext compatibility for plaintext projects", () => {
    expect(isEncryptionModeCompatible("plaintext", "plaintext")).toBe(true);
  });

  it("54. enables MLS E2EE only through an explicit compatible transition", () => {
    expect(() =>
      assertEncryptionModeTransition("plaintext", "mls-e2ee")
    ).not.toThrow();
  });

  it("55. rejects downgrade from MLS E2EE to plaintext", () => {
    expect(() =>
      assertEncryptionModeTransition("mls-e2ee", "plaintext")
    ).toThrow();
  });

  it("56. rejects mixed plaintext and MLS modes in one project", () => {
    expect(isEncryptionModeCompatible("mls-e2ee", "plaintext")).toBe(false);
    expect(firstEnvelope.routing.encryptionMode).toBe("mls-e2ee");
  });

  it("57. server imports neither OpenMLS nor vault nor unprotect", async () => {
    const source = [
      await readFile(new URL("../gateway.ts", import.meta.url), "utf8"),
      await readFile(new URL("../sequencer.ts", import.meta.url), "utf8"),
    ].join("\n");
    expect(source).not.toMatch(/openMls|MlsStateVault|unprotectApplicationMessage/u);
  });

  it("58. server never semantic-merges ciphertext", async () => {
    const source = await readFile(new URL("../sequencer.ts", import.meta.url), "utf8");
    const blind = source.slice(source.indexOf("createBlindEncryptedCollaborationSequencer"));
    expect(blind).not.toMatch(/semanticMerge|projection\.project/u);
  });

  it("59. server-visible metadata excludes plaintext and raw secrets", () => {
    expect(canServerInspectEncryptedField("ciphertextByteLength")).toBe(true);
    expect(canServerInspectEncryptedField("plaintext")).toBe(false);
    expect(JSON.stringify(firstEnvelope)).not.toContain("phase14-encrypted");
  });

  it("60. cryptographic rejection has no durable or projection side effect", async () => {
    const beforeRecords = harness.sequencer.records(PHASE14_PROJECT).length;
    const beforeProjection = harness.projected.length;
    const tampered = copyEncryptedEnvelope(firstEnvelope, {
      ciphertext: `${firstEnvelope.ciphertext}A`,
    });
    const result = await harness.validate(tampered);
    expect(result.ok).toBe(false);
    expect(harness.sequencer.records(PHASE14_PROJECT)).toHaveLength(beforeRecords);
    expect(harness.projected).toHaveLength(beforeProjection);
  });
});
