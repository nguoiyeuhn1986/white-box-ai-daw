import type {
  MlsDeviceCredentialHandle,
  MlsEpoch,
  MlsGroupId,
  MlsKeyPackageRef,
  MlsMessageRef,
  OpaqueMlsEncodedMessage,
} from "./types";

export type MlsDeviceCredentialMaterial = Readonly<{
  handle: MlsDeviceCredentialHandle;
  protocolVersion: 1;
  cipherSuiteId: 0x0001;
  persistenceCapability: "ephemeral";
  publicCredential: OpaqueMlsEncodedMessage;
  signaturePublicKey: OpaqueMlsEncodedMessage;
  keyPackage: MlsKeyPackage;
}>;

export interface MlsDeviceCredentialProvider {
  initialize(): Promise<void>;
  createDeviceCredential(input: {
    identity: string;
    persistence?: "ephemeral" | "durable";
  }): Promise<MlsDeviceCredentialMaterial>;
  dispose(handle: MlsDeviceCredentialHandle): Promise<boolean>;
}

export type MlsGroupStateHandle = string & {
  readonly __brand: "MlsGroupStateHandle";
};

export type MlsProposalKind = "add" | "update" | "remove";

export type MlsGroupState = Readonly<{
  handle: MlsGroupStateHandle;
  groupId: MlsGroupId;
  epoch: MlsEpoch;
}>;

export type MlsKeyPackage = Readonly<{
  reference: MlsKeyPackageRef;
  encoded: OpaqueMlsEncodedMessage;
}>;

export type MlsProposal = Readonly<{
  kind: MlsProposalKind;
  messageRef: MlsMessageRef;
  encoded: OpaqueMlsEncodedMessage;
}>;

export type MlsCommitResult = Readonly<{
  state: MlsGroupState;
  commit: OpaqueMlsEncodedMessage;
  messageRef: MlsMessageRef;
}>;

export type MlsProtectedApplicationMessage = Readonly<{
  epoch: MlsEpoch;
  ciphertext: OpaqueMlsEncodedMessage;
  messageRef: MlsMessageRef;
}>;

export interface MlsEncryptionProvider {
  createGroup(input: {
    groupId: MlsGroupId;
    creatorKeyPackage: MlsKeyPackage;
  }): Promise<MlsGroupState>;

  createKeyPackage(): Promise<MlsKeyPackage>;

  joinGroup(input: {
    keyPackage: MlsKeyPackage;
    welcome: OpaqueMlsEncodedMessage;
  }): Promise<MlsGroupState>;

  proposeAdd(input: {
    state: MlsGroupState;
    keyPackage: MlsKeyPackage;
  }): Promise<MlsProposal>;

  proposeUpdate(input: {
    state: MlsGroupState;
    keyPackage: MlsKeyPackage;
  }): Promise<MlsProposal>;

  proposeRemove(input: {
    state: MlsGroupState;
    removedKeyPackageRef: MlsKeyPackageRef;
  }): Promise<MlsProposal>;

  commit(input: {
    state: MlsGroupState;
    proposals: readonly MlsProposal[];
  }): Promise<MlsCommitResult>;

  protectApplicationMessage(input: {
    state: MlsGroupState;
    plaintext: Uint8Array;
  }): Promise<MlsProtectedApplicationMessage>;

  unprotectApplicationMessage(input: {
    state: MlsGroupState;
    ciphertext: OpaqueMlsEncodedMessage;
  }): Promise<Uint8Array>;
}
