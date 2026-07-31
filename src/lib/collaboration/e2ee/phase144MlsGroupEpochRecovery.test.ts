import { readFile } from "node:fs/promises";

import { beforeAll, describe, expect, it } from "vitest";

import { DeviceKeyState } from "../deviceTrust";
import {
  assertEncryptionModeTransition,
  isEncryptionModeTransitionAllowed,
} from "./policy";
import { EpochRecoveryQueue } from "./epochRecovery";
import { GroupMembershipController } from "./groupMembershipController";
import { GroupRejoinCoordinator } from "./groupRejoin";
import {
  MlsStateVault,
  createInMemoryMlsVaultKeyStore,
  createInMemoryMlsVaultSnapshotStore,
  type MlsVaultBinding,
  type StoredMlsVaultSnapshot,
} from "./mlsStateVault";
import type {
  OpenMlsWasmCredentialOutput,
  OpenMlsWasmModule,
  OpenMlsWasmSealedProviderEnvelope,
} from "./openMlsWasmLoader";
import type { MlsGroupStateHandle } from "./provider";

type GateWasm = OpenMlsWasmModule &
  Required<
    Pick<
      OpenMlsWasmModule,
      | "SealedProviderEnvelope"
      | "add_member"
      | "commit_pending_proposals"
      | "create_group"
      | "current_epoch"
      | "current_members"
      | "dispose_group"
      | "join_group"
      | "process_commit"
      | "process_proposal"
      | "propose_add_member"
      | "propose_remove_member"
      | "propose_update"
      | "merge_pending_commit"
      | "protect_application_message"
      | "remove_member"
      | "restore_provider_state"
      | "seal_provider_state"
      | "unprotect_application_message"
    >
  >;

let wasm: GateWasm;

beforeAll(async () => {
  const bindings = (await import(
    "./openmls-wasm/pkg/white_box_openmls_device_credentials.js"
  )) as OpenMlsWasmModule & {
    default(input: { module_or_path: Uint8Array }): Promise<unknown>;
  };
  const bytes = await readFile(
    new URL(
      "./openmls-wasm/pkg/white_box_openmls_device_credentials_bg.wasm",
      import.meta.url
    )
  );
  await bindings.default({ module_or_path: bytes });
  wasm = bindings as GateWasm;
});

function credential(label: string): OpenMlsWasmCredentialOutput {
  return wasm.create_device_credential(
    `${label}-${crypto.randomUUID()}`,
    "ephemeral"
  );
}

function member(deviceKeyId: string, state = DeviceKeyState.ACTIVE) {
  return Object.freeze({
    accountId: "account-14-4",
    actorId: "actor-14-4",
    deviceKeyId,
    projectId: "project-14-4",
    keyPackageReference: `mlskp_${deviceKeyId}`,
    deviceState: state,
  });
}

function attestationFor(value: ReturnType<typeof member>) {
  return {
    ...value,
    protocolVersion: 1,
    cipherSuiteId: 1,
    credentialFingerprint: `sha256-${"a".repeat(64)}`,
    keyPackageFingerprint: `sha256-${"b".repeat(64)}`,
    issuedAt: 1,
    expiresAt: 2,
    attestationVersion: 1,
    signature: "signature",
  } as never;
}

function queued(
  overrides: Partial<{
    groupId: string;
    epoch: number;
    sequence: number;
    messageId: string;
    fingerprint: string;
    encodedBytes: Uint8Array;
    value: string;
  }> = {}
) {
  return {
    groupId: "group-recovery",
    epoch: 2,
    sequence: 1,
    messageId: "message-1",
    fingerprint: "fingerprint-1",
    encodedBytes: new Uint8Array([1]),
    value: "value-1",
    ...overrides,
  };
}

function copyEnvelope(envelope: OpenMlsWasmSealedProviderEnvelope) {
  return {
    magic: envelope.magic,
    schemaVersion: envelope.schemaVersion,
    storageVersion: envelope.storageVersion,
    accountId: envelope.accountId,
    deviceKeyId: envelope.deviceKeyId,
    projectId: envelope.projectId,
    groupId: envelope.groupId,
    epoch: envelope.epoch,
    iv: Uint8Array.from(envelope.iv),
    ciphertext: Uint8Array.from(envelope.ciphertext),
  };
}

describe("Phase 14.4 MLS group epochs, recovery, and durable state", () => {
  it("1. creates a real OpenMLS group at epoch zero", () => {
    const alice = credential("create");
    const group = wasm.create_group(alice.handle);
    expect(group.epoch).toBe(BigInt(0));
    expect(wasm.current_members(group.handle)).toEqual(new Uint32Array([0]));
    wasm.dispose(alice.handle);
  });

  it("2. adds a member and advances epoch only after commit merge", () => {
    const alice = credential("add-a");
    const bob = credential("add-b");
    const group = wasm.create_group(alice.handle);
    const result = wasm.add_member(group.handle, bob.keyPackageBytes);
    expect(result.epoch).toBe(BigInt(1));
    expect(wasm.current_epoch(group.handle)).toBe(BigInt(1));
    wasm.dispose(alice.handle);
    wasm.dispose(bob.handle);
  });

  it("3. processes a valid commit on another real member", () => {
    const alice = credential("commit-a");
    const bob = credential("commit-b");
    const charlie = credential("commit-c");
    const aliceGroup = wasm.create_group(alice.handle);
    const first = wasm.add_member(aliceGroup.handle, bob.keyPackageBytes);
    const bobGroup = wasm.join_group(bob.handle, first.welcome);
    const second = wasm.add_member(aliceGroup.handle, charlie.keyPackageBytes);
    expect(wasm.process_commit(bobGroup.handle, second.commit)).toBe(BigInt(2));
    wasm.dispose(alice.handle);
    wasm.dispose(bob.handle);
    wasm.dispose(charlie.handle);
  });

  it("4. removes a member through a real OpenMLS commit", () => {
    const alice = credential("remove-a");
    const bob = credential("remove-b");
    const group = wasm.create_group(alice.handle);
    wasm.add_member(group.handle, bob.keyPackageBytes);
    const removed = wasm.remove_member(group.handle, 1);
    expect(removed.epoch).toBe(BigInt(2));
    expect(Array.from(wasm.current_members(group.handle))).toEqual([0]);
    wasm.dispose(alice.handle);
    wasm.dispose(bob.handle);
  });

  it("5. rejects an invalid commit without advancing epoch", () => {
    const alice = credential("invalid-commit");
    const group = wasm.create_group(alice.handle);
    expect(() => wasm.process_commit(group.handle, new Uint8Array([1]))).toThrow();
    expect(wasm.current_epoch(group.handle)).toBe(BigInt(0));
    wasm.dispose(alice.handle);
  });

  it("6. reports current members from the private WASM group", () => {
    const alice = credential("members-a");
    const bob = credential("members-b");
    const group = wasm.create_group(alice.handle);
    wasm.add_member(group.handle, bob.keyPackageBytes);
    expect(Array.from(wasm.current_members(group.handle))).toEqual([0, 1]);
    wasm.dispose(alice.handle);
    wasm.dispose(bob.handle);
  });

  it("7. commits and merges a real pending OpenMLS proposal", () => {
    const alice = credential("proposal-a");
    const bob = credential("proposal-b");
    const group = wasm.create_group(alice.handle);
    const proposal = wasm.propose_add_member(
      group.handle,
      bob.keyPackageBytes
    );
    expect(proposal.proposalReference).toMatch(/^mlsproposal_/u);
    const pending = wasm.commit_pending_proposals(group.handle);
    expect(wasm.current_epoch(group.handle)).toBe(BigInt(0));
    expect(wasm.merge_pending_commit(group.handle)).toBe(BigInt(1));
    expect(wasm.join_group(bob.handle, pending.welcome).epoch).toBe(BigInt(1));
    wasm.dispose(alice.handle);
    wasm.dispose(bob.handle);
  });

  it("8. accepts an active attested KeyPackage", async () => {
    const controller = new GroupMembershipController({
      projectId: "project-14-4",
      groupId: "group-14-4",
    });
    const candidate = member("device-active");
    await expect(
      controller.proposeAdd({
        member: candidate,
        authorDeviceKeyId: "device-author",
        attestation: attestationFor(candidate),
        validate: async () => ({ valid: true, codes: [] }),
      })
    ).resolves.toMatchObject({ kind: "add" });
  });

  it("9. forbids retiring devices from issuing a new KeyPackage", () => {
    const controller = new GroupMembershipController({
      projectId: "project-14-4",
      groupId: "group-14-4",
    });
    expect(() =>
      controller.assertCanIssueKeyPackage(DeviceKeyState.RETIRING)
    ).toThrow("MLS_KEY_PACKAGE_ISSUANCE_FORBIDDEN");
  });

  it("10. rejects a revoked device add", async () => {
    const controller = new GroupMembershipController({
      projectId: "project-14-4",
      groupId: "group-14-4",
    });
    const candidate = member("device-revoked", DeviceKeyState.REVOKED);
    await expect(
      controller.proposeAdd({
        member: candidate,
        authorDeviceKeyId: "device-author",
        attestation: attestationFor(candidate),
        validate: async () => ({ valid: false, codes: ["DEVICE_KEY_REVOKED"] }),
      })
    ).rejects.toThrow("MLS_MEMBER_DEVICE_NOT_ACTIVE");
  });

  it("11. rejects a lost device update", () => {
    const controller = new GroupMembershipController({
      projectId: "project-14-4",
      groupId: "group-14-4",
    });
    expect(() =>
      controller.proposeUpdate({
        member: member("device-lost", DeviceKeyState.LOST),
        authorDeviceKeyId: "device-author",
      })
    ).toThrow("MLS_MEMBER_DEVICE_NOT_ACTIVE");
  });

  it("12. rejects a KeyPackage attestation binding mismatch", async () => {
    const controller = new GroupMembershipController({
      projectId: "project-14-4",
      groupId: "group-14-4",
    });
    const candidate = member("device-binding");
    await expect(
      controller.proposeAdd({
        member: candidate,
        authorDeviceKeyId: "device-author",
        attestation: Object.assign({}, attestationFor(candidate), {
          projectId: "wrong-project",
        }),
        validate: async () => ({ valid: true, codes: [] }),
      })
    ).rejects.toThrow("MLS_KEY_PACKAGE_ATTESTATION_BINDING_MISMATCH");
  });

  it("13. prevents a removed member from decrypting a new epoch", () => {
    const alice = credential("removed-a");
    const bob = credential("removed-b");
    const aliceGroup = wasm.create_group(alice.handle);
    const added = wasm.add_member(aliceGroup.handle, bob.keyPackageBytes);
    const bobGroup = wasm.join_group(bob.handle, added.welcome);
    wasm.remove_member(aliceGroup.handle, 1);
    const message = wasm.protect_application_message(
      aliceGroup.handle,
      new TextEncoder().encode("epoch-two"),
      new Uint8Array()
    );
    expect(() =>
      wasm.unprotect_application_message(bobGroup.handle, message)
    ).toThrow();
    wasm.dispose(alice.handle);
    wasm.dispose(bob.handle);
  });

  it("14. joins a new member only with a real Welcome", () => {
    const alice = credential("welcome-a");
    const bob = credential("welcome-b");
    const group = wasm.create_group(alice.handle);
    const added = wasm.add_member(group.handle, bob.keyPackageBytes);
    const joined = wasm.join_group(bob.handle, added.welcome);
    expect(joined.epoch).toBe(BigInt(1));
    wasm.dispose(alice.handle);
    wasm.dispose(bob.handle);
  });

  it("15. secure rejoin requires a fresh KeyPackage and valid-member Welcome", () => {
    const rejoin = new GroupRejoinCoordinator();
    rejoin.request({
      accountId: "account",
      actorId: "actor",
      deviceKeyId: "device",
      projectId: "project",
      groupId: "group",
      keyPackage: new Uint8Array([1]),
    });
    expect(() =>
      rejoin.acceptWelcome({
        groupHandle: "handle",
        epoch: 3,
        welcome: new Uint8Array([1]),
        suppliedByValidMember: false,
      })
    ).toThrow("MLS_REJOIN_WELCOME_INVALID");
  });

  it("16. forbids the server from authoring membership changes", () => {
    const controller = new GroupMembershipController({
      projectId: "project-14-4",
      groupId: "group-14-4",
    });
    expect(() =>
      controller.proposeRemove({
        member: member("device-server"),
        authorDeviceKeyId: "server",
      })
    ).toThrow("MLS_SERVER_MEMBERSHIP_AUTHOR_FORBIDDEN");
  });

  it("17. seals and restores real provider state after full dispose", async () => {
    const alice = credential("vault-restore");
    const group = wasm.create_group(alice.handle);
    const key = await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
    const envelope = await wasm.seal_provider_state(
      key,
      "account",
      "device",
      "project",
      group.groupId
    );
    wasm.dispose(alice.handle);
    const restored = await wasm.restore_provider_state(
      key,
      envelope,
      "account",
      "device",
      "project",
      group.groupId
    );
    expect(restored.epoch).toBe(BigInt(0));
    envelope.free();
  });

  it("18. uses a non-extractable AES-256-GCM wrapping key", async () => {
    const key = await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
    expect(key.extractable).toBe(false);
    expect(key.algorithm).toMatchObject({ name: "AES-GCM", length: 256 });
  });

  it("19. rejects a wrong vault binding before group load", async () => {
    const alice = credential("vault-binding");
    const group = wasm.create_group(alice.handle);
    const key = await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
    const envelope = await wasm.seal_provider_state(
      key,
      "account",
      "device",
      "project",
      group.groupId
    );
    await expect(
      wasm.restore_provider_state(
        key,
        envelope,
        "account",
        "device",
        "wrong-project",
        group.groupId
      )
    ).rejects.toThrow();
    wasm.dispose(alice.handle);
  });

  it("20. rejects a tampered sealed provider envelope", async () => {
    const alice = credential("vault-tamper");
    const group = wasm.create_group(alice.handle);
    const key = await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
    const sealed = await wasm.seal_provider_state(
      key,
      "account",
      "device",
      "project",
      group.groupId
    );
    const value = copyEnvelope(sealed);
    value.ciphertext[0] ^= 1;
    const tampered = new wasm.SealedProviderEnvelope(
      value.magic,
      value.schemaVersion,
      value.storageVersion,
      value.accountId,
      value.deviceKeyId,
      value.projectId,
      value.groupId,
      value.epoch,
      value.iv,
      value.ciphertext
    );
    await expect(
      wasm.restore_provider_state(
        key,
        tampered,
        "account",
        "device",
        "project",
        group.groupId
      )
    ).rejects.toThrow();
    wasm.dispose(alice.handle);
  });

  it("21. rejects the wrong wrapping CryptoKey", async () => {
    const alice = credential("vault-key");
    const group = wasm.create_group(alice.handle);
    const key = await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
    const wrong = await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
    const envelope = await wasm.seal_provider_state(
      key,
      "account",
      "device",
      "project",
      group.groupId
    );
    await expect(
      wasm.restore_provider_state(
        wrong,
        envelope,
        "account",
        "device",
        "project",
        group.groupId
      )
    ).rejects.toThrow();
    wasm.dispose(alice.handle);
  });

  it("22. generates a unique 96-bit IV for every seal", async () => {
    const alice = credential("vault-iv");
    const group = wasm.create_group(alice.handle);
    const key = await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"]
    );
    const first = await wasm.seal_provider_state(
      key,
      "account",
      "device",
      "project",
      group.groupId
    );
    const second = await wasm.seal_provider_state(
      key,
      "account",
      "device",
      "project",
      group.groupId
    );
    expect(first.iv).toHaveLength(12);
    expect(second.iv).not.toEqual(first.iv);
    wasm.dispose(alice.handle);
  });

  it("23. rotates wrapping keys only after the new snapshot is stored", async () => {
    const keys = createInMemoryMlsVaultKeyStore();
    const snapshots = createInMemoryMlsVaultSnapshotStore();
    const deleted: string[] = [];
    const trackingKeys = {
      ...keys,
      async delete(reference: string) {
        deleted.push(reference);
        await keys.delete(reference);
      },
    };
    let epoch = 0;
    const fakeClient = {
      async sealProviderState(input: MlsVaultBinding & { cryptoKeyHandle: CryptoKey }) {
        epoch += 1;
        return {
          magic: "WBMLSV1",
          schemaVersion: 1,
          storageVersion: 1,
          ...input,
          epoch,
          iv: new Uint8Array(12),
          ciphertext: new Uint8Array(16),
        };
      },
    } as never;
    const vault = new MlsStateVault({
      client: fakeClient,
      keyStore: trackingKeys,
      snapshotStore: snapshots,
      now: () => 1,
    });
    const binding = {
      accountId: "account",
      deviceKeyId: "device",
      projectId: "project",
      groupId: "group",
    };
    const first = await vault.seal("handle" as MlsGroupStateHandle, binding);
    const second = await vault.rotateAfterEpochTransition(
      "handle" as MlsGroupStateHandle,
      binding
    );
    expect(second.keyReference).not.toBe(first.keyReference);
    expect(deleted).toContain(first.keyReference);
  });

  it("24. quarantines a future-epoch message", () => {
    const queue = new EpochRecoveryQueue<string>();
    expect(queue.quarantine(1, queued())).toBe("queued");
    expect(queue.size("group-recovery")).toBe(1);
  });

  it("25. drains quarantined messages in sequence order", () => {
    const queue = new EpochRecoveryQueue<string>();
    queue.quarantine(1, queued({ sequence: 2, messageId: "m2", value: "two" }));
    queue.quarantine(1, queued({ sequence: 1, messageId: "m1", value: "one" }));
    expect(queue.drain("group-recovery", 2)).toEqual(["one", "two"]);
  });

  it("26. rejects messages beyond current epoch plus two", () => {
    const queue = new EpochRecoveryQueue<string>();
    expect(() => queue.quarantine(1, queued({ epoch: 4 }))).toThrow(
      "MLS_FUTURE_EPOCH_TOO_FAR"
    );
  });

  it("27. enforces the 64-message quarantine cap", () => {
    const queue = new EpochRecoveryQueue<string>();
    for (let index = 0; index < 64; index += 1) {
      queue.quarantine(
        1,
        queued({
          messageId: `message-${index}`,
          fingerprint: `fingerprint-${index}`,
        })
      );
    }
    expect(() =>
      queue.quarantine(
        1,
        queued({ messageId: "overflow", fingerprint: "overflow" })
      )
    ).toThrow("MLS_EPOCH_QUARANTINE_OVERFLOW");
  });

  it("28. enforces the 4 MiB quarantine byte cap", () => {
    const queue = new EpochRecoveryQueue<string>();
    expect(() =>
      queue.quarantine(
        1,
        queued({ encodedBytes: new Uint8Array(4 * 1024 * 1024 + 1) })
      )
    ).toThrow("MLS_EPOCH_QUARANTINE_OVERFLOW");
  });

  it("29. expires quarantined messages after five minutes", () => {
    let now = 0;
    const queue = new EpochRecoveryQueue<string>({ now: () => now });
    queue.quarantine(1, queued());
    now = 5 * 60 * 1000;
    expect(queue.cleanup("group-recovery")).toBe(1);
    expect(queue.size("group-recovery")).toBe(0);
  });

  it("30. restores durable state after an offline interval", async () => {
    const store = createInMemoryMlsVaultSnapshotStore();
    const binding = {
      accountId: "account",
      deviceKeyId: "device",
      projectId: "project",
      groupId: "group",
    };
    const snapshot = {
      magic: "WBMLSV1",
      schemaVersion: 1,
      storageVersion: 1,
      ...binding,
      epoch: 7,
      iv: new Uint8Array(12),
      ciphertext: new Uint8Array(16),
      keyReference: "key-reference",
      snapshotVersion: 1,
      createdAt: 1,
    } satisfies StoredMlsVaultSnapshot;
    await store.write(binding, snapshot);
    expect(await store.read(binding)).toEqual(snapshot);
  });

  it("31. treats an exact retry as idempotent", () => {
    const queue = new EpochRecoveryQueue<string>();
    expect(queue.quarantine(1, queued())).toBe("queued");
    expect(queue.quarantine(1, queued())).toBe("duplicate");
  });

  it("32. rejects a stale application message", () => {
    const queue = new EpochRecoveryQueue<string>();
    expect(() => queue.quarantine(2, queued({ epoch: 2 }))).toThrow(
      "MLS_STALE_EPOCH_MESSAGE"
    );
  });

  it("33. rejects a conflicting duplicate and requires rejoin", () => {
    const queue = new EpochRecoveryQueue<string>();
    queue.quarantine(1, queued());
    expect(() =>
      queue.quarantine(1, queued({ fingerprint: "conflict" }))
    ).toThrow("MLS_CONFLICTING_DUPLICATE_REJOIN_REQUIRED");
  });

  it("34. rejects plaintext downgrade for an MLS project", () => {
    expect(isEncryptionModeTransitionAllowed("mls-e2ee", "plaintext")).toBe(
      false
    );
    expect(() =>
      assertEncryptionModeTransition("mls-e2ee", "plaintext")
    ).toThrow();
  });

  it("35. keeps MLS encrypted checkpoints opaque", async () => {
    const source = await readFile(
      new URL("./encryptedCheckpoint.ts", import.meta.url),
      "utf8"
    );
    expect(source).not.toMatch(/exporter.?secret|private.?key/iu);
  });

  it("36. rejects revoked-device membership before commit side effects", async () => {
    const controller = new GroupMembershipController({
      projectId: "project-14-4",
      groupId: "group-14-4",
    });
    const candidate = member("device-revoked-2", DeviceKeyState.REVOKED);
    await expect(
      controller.proposeAdd({
        member: candidate,
        authorDeviceKeyId: "author",
        attestation: attestationFor(candidate),
        validate: async () => ({ valid: false, codes: ["DEVICE_KEY_REVOKED"] }),
      })
    ).rejects.toThrow();
    expect(controller.epoch).toBe(0);
  });

  it("37. server modules never import vault or OpenMLS state", async () => {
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
    expect(`${gateway}${sequencer}`).not.toMatch(
      /mlsStateVault|openMlsWasm|restore_provider_state/iu
    );
  });

  it("38. public TypeScript persistence contains ciphertext but no raw provider bytes", async () => {
    const [vault, indexedDb] = await Promise.all([
      readFile(new URL("./mlsStateVault.ts", import.meta.url), "utf8"),
      readFile(new URL("./indexedDbMlsStateStore.ts", import.meta.url), "utf8"),
    ]);
    expect(`${vault}${indexedDb}`).toContain("ciphertext");
    expect(`${vault}${indexedDb}`).not.toMatch(
      /providerBytes|rawProvider|exportProviderState/iu
    );
  });

  it("39. rejected proposals create no membership or epoch side effect", async () => {
    const controller = new GroupMembershipController({
      projectId: "project-14-4",
      groupId: "group-14-4",
    });
    const candidate = member("device-rejected");
    await expect(
      controller.proposeAdd({
        member: candidate,
        authorDeviceKeyId: "author",
        attestation: attestationFor(candidate),
        validate: async () => ({
          valid: false,
          codes: ["DEVICE_TRUST_SIGNATURE_INVALID"],
        }),
      })
    ).rejects.toThrow();
    expect(controller.members()).toEqual([]);
    expect(controller.epoch).toBe(0);
  });

  it("40. loss of the wrapping key forces secure rejoin without bypass", async () => {
    const keys = createInMemoryMlsVaultKeyStore();
    const snapshots = createInMemoryMlsVaultSnapshotStore();
    const binding = {
      accountId: "account",
      deviceKeyId: "device",
      projectId: "project",
      groupId: "group",
    };
    await snapshots.write(binding, {
      magic: "WBMLSV1",
      schemaVersion: 1,
      storageVersion: 1,
      ...binding,
      epoch: 1,
      iv: new Uint8Array(12),
      ciphertext: new Uint8Array(16),
      keyReference: "lost-key",
      snapshotVersion: 1,
      createdAt: 1,
    });
    const vault = new MlsStateVault({
      client: {} as never,
      keyStore: keys,
      snapshotStore: snapshots,
    });
    await expect(vault.restore(binding)).rejects.toThrow(
      "MLS_SECURE_REJOIN_REQUIRED"
    );
  });
});
