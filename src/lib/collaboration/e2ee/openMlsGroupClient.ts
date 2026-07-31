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
      | "process_commit"
      | "join_group"
      | "current_epoch"
      | "protect_application_message"
      | "unprotect_application_message"
      | "dispose_group"
    >
  >;

function assertGroupLifecycle(
  wasm: OpenMlsWasmModule
): asserts wasm is OpenMlsGroupWasmModule {
  const functions = [
    wasm.create_group,
    wasm.add_member,
    wasm.process_commit,
    wasm.join_group,
    wasm.current_epoch,
    wasm.protect_application_message,
    wasm.unprotect_application_message,
    wasm.dispose_group,
  ];
  if (functions.some((value) => typeof value !== "function")) {
    throw new Error("MLS_GROUP_LIFECYCLE_UNAVAILABLE");
  }
}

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

  processCommit(
    groupHandle: MlsGroupStateHandle,
    commit: Uint8Array
  ): number {
    return numberFromEpoch(this.#wasm.process_commit(groupHandle, commit));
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
