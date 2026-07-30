import type {
  CollaborationProjectId,
  CollaborationSessionId,
} from "../types";

export type CollaborationEncryptionMode = "plaintext" | "mls-e2ee";

export const MLS_PROTOCOL_VERSION = 1 as const;
export const MLS_CIPHER_SUITE_ID = 0x0001 as const;

export type MlsGroupId = string & { readonly __brand: "MlsGroupId" };
export type MlsEpoch = number & { readonly __brand: "MlsEpoch" };
export type MlsKeyPackageRef = string & {
  readonly __brand: "MlsKeyPackageRef";
};
export type MlsMessageRef = string & { readonly __brand: "MlsMessageRef" };
export type MlsDeviceCredentialHandle = string & {
  readonly __brand: "MlsDeviceCredentialHandle";
};
export type MlsCredentialFingerprint = string & {
  readonly __brand: "MlsCredentialFingerprint";
};
export type MlsKeyPackageFingerprint = string & {
  readonly __brand: "MlsKeyPackageFingerprint";
};
export type MlsPersistenceCapability = "ephemeral";

const SAFE_REFERENCE = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/u;
const opaqueMessages = new WeakSet<object>();

function asSafeReference<T extends string>(value: string, label: string): T {
  if (!SAFE_REFERENCE.test(value)) {
    throw new TypeError(`${label} must be a safe 8-128 character reference`);
  }
  return value as T;
}

export function asMlsGroupId(value: string): MlsGroupId {
  return asSafeReference<MlsGroupId>(value, "MLS group ID");
}

export function asMlsEpoch(value: number): MlsEpoch {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError("MLS epoch must be a non-negative safe integer");
  }
  return value as MlsEpoch;
}

export function asMlsKeyPackageRef(value: string): MlsKeyPackageRef {
  return asSafeReference<MlsKeyPackageRef>(value, "MLS KeyPackage reference");
}

export function asMlsMessageRef(value: string): MlsMessageRef {
  return asSafeReference<MlsMessageRef>(value, "MLS message reference");
}

export function asMlsDeviceCredentialHandle(
  value: string
): MlsDeviceCredentialHandle {
  if (!/^mlscred_[a-f0-9]{32}$/u.test(value)) {
    throw new TypeError("MLS device credential handle is invalid");
  }
  return value as MlsDeviceCredentialHandle;
}

export function asMlsCredentialFingerprint(
  value: string
): MlsCredentialFingerprint {
  if (!/^sha256-[a-f0-9]{64}$/u.test(value)) {
    throw new TypeError("MLS credential fingerprint is invalid");
  }
  return value as MlsCredentialFingerprint;
}

export function asMlsKeyPackageFingerprint(
  value: string
): MlsKeyPackageFingerprint {
  if (!/^sha256-[a-f0-9]{64}$/u.test(value)) {
    throw new TypeError("MLS KeyPackage fingerprint is invalid");
  }
  return value as MlsKeyPackageFingerprint;
}

export type OpaqueMlsEncodedMessage = Readonly<{
  byteLength: number;
  byteAt(index: number): number;
  toUint8Array(): Uint8Array;
  readonly __brand: "OpaqueMlsEncodedMessage";
}>;

export function createOpaqueMlsEncodedMessage(
  encoded: Uint8Array
): OpaqueMlsEncodedMessage {
  if (!(encoded instanceof Uint8Array) || encoded.byteLength === 0) {
    throw new TypeError("MLS encoded message must contain opaque bytes");
  }
  const bytes = Uint8Array.from(encoded);
  const message = Object.freeze({
    byteLength: bytes.byteLength,
    byteAt(index: number): number {
      if (!Number.isSafeInteger(index) || index < 0 || index >= bytes.byteLength) {
        throw new RangeError("MLS encoded message byte index is out of range");
      }
      return bytes[index];
    },
    toUint8Array(): Uint8Array {
      return Uint8Array.from(bytes);
    },
  }) as unknown as OpaqueMlsEncodedMessage;
  opaqueMessages.add(message);
  return message;
}

export function isOpaqueMlsEncodedMessage(
  value: unknown
): value is OpaqueMlsEncodedMessage {
  return typeof value === "object" && value !== null && opaqueMessages.has(value);
}

export type EncryptedCollaborationContentType =
  | "application"
  | "proposal"
  | "commit"
  | "welcome";

export type EncryptedCollaborationRoutingHeader = Readonly<{
  encryptionMode: "mls-e2ee";
  protocolVersion: typeof MLS_PROTOCOL_VERSION;
  cipherSuiteId: typeof MLS_CIPHER_SUITE_ID;
  projectId: CollaborationProjectId;
  sessionId: CollaborationSessionId;
  groupId: MlsGroupId;
  epoch: MlsEpoch;
  messageRef: MlsMessageRef;
  contentType: EncryptedCollaborationContentType;
}>;

export type EncryptedCollaborationEnvelope = Readonly<{
  routing: EncryptedCollaborationRoutingHeader;
  ciphertext: OpaqueMlsEncodedMessage;
}>;

export function validateMlsProtocolContract(
  protocolVersion: number,
  cipherSuiteId: number
): readonly string[] {
  const diagnostics: string[] = [];
  if (protocolVersion !== MLS_PROTOCOL_VERSION) {
    diagnostics.push("MLS_PROTOCOL_VERSION_UNSUPPORTED");
  }
  if (cipherSuiteId !== MLS_CIPHER_SUITE_ID) {
    diagnostics.push("MLS_CIPHER_SUITE_UNSUPPORTED");
  }
  return Object.freeze(diagnostics);
}

export function createEncryptedCollaborationRoutingHeader(input: {
  protocolVersion: number;
  cipherSuiteId: number;
  projectId: CollaborationProjectId;
  sessionId: CollaborationSessionId;
  groupId: MlsGroupId;
  epoch: number;
  messageRef: MlsMessageRef;
  contentType: EncryptedCollaborationContentType;
}): EncryptedCollaborationRoutingHeader {
  const diagnostics = validateMlsProtocolContract(
    input.protocolVersion,
    input.cipherSuiteId
  );
  if (diagnostics.length > 0) {
    throw new TypeError(diagnostics.join(","));
  }
  return Object.freeze({
    encryptionMode: "mls-e2ee",
    protocolVersion: MLS_PROTOCOL_VERSION,
    cipherSuiteId: MLS_CIPHER_SUITE_ID,
    projectId: input.projectId,
    sessionId: input.sessionId,
    groupId: input.groupId,
    epoch: asMlsEpoch(input.epoch),
    messageRef: input.messageRef,
    contentType: input.contentType,
  });
}

export function createEncryptedCollaborationEnvelope(input: {
  routing: EncryptedCollaborationRoutingHeader;
  ciphertext: OpaqueMlsEncodedMessage;
}): EncryptedCollaborationEnvelope {
  if (!isOpaqueMlsEncodedMessage(input.ciphertext)) {
    throw new TypeError("Encrypted envelope requires opaque MLS ciphertext");
  }
  return Object.freeze({
    routing: input.routing,
    ciphertext: input.ciphertext,
  });
}

export function validateEncryptedCollaborationEnvelope(
  envelope: EncryptedCollaborationEnvelope
): readonly string[] {
  const diagnostics = [
    ...validateMlsProtocolContract(
      envelope.routing.protocolVersion,
      envelope.routing.cipherSuiteId
    ),
  ];
  if (
    !Number.isSafeInteger(envelope.routing.epoch) ||
    envelope.routing.epoch < 0
  ) {
    diagnostics.push("MLS_EPOCH_INVALID");
  }
  if (!isOpaqueMlsEncodedMessage(envelope.ciphertext)) {
    diagnostics.push("MLS_CIPHERTEXT_INVALID");
  }
  return Object.freeze(diagnostics);
}
