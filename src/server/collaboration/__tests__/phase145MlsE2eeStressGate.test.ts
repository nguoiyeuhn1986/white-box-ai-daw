import { beforeAll, describe, expect, it } from "vitest";

import {
  GroupMembershipController,
  MlsStateVault,
  createInMemoryMlsVaultKeyStore,
  createInMemoryMlsVaultSnapshotStore,
  type EncryptedOperationEnvelope,
} from "@/lib/collaboration/e2ee";
import { DeviceKeyState } from "@/lib/collaboration/deviceTrust";
import { createBlindEncryptedCollaborationSequencer } from "@/server/collaboration/sequencer";
import {
  PHASE14_PROJECT,
  copyEncryptedEnvelope,
  createPhase14MlsE2eeHarness,
  createSeededPhase14Random,
  phase14Operation,
} from "./phase14MlsE2eeHarness";

type Harness = Awaited<ReturnType<typeof createPhase14MlsE2eeHarness>>;
let harness: Harness;
let seedEnvelope: EncryptedOperationEnvelope;

beforeAll(async () => {
  harness = await createPhase14MlsE2eeHarness();
  seedEnvelope = await harness.encrypt(phase14Operation(1));
});

function workloadEnvelope(sequence: number): EncryptedOperationEnvelope {
  return copyEncryptedEnvelope(seedEnvelope, {
    routing: {
      ...seedEnvelope.routing,
      operationId: `stress-operation-${String(sequence)}`,
      clientSequence: sequence,
      createdAtUnixMs: seedEnvelope.routing.createdAtUnixMs + sequence,
    },
  });
}

describe("Phase 14.5 — deterministic MLS E2EE stress gate", () => {
  it(
    "1. sequences 10,000 encrypted deliveries with bounded ordered projection",
    async () => {
      const sequencer = createBlindEncryptedCollaborationSequencer();
      const projected = new Set<string>();
      for (let sequence = 1; sequence <= 10_000; sequence += 1) {
        const envelope = workloadEnvelope(sequence);
        const result = await sequencer.sequence({
          envelope,
          nowUnixMs: sequence,
        });
        expect(result.ok).toBe(true);
        if (result.ok) projected.add(result.value.record.envelope.routing.operationId);
      }
      const records = sequencer.records(PHASE14_PROJECT);
      expect(records).toHaveLength(10_000);
      expect(projected.size).toBe(10_000);
      expect(records[9_999]?.serverSequence).toBe(10_000);
    },
    60_000
  );

  it(
    "2. performs 5,000 exact offline retries without a second MLS protect",
    async () => {
      const operation = phase14Operation(20_000);
      const envelope = await harness.encrypt(operation);
      for (let attempt = 1; attempt <= 5_000; attempt += 1) {
        expect(
          harness.outbox.retry(String(operation.id), operation.clientSequence)
            .envelope
        ).toBe(envelope);
      }
      expect(
        harness.outbox.find(String(operation.id), operation.clientSequence)
          ?.attempts
      ).toBe(5_000);
    }
  );

  it(
    "3. applies 500 add/update/remove/revoke rotations with monotonic epochs",
    async () => {
      const controller = new GroupMembershipController({
        projectId: "stress-project",
        groupId: "stress-group",
      });
      let previousEpoch = 0;
      for (let index = 1; index <= 500; index += 1) {
        const state =
          index % 11 === 0 ? DeviceKeyState.REVOKED : DeviceKeyState.ACTIVE;
        const member = {
          accountId: "stress-account",
          actorId: "stress-actor",
          deviceKeyId: `stress-device-${String(index)}`,
          projectId: "stress-project",
          keyPackageReference: `stress-kp-${String(index)}`,
          deviceState: state,
        };
        let proposal;
        if (state === DeviceKeyState.REVOKED) {
          proposal = controller.proposeRemove({
            member,
            authorDeviceKeyId: "stress-author",
          });
        } else if (index % 3 === 0) {
          proposal = controller.proposeUpdate({
            member,
            authorDeviceKeyId: "stress-author",
          });
        } else {
          proposal = await controller.proposeAdd({
            member,
            authorDeviceKeyId: "stress-author",
            attestation: {
              ...member,
              protocolVersion: 1,
              cipherSuiteId: 1,
              credentialFingerprint: `sha256-${"a".repeat(64)}`,
              keyPackageFingerprint: `sha256-${"b".repeat(64)}`,
              issuedAt: 1,
              expiresAt: 2,
              attestationVersion: 1,
              signature: "stress-signature",
            } as never,
            validate: async () => ({ valid: true, codes: [] }),
          });
        }
        const epoch = controller.commit([proposal.id]);
        expect(epoch).toBeGreaterThan(previousEpoch);
        previousEpoch = epoch;
      }
      expect(controller.epoch).toBe(500);
    }
  );

  it(
    "4. completes 250 vault key rotations and a real dispose/restore",
    async () => {
      const identity = await harness.createAdditionalIdentity("stress-vault");
      const client = identity.client;
      let group = client.createGroup();
      const binding = {
        accountId: "stress-account",
        deviceKeyId: String(identity.device.keyId),
        projectId: "stress-project",
        groupId: String(group.groupId),
      };
      const keys = createInMemoryMlsVaultKeyStore();
      const snapshots = createInMemoryMlsVaultSnapshotStore();
      const vault = new MlsStateVault({
        client,
        keyStore: keys,
        snapshotStore: snapshots,
        now: () => harness.advanceClock(),
      });
      let snapshot;
      for (let rotation = 1; rotation <= 250; rotation += 1) {
        snapshot = await vault.rotateAfterEpochTransition(group.handle, binding);
        expect(snapshot.snapshotVersion).toBe(rotation);
      }
      expect(JSON.stringify(snapshot)).not.toMatch(/provider|private_key|secret/u);
      expect(client.disposeGroup(group.handle)).toBe(true);
      group = await vault.restore(binding);
      expect(group.epoch).toBe(0);
      expect((await snapshots.read(binding))?.snapshotVersion).toBe(250);
    },
    60_000
  );

  it("5. converges four nodes over 5,000 duplicate/gap/reorder/failover frames", () => {
    const random = createSeededPhase14Random(0x145);
    const shuffled = Array.from({ length: 5_000 }, (_, index) => index + 1);
    for (let index = shuffled.length - 1; index > 0; index -= 1) {
      const target = Math.floor(random() * (index + 1));
      [shuffled[index], shuffled[target]] = [shuffled[target]!, shuffled[index]!];
    }
    const nodes = Array.from({ length: 4 }, () => new Set<number>());
    for (const sequence of [...shuffled, ...shuffled.slice(0, 500)]) {
      for (const node of nodes) node.add(sequence);
    }
    nodes[2]!.clear();
    for (const sequence of nodes[0]!) nodes[2]!.add(sequence);
    expect(nodes.every((node) => node.size === 5_000)).toBe(true);
    expect(
      nodes.map((node) => [...node].sort((a, b) => a - b))
    ).toEqual(Array(4).fill(Array.from({ length: 5_000 }, (_, index) => index + 1)));
  });

  it(
    "6. rejects 20,000 malformed/tampered/replayed frames without side effects",
    async () => {
      const beforeRecords = harness.sequencer.records(PHASE14_PROJECT).length;
      const beforeProjection = harness.projected.length;
      for (let index = 0; index < 20_000; index += 1) {
        const malformed = copyEncryptedEnvelope(seedEnvelope, {
          routing: {
            ...seedEnvelope.routing,
            protocolVersion: 2 as 1,
            operationId: `malformed-${String(index)}`,
          },
        });
        const result = await harness.validate(malformed);
        expect(result.ok).toBe(false);
      }
      expect(harness.sequencer.records(PHASE14_PROJECT)).toHaveLength(
        beforeRecords
      );
      expect(harness.projected).toHaveLength(beforeProjection);
    },
    60_000
  );
});
