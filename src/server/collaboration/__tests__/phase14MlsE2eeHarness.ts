import { readFile } from "node:fs/promises";

import type {
  CollaborationOperation,
  CollaborationProjectId,
  CollaborationSessionId,
} from "@/lib/collaboration";
import {
  EncryptedOutbox,
  MlsStateVault,
  OpenMlsDeviceCredentialProvider,
  OpenMlsGroupClient,
  asMlsEpoch,
  createClientProjectionBridge,
  createDeviceKeyPackageAttestation,
  createEncryptedCheckpoint,
  createInMemoryMlsVaultKeyStore,
  createInMemoryMlsVaultSnapshotStore,
  createMlsCredentialIdentity,
  receiveEncryptedOperation,
  restoreEncryptedCheckpoint,
  validateDeviceKeyPackageAttestation,
  encryptOperationForSend,
  type EncryptedOperationEnvelope,
  type EncryptedOperationRouting,
  type MlsGroupState,
  type MlsVaultBinding,
} from "@/lib/collaboration/e2ee";
import {
  DeviceKeyState,
  WebCryptoSigner,
  asDeviceKeyId,
} from "@/lib/collaboration/deviceTrust";
import type { AuthenticatedCollaborationPrincipal } from "@/server/collaboration";
import { createBlindEncryptedCollaborationSequencer } from "@/server/collaboration/sequencer";
import { validateBlindEncryptedEnvelope } from "@/server/collaboration/gateway";
import {
  createPhase13DeviceTrustHarness,
  type HarnessDevice,
} from "./phase13DeviceTrustHarness";
import type { OpenMlsWasmModule } from "@/lib/collaboration/e2ee/openMlsWasmLoader";
import { loadOpenMlsWasm } from "@/lib/collaboration/e2ee/openMlsWasmLoader";

export const PHASE14_NOW = 1_850_000_000_000;
export const PHASE14_PROJECT =
  "phase14-mls-e2ee-project" as CollaborationProjectId;
export const PHASE14_SESSION =
  "phase14-mls-e2ee-session" as CollaborationSessionId;
export const PHASE14_ACCOUNT = "phase14-mls-e2ee-account";
export const PHASE14_ACTOR = "phase14-mls-e2ee-actor";
const encoder = new TextEncoder();

let wasmModulePromise: Promise<OpenMlsWasmModule> | undefined;

async function importRealWasm(): Promise<OpenMlsWasmModule> {
  wasmModulePromise ??= (async () => {
    const bindings = await import(
      "@/lib/collaboration/e2ee/openmls-wasm/pkg/white_box_openmls_device_credentials.js"
    );
    const bytes = await readFile(
      new URL(
        "../../../lib/collaboration/e2ee/openmls-wasm/pkg/white_box_openmls_device_credentials_bg.wasm",
        import.meta.url
      )
    );
    await bindings.default({ module_or_path: bytes });
    return bindings;
  })();
  return wasmModulePromise;
}

function credentialProvider(): OpenMlsDeviceCredentialProvider {
  return new OpenMlsDeviceCredentialProvider(() =>
    loadOpenMlsWasm({
      allowNodeTestRuntime: true,
      importer: importRealWasm,
    })
  );
}

export function createSeededPhase14Random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

export function phase14Operation(
  sequence: number,
  overrides: Readonly<Record<string, unknown>> = {}
): CollaborationOperation {
  return Object.freeze({
    protocolVersion: 1,
    id: `phase14-operation-${String(sequence)}`,
    projectId: PHASE14_PROJECT,
    sessionId: PHASE14_SESSION,
    actorId: PHASE14_ACTOR,
    clientSequence: sequence,
    baseRevision: Math.max(0, sequence - 1),
    lamport: sequence,
    vectorClock: { [PHASE14_ACTOR]: sequence },
    kind: "comment",
    scope: {
      kind: "comment",
      entityIds: [],
      measureIds: [],
      mutation: "insert",
    },
    payload: { text: `phase14-encrypted-${String(sequence)}` },
    createdAtUnixMs: PHASE14_NOW + sequence,
    contentFingerprint: `phase14-hidden-${String(sequence)}`,
    ...overrides,
  }) as unknown as CollaborationOperation;
}

export function copyEncryptedEnvelope(
  envelope: EncryptedOperationEnvelope,
  overrides: Partial<EncryptedOperationEnvelope> = {}
): EncryptedOperationEnvelope {
  return Object.freeze({
    ...envelope,
    ...overrides,
    routing: Object.freeze({
      ...envelope.routing,
      ...overrides.routing,
    }),
  });
}

type Phase14Identity = Readonly<{
  label: string;
  device: HarnessDevice;
  credential: Awaited<
    ReturnType<OpenMlsDeviceCredentialProvider["createDeviceCredential"]>
  >;
  client: OpenMlsGroupClient;
}>;

export async function createPhase14MlsE2eeHarness() {
  let clock = PHASE14_NOW;
  const trust = await createPhase13DeviceTrustHarness({
    principal: Object.freeze({
      accountId: PHASE14_ACCOUNT,
      actorId: PHASE14_ACTOR,
      authSessionId: "phase14-auth-session",
      displayName: "Phase 14 MLS E2EE",
      authenticatedAtUnixMs: PHASE14_NOW - 1,
      expiresAtUnixMs: PHASE14_NOW + 86_400_000,
    }) as AuthenticatedCollaborationPrincipal,
  });

  async function identity(label: string): Promise<Phase14Identity> {
    const device = await trust.enrollDevice(label, clock);
    const provider = credentialProvider();
    const credential = await provider.createDeviceCredential({
      identity: createMlsCredentialIdentity({
        accountId: PHASE14_ACCOUNT,
        actorId: PHASE14_ACTOR,
        deviceKeyId: String(device.keyId),
        projectId: String(PHASE14_PROJECT),
      }),
    });
    const client = await OpenMlsGroupClient.create(credential.handle, {
      allowNodeTestRuntime: true,
    });
    return Object.freeze({ label, device, credential, client });
  }

  const alice = await identity("phase14-alice");
  const bob = await identity("phase14-bob");
  const attestation = await createDeviceKeyPackageAttestation({
    accountId: PHASE14_ACCOUNT,
    actorId: PHASE14_ACTOR as never,
    deviceKeyId: bob.device.keyId,
    projectId: PHASE14_PROJECT,
    credential: bob.credential,
    deviceState: DeviceKeyState.ACTIVE,
    signer: bob.device.signer,
    issuedAt: clock,
    expiresAt: clock + 3_600_000,
  });
  const attestationValidation = await validateDeviceKeyPackageAttestation({
    attestation,
    credential: bob.credential,
    expected: {
      accountId: PHASE14_ACCOUNT,
      actorId: PHASE14_ACTOR as never,
      deviceKeyId: bob.device.keyId,
      projectId: PHASE14_PROJECT,
    },
    deviceState: DeviceKeyState.ACTIVE,
    verifier: bob.device.signer,
    now: clock + 1,
  });
  let aliceGroup = alice.client.createGroup();
  const added = alice.client.addMember(
    aliceGroup.handle,
    bob.credential.keyPackage.encoded
  );
  const bobGroup = bob.client.joinGroup(added.welcome);
  const outbox = new EncryptedOutbox();
  const sequencer = createBlindEncryptedCollaborationSequencer();
  const projected: CollaborationOperation[] = [];
  const merged: string[] = [];
  const projection = createClientProjectionBridge({
    projection: {
      project(operation) {
        projected.push(operation);
      },
    },
    merge(operation) {
      merged.push(String(operation.id));
    },
  });
  const fanoutNodes = new Map<string, EncryptedOperationEnvelope[]>(
    ["node-a", "node-b", "node-c", "node-d"].map((node) => [node, []])
  );

  function routing(
    operation: CollaborationOperation,
    contentType: "operation" | "checkpoint" = "operation"
  ): EncryptedOperationRouting {
    return Object.freeze({
      encryptionMode: "mls-e2ee",
      protocolVersion: 1,
      cipherSuiteId: 1,
      projectId: PHASE14_PROJECT,
      sessionId: PHASE14_SESSION,
      groupId: aliceGroup.groupId,
      epoch: asMlsEpoch(alice.client.currentEpoch(aliceGroup.handle)),
      operationId: String(operation.id),
      actorId: String(operation.actorId),
      accountId: PHASE14_ACCOUNT,
      deviceKeyId: alice.device.keyId,
      clientSequence: operation.clientSequence,
      createdAtUnixMs: operation.createdAtUnixMs,
      contentType,
    });
  }

  async function encrypt(operation: CollaborationOperation) {
    return encryptOperationForSend({
      operation,
      routing: routing(operation),
      groupHandle: aliceGroup.handle,
      cipher: alice.client,
      signer: alice.device.signer,
      outbox,
      keyState: DeviceKeyState.ACTIVE,
    });
  }

  async function validate(envelope: EncryptedOperationEnvelope) {
    return validateBlindEncryptedEnvelope({
      envelope,
      principal: trust.principal,
      projectId: PHASE14_PROJECT,
      sessionId: PHASE14_SESSION,
      maxCiphertextBytes: 4 * 1024 * 1024,
      verifyDeviceSignature: ({ canonicalPayload }) =>
        alice.device.signer.verifyCanonicalPayload({
          payload: canonicalPayload,
          signature: envelope.deviceSignature,
        }),
    });
  }

  async function deliver(
    envelope: EncryptedOperationEnvelope,
    node = "node-a"
  ) {
    const accepted = await validate(envelope);
    if (!accepted.ok) return accepted;
    const sequenced = await sequencer.sequence({
      envelope: accepted.value,
      nowUnixMs: ++clock,
    });
    if (!sequenced.ok) return sequenced;
    fanoutNodes.get(node)?.push(envelope);
    await receiveEncryptedOperation({
      envelope,
      expected: {
        projectId: PHASE14_PROJECT,
        sessionId: PHASE14_SESSION,
        groupId: aliceGroup.groupId,
        epoch: envelope.routing.epoch,
      },
      groupHandle: bobGroup.handle,
      cipher: bob.client,
      verifier: alice.device.signer,
      project: (operation) => projection.apply(operation),
    });
    return sequenced;
  }

  const keyStore = createInMemoryMlsVaultKeyStore();
  const snapshotStore = createInMemoryMlsVaultSnapshotStore();
  const vault = new MlsStateVault({
    client: alice.client,
    keyStore,
    snapshotStore,
    now: () => ++clock,
  });
  function vaultBinding(): MlsVaultBinding {
    return Object.freeze({
      accountId: PHASE14_ACCOUNT,
      deviceKeyId: String(alice.device.keyId),
      projectId: String(PHASE14_PROJECT),
      groupId: String(aliceGroup.groupId),
    });
  }

  return {
    trust,
    alice,
    bob,
    attestation,
    attestationValidation,
    added,
    bobGroup,
    outbox,
    sequencer,
    projected,
    merged,
    fanoutNodes,
    vault,
    keyStore,
    snapshotStore,
    get aliceGroup() {
      return aliceGroup;
    },
    setAliceGroup(group: MlsGroupState) {
      aliceGroup = group;
    },
    routing,
    encrypt,
    validate,
    deliver,
    vaultBinding,
    advanceClock(delta = 1) {
      clock += delta;
      return clock;
    },
    now() {
      return clock;
    },
    async checkpoint(sequence: number, value: unknown) {
      const operation = phase14Operation(sequence);
      return createEncryptedCheckpoint({
        checkpoint: value,
        routing: routing(operation, "checkpoint"),
        groupHandle: aliceGroup.handle,
        cipher: alice.client,
        signer: alice.device.signer,
        outbox,
        keyState: DeviceKeyState.ACTIVE,
      });
    },
    async restoreCheckpoint<T>(
      envelope: EncryptedOperationEnvelope,
      restore: (value: T) => void
    ) {
      return restoreEncryptedCheckpoint<T>({
        envelope,
        expected: {
          projectId: PHASE14_PROJECT,
          sessionId: PHASE14_SESSION,
          groupId: aliceGroup.groupId,
          epoch: envelope.routing.epoch,
        },
        groupHandle: bobGroup.handle,
        cipher: bob.client,
        verifier: alice.device.signer,
        restore,
      });
    },
    encode(value: string) {
      return encoder.encode(value);
    },
    async createAdditionalIdentity(label: string) {
      return identity(label);
    },
  };
}

export async function createPhase14StressSigner() {
  return WebCryptoSigner.generate(asDeviceKeyId("phase14-stress-device"));
}
