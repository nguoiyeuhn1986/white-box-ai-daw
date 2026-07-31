import type {
  MlsApplicationCipher,
} from "./encryptedOperationPipeline";
import {
  loadOpenMlsWasm,
  type OpenMlsWasmModule,
} from "./openMlsWasmLoader";
import type {
  MlsGroupState,
  MlsGroupStateHandle,
} from "./provider";
import {
  asMlsEpoch,
  asMlsGroupId,
  type MlsDeviceCredentialHandle,
  type OpaqueMlsEncodedMessage,
} from "./types";

function numberFromEpoch(value: bigint): number {
  const epoch = Number(value);
  if (!Number.isSafeInteger(epoch) || epoch < 0) {
    throw new Error("MLS_EPOCH_OUT_OF_RANGE");
  }
  return epoch;
}

type OpenMlsGroupWasmModule = OpenMlsWasmModule &
  Required<
    Pick<
      OpenMlsWasmModule,
      | "create_group"
      | "add_member"
      | "propose_add_member"
      | "propose_update"
      | "propose_remove_member"
      | "process_proposal"
      | "commit_pending_proposals"
      | "merge_pending_commit"
      | "remove_member"
      | "process_commit"
      | "join_group"
      | "current_epoch"
      | "current_members"
      | "protect_application_message"
      | "unprotect_application_message"
      | "SealedProviderEnvelope"
      | "seal_provider_state"
      | "restore_provider_state"
      | "dispose_group"
    >
  >;

function assertGroupLifecycle(
  wasm: OpenMlsWasmModule
): asserts wasm is OpenMlsGroupWasmModule {
  const functions = [
    wasm.create_group,
    wasm.add_member,
    wasm.propose_add_member,
    wasm.propose_update,
    wasm.propose_remove_member,
    wasm.process_proposal,
    wasm.commit_pending_proposals,
    wasm.merge_pending_commit,
    wasm.remove_member,
    wasm.process_commit,
    wasm.join_group,
    wasm.current_epoch,
    wasm.current_members,
    wasm.protect_application_message,
    wasm.unprotect_application_message,
    wasm.SealedProviderEnvelope,
    wasm.seal_provider_state,
    wasm.restore_provider_state,
    wasm.dispose_group,
  ];
  if (functions.some((value) => typeof value !== "function")) {
    throw new Error("MLS_GROUP_LIFECYCLE_UNAVAILABLE");
  }
}

export type SealedMlsProviderEnvelope = Readonly<{
  magic: "WBMLSV1";
  schemaVersion: 1;
  storageVersion: number;
  accountId: string;
  deviceKeyId: string;
  projectId: string;
  groupId: string;
  epoch: number;
  iv: Uint8Array;
  ciphertext: Uint8Array;
}>;

export class OpenMlsGroupClient implements MlsApplicationCipher {
  readonly #identityHandle: MlsDeviceCredentialHandle;
  readonly #wasm: OpenMlsGroupWasmModule;

  private constructor(
    identityHandle: MlsDeviceCredentialHandle,
    wasm: OpenMlsGroupWasmModule
  ) {
    this.#identityHandle = identityHandle;
    this.#wasm = wasm;
  }

  static async create(
    identityHandle: MlsDeviceCredentialHandle,
    input?: { allowNodeTestRuntime?: boolean }
  ): Promise<OpenMlsGroupClient> {
    const wasm = await loadOpenMlsWasm(input);
    wasm.assert_persistence_mode("ephemeral");
    assertGroupLifecycle(wasm);
    return new OpenMlsGroupClient(identityHandle, wasm);
  }

  createGroup(): MlsGroupState {
    const output = this.#wasm.create_group(this.#identityHandle);
    try {
      return Object.freeze({
        handle: output.handle as MlsGroupStateHandle,
        groupId: asMlsGroupId(output.groupId),
        epoch: asMlsEpoch(numberFromEpoch(output.epoch)),
      });
    } finally {
      output.free();
    }
  }

  addMember(
    groupHandle: MlsGroupStateHandle,
    keyPackage: OpaqueMlsEncodedMessage
  ): Readonly<{ commit: Uint8Array; welcome: Uint8Array; epoch: number }> {
    const output = this.#wasm.add_member(
      groupHandle,
      keyPackage.toUint8Array()
    );
    try {
      return Object.freeze({
        commit: Uint8Array.from(output.commit),
        welcome: Uint8Array.from(output.welcome),
        epoch: numberFromEpoch(output.epoch),
      });
    } finally {
      output.free();
    }
  }

  proposeAddMember(
    groupHandle: MlsGroupStateHandle,
    keyPackage: OpaqueMlsEncodedMessage
  ): Readonly<{ proposal: Uint8Array; proposalReference: string }> {
    const output = this.#wasm.propose_add_member(
      groupHandle,
      keyPackage.toUint8Array()
    );
    try {
      return Object.freeze({
        proposal: Uint8Array.from(output.proposal),
        proposalReference: output.proposalReference,
      });
    } finally {
      output.free();
    }
  }

  proposeUpdate(
    groupHandle: MlsGroupStateHandle
  ): Readonly<{ proposal: Uint8Array; proposalReference: string }> {
    const output = this.#wasm.propose_update(groupHandle);
    try {
      return Object.freeze({
        proposal: Uint8Array.from(output.proposal),
        proposalReference: output.proposalReference,
      });
    } finally {
      output.free();
    }
  }

  proposeRemoveMember(
    groupHandle: MlsGroupStateHandle,
    leafIndex: number
  ): Readonly<{ proposal: Uint8Array; proposalReference: string }> {
    const output = this.#wasm.propose_remove_member(groupHandle, leafIndex);
    try {
      return Object.freeze({
        proposal: Uint8Array.from(output.proposal),
        proposalReference: output.proposalReference,
      });
    } finally {
      output.free();
    }
  }

  processProposal(
    groupHandle: MlsGroupStateHandle,
    proposal: Uint8Array
  ): string {
    return this.#wasm.process_proposal(groupHandle, proposal);
  }

  commitPendingProposals(
    groupHandle: MlsGroupStateHandle
  ): Readonly<{ commit: Uint8Array; welcome: Uint8Array; epoch: number }> {
    const output = this.#wasm.commit_pending_proposals(groupHandle);
    try {
      return Object.freeze({
        commit: Uint8Array.from(output.commit),
        welcome: Uint8Array.from(output.welcome),
        epoch: numberFromEpoch(output.epoch),
      });
    } finally {
      output.free();
    }
  }

  mergePendingCommit(groupHandle: MlsGroupStateHandle): number {
    return numberFromEpoch(this.#wasm.merge_pending_commit(groupHandle));
  }

  processCommit(
    groupHandle: MlsGroupStateHandle,
    commit: Uint8Array
  ): number {
    return numberFromEpoch(this.#wasm.process_commit(groupHandle, commit));
  }

  removeMember(
    groupHandle: MlsGroupStateHandle,
    leafIndex: number
  ): Readonly<{ commit: Uint8Array; epoch: number }> {
    const output = this.#wasm.remove_member(groupHandle, leafIndex);
    try {
      return Object.freeze({
        commit: Uint8Array.from(output.commit),
        epoch: numberFromEpoch(output.epoch),
      });
    } finally {
      output.free();
    }
  }

  joinGroup(welcome: Uint8Array): MlsGroupState {
    const output = this.#wasm.join_group(this.#identityHandle, welcome);
    try {
      return Object.freeze({
        handle: output.handle as MlsGroupStateHandle,
        groupId: asMlsGroupId(output.groupId),
        epoch: asMlsEpoch(numberFromEpoch(output.epoch)),
      });
    } finally {
      output.free();
    }
  }

  currentEpoch(groupHandle: MlsGroupStateHandle): number {
    return numberFromEpoch(this.#wasm.current_epoch(groupHandle));
  }

  currentMembers(groupHandle: MlsGroupStateHandle): readonly number[] {
    return Object.freeze(Array.from(this.#wasm.current_members(groupHandle)));
  }

  async sealProviderState(input: {
    cryptoKeyHandle: CryptoKey;
    accountId: string;
    deviceKeyId: string;
    projectId: string;
    groupId: string;
  }): Promise<SealedMlsProviderEnvelope> {
    const output = await this.#wasm.seal_provider_state(
      input.cryptoKeyHandle,
      input.accountId,
      input.deviceKeyId,
      input.projectId,
      input.groupId
    );
    try {
      if (output.magic !== "WBMLSV1" || output.schemaVersion !== 1) {
        throw new Error("MLS_VAULT_ENVELOPE_INVALID");
      }
      return Object.freeze({
        magic: output.magic,
        schemaVersion: output.schemaVersion,
        storageVersion: output.storageVersion,
        accountId: output.accountId,
        deviceKeyId: output.deviceKeyId,
        projectId: output.projectId,
        groupId: output.groupId,
        epoch: numberFromEpoch(output.epoch),
        iv: Uint8Array.from(output.iv),
        ciphertext: Uint8Array.from(output.ciphertext),
      }) as SealedMlsProviderEnvelope;
    } finally {
      output.free();
    }
  }

  async restoreProviderState(input: {
    cryptoKeyHandle: CryptoKey;
    sealedEnvelope: SealedMlsProviderEnvelope;
    expected: Readonly<{
      accountId: string;
      deviceKeyId: string;
      projectId: string;
      groupId: string;
    }>;
  }): Promise<MlsGroupState> {
    const envelope = new this.#wasm.SealedProviderEnvelope(
      input.sealedEnvelope.magic,
      input.sealedEnvelope.schemaVersion,
      input.sealedEnvelope.storageVersion,
      input.sealedEnvelope.accountId,
      input.sealedEnvelope.deviceKeyId,
      input.sealedEnvelope.projectId,
      input.sealedEnvelope.groupId,
      BigInt(input.sealedEnvelope.epoch),
      input.sealedEnvelope.iv,
      input.sealedEnvelope.ciphertext
    );
    try {
      const output = await this.#wasm.restore_provider_state(
        input.cryptoKeyHandle,
        envelope,
        input.expected.accountId,
        input.expected.deviceKeyId,
        input.expected.projectId,
        input.expected.groupId
      );
      try {
        return Object.freeze({
          handle: output.handle as MlsGroupStateHandle,
          groupId: asMlsGroupId(output.groupId),
          epoch: asMlsEpoch(numberFromEpoch(output.epoch)),
        });
      } finally {
        output.free();
      }
    } finally {
      envelope.free();
    }
  }

  async protectApplicationMessage(input: {
    groupHandle: string;
    plaintext: Uint8Array;
    authenticatedData: Uint8Array;
  }): Promise<Uint8Array> {
    return Uint8Array.from(
      this.#wasm.protect_application_message(
        input.groupHandle,
        input.plaintext,
        input.authenticatedData
      )
    );
  }

  async unprotectApplicationMessage(input: {
    groupHandle: string;
    privateMessage: Uint8Array;
  }): Promise<Readonly<{
    plaintext: Uint8Array;
    authenticatedData: Uint8Array;
    epoch: number;
  }>> {
    const output = this.#wasm.unprotect_application_message(
      input.groupHandle,
      input.privateMessage
    );
    try {
      return Object.freeze({
        plaintext: Uint8Array.from(output.plaintext),
        authenticatedData: Uint8Array.from(output.authenticatedData),
        epoch: numberFromEpoch(output.epoch),
      });
    } finally {
      output.free();
    }
  }

  disposeGroup(groupHandle: MlsGroupStateHandle): boolean {
    return this.#wasm.dispose_group(groupHandle);
  }
}
