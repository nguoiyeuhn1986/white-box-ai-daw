export type GroupRejoinRequest = Readonly<{
  accountId: string;
  actorId: string;
  deviceKeyId: string;
  projectId: string;
  groupId: string;
  keyPackage: Uint8Array;
}>;

export type GroupRejoinState =
  | Readonly<{ status: "required"; reason: string }>
  | Readonly<{ status: "awaiting-welcome"; request: GroupRejoinRequest }>
  | Readonly<{ status: "joined"; groupHandle: string; epoch: number }>;

export class GroupRejoinCoordinator {
  #state: GroupRejoinState = Object.freeze({
    status: "required",
    reason: "MLS_LOCAL_STATE_UNAVAILABLE",
  });

  get state(): GroupRejoinState {
    return this.#state;
  }

  require(reason: string): void {
    this.#state = Object.freeze({ status: "required", reason });
  }

  request(input: GroupRejoinRequest): void {
    if (input.keyPackage.byteLength === 0) {
      throw new Error("MLS_REJOIN_KEY_PACKAGE_REQUIRED");
    }
    this.#state = Object.freeze({
      status: "awaiting-welcome",
      request: Object.freeze({
        ...input,
        keyPackage: Uint8Array.from(input.keyPackage),
      }),
    });
  }

  acceptWelcome(input: {
    groupHandle: string;
    epoch: number;
    welcome: Uint8Array;
    suppliedByValidMember: boolean;
  }): void {
    if (
      this.#state.status !== "awaiting-welcome" ||
      !input.suppliedByValidMember ||
      input.welcome.byteLength === 0
    ) {
      throw new Error("MLS_REJOIN_WELCOME_INVALID");
    }
    this.#state = Object.freeze({
      status: "joined",
      groupHandle: input.groupHandle,
      epoch: input.epoch,
    });
  }
}
