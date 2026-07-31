import type {
  CollaborationOperation,
  CollaborationProjectId,
  CollaborationSessionId,
} from "../types";
import type {
  DeviceKeyId,
  DeviceKeyState,
  WebCryptoSigner,
} from "../deviceTrust";
import type {
  MlsEpoch,
  MlsGroupId,
} from "./types";
import { MLS_CIPHER_SUITE_ID, MLS_PROTOCOL_VERSION } from "./types";
import type { EncryptedOutbox } from "./encryptedOutbox";

export type CiphertextFingerprint = string & {
  readonly __brand: "CiphertextFingerprint";
};

export type EncryptedOperationRouting = Readonly<{
  encryptionMode: "mls-e2ee";
  protocolVersion: typeof MLS_PROTOCOL_VERSION;
  cipherSuiteId: typeof MLS_CIPHER_SUITE_ID;
  projectId: CollaborationProjectId;
  sessionId: CollaborationSessionId;
  groupId: MlsGroupId;
  epoch: MlsEpoch;
  operationId: string;
  actorId: string;
  accountId: string;
  deviceKeyId: DeviceKeyId;
  clientSequence: number;
  createdAtUnixMs: number;
  contentType: "operation" | "checkpoint";
}>;

export type EncryptedOperationEnvelope = Readonly<{
  routing: EncryptedOperationRouting;
  ciphertext: string;
  ciphertextByteLength: number;
  ciphertextFingerprint: CiphertextFingerprint;
  signatureVersion: 1;
  deviceSignature: string;
}>;

export type MlsApplicationCipher = Readonly<{
  protectApplicationMessage(input: {
    groupHandle: string;
    plaintext: Uint8Array;
    authenticatedData: Uint8Array;
  }): Promise<Uint8Array>;
  unprotectApplicationMessage(input: {
    groupHandle: string;
    privateMessage: Uint8Array;
  }): Promise<Readonly<{
    plaintext: Uint8Array;
    authenticatedData: Uint8Array;
    epoch: number;
  }>>;
}>;

export type CanonicalPayloadSigner = Pick<
  WebCryptoSigner,
  "deviceKeyId" | "signCanonicalPayload" | "verifyCanonicalPayload"
>;

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

function canonicalize(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalize).join(",")}]`;
  }
  const record = value as Readonly<Record<string, unknown>>;
  return `{${Object.keys(record)
    .sort()
    .filter((key) => record[key] !== undefined)
    .map((key) => `${JSON.stringify(key)}:${canonicalize(record[key])}`)
    .join(",")}}`;
}

export function canonicalRoutingBytes(
  routing: EncryptedOperationRouting
): Uint8Array {
  return encoder.encode(canonicalize(routing));
}

export function serializeEncryptedApplicationOperation(
  operation: CollaborationOperation
): Uint8Array {
  return encoder.encode(canonicalize(operation));
}

export function ciphertextToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return globalThis
    .btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/u, "");
}

export function ciphertextFromBase64Url(value: string): Uint8Array {
  if (!value || value.length % 4 === 1 || !/^[A-Za-z0-9_-]+$/u.test(value)) {
    throw new TypeError("E2EE_CIPHERTEXT_ENCODING_INVALID");
  }
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = globalThis.atob(
    base64.padEnd(Math.ceil(base64.length / 4) * 4, "=")
  );
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

export async function computeCiphertextFingerprint(
  ciphertext: Uint8Array,
  subtle = globalThis.crypto.subtle
): Promise<CiphertextFingerprint> {
  const copy = Uint8Array.from(ciphertext);
  const digest = new Uint8Array(await subtle.digest("SHA-256", copy.buffer));
  const hex = [...digest]
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  return `sha256-${hex}` as CiphertextFingerprint;
}

export function canonicalEncryptedEnvelopeSignaturePayload(
  input: Omit<EncryptedOperationEnvelope, "deviceSignature">
): Uint8Array {
  return encoder.encode(canonicalize(input));
}

function unsignedEnvelope(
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

function assertRouting(routing: EncryptedOperationRouting): void {
  if (
    routing.encryptionMode !== "mls-e2ee" ||
    routing.protocolVersion !== MLS_PROTOCOL_VERSION ||
    routing.cipherSuiteId !== MLS_CIPHER_SUITE_ID
  ) {
    throw new TypeError("E2EE_PROTOCOL_BINDING_INVALID");
  }
  if (
    !Number.isSafeInteger(routing.epoch) ||
    routing.epoch < 0 ||
    !Number.isSafeInteger(routing.clientSequence) ||
    routing.clientSequence < 1 ||
    !Number.isSafeInteger(routing.createdAtUnixMs) ||
    routing.createdAtUnixMs < 0
  ) {
    throw new TypeError("E2EE_ROUTING_INTEGER_INVALID");
  }
}

function assertOperationBindings(
  routing: EncryptedOperationRouting,
  operation: CollaborationOperation
): void {
  const bindings = [
    String(operation.projectId) === String(routing.projectId),
    String(operation.sessionId) === String(routing.sessionId),
    String(operation.id) === routing.operationId,
    String(operation.actorId) === routing.actorId,
    operation.clientSequence === routing.clientSequence,
    operation.createdAtUnixMs === routing.createdAtUnixMs,
  ];
  if (bindings.some((matches) => !matches)) {
    throw new Error("E2EE_OPERATION_BINDING_MISMATCH");
  }
}

export async function encryptOperationForSend(input: {
  operation: CollaborationOperation;
  routing: EncryptedOperationRouting;
  groupHandle: string;
  cipher: MlsApplicationCipher;
  signer: CanonicalPayloadSigner;
  outbox: EncryptedOutbox;
  keyState?: DeviceKeyState;
}): Promise<EncryptedOperationEnvelope> {
  assertRouting(input.routing);
  assertOperationBindings(input.routing, input.operation);
  if (input.routing.contentType !== "operation") {
    throw new Error("E2EE_CONTENT_TYPE_INVALID");
  }
  if (input.routing.deviceKeyId !== input.signer.deviceKeyId) {
    throw new Error("E2EE_DEVICE_BINDING_MISMATCH");
  }
  const existing = input.outbox.find(
    input.routing.operationId,
    input.routing.clientSequence
  );
  if (existing) {
    if (
      canonicalize(existing.envelope.routing) !==
      canonicalize(input.routing)
    ) {
      throw new Error("E2EE_CONFLICTING_RETRY");
    }
    return input.outbox.retry(
      input.routing.operationId,
      input.routing.clientSequence
    ).envelope;
  }
  const authenticatedData = canonicalRoutingBytes(input.routing);
  const ciphertext = await input.cipher.protectApplicationMessage({
    groupHandle: input.groupHandle,
    plaintext: serializeEncryptedApplicationOperation(input.operation),
    authenticatedData,
  });
  const unsigned = Object.freeze({
    routing: Object.freeze({ ...input.routing }),
    ciphertext: ciphertextToBase64Url(ciphertext),
    ciphertextByteLength: ciphertext.byteLength,
    ciphertextFingerprint: await computeCiphertextFingerprint(ciphertext),
    signatureVersion: 1 as const,
  });
  const envelope = Object.freeze({
    ...unsigned,
    deviceSignature: await input.signer.signCanonicalPayload({
      payload: canonicalEncryptedEnvelopeSignaturePayload(unsigned),
      ...(input.keyState ? { keyState: input.keyState } : {}),
    }),
  });
  input.outbox.enqueue(envelope);
  return envelope;
}

function equalBytes(left: Uint8Array, right: Uint8Array): boolean {
  return (
    left.byteLength === right.byteLength &&
    left.every((byte, index) => byte === right[index])
  );
}

export async function receiveEncryptedOperation(input: {
  envelope: EncryptedOperationEnvelope;
  expected: Readonly<{
    projectId: CollaborationProjectId;
    sessionId: CollaborationSessionId;
    groupId: MlsGroupId;
    epoch: MlsEpoch;
  }>;
  groupHandle: string;
  cipher: MlsApplicationCipher;
  verifier: CanonicalPayloadSigner;
  publicKeyJwk?: Readonly<JsonWebKey>;
  project(operation: CollaborationOperation): Promise<void> | void;
}): Promise<CollaborationOperation> {
  const { envelope } = input;
  assertRouting(envelope.routing);
  if (
    String(envelope.routing.projectId) !== String(input.expected.projectId) ||
    String(envelope.routing.sessionId) !== String(input.expected.sessionId) ||
    String(envelope.routing.groupId) !== String(input.expected.groupId) ||
    envelope.routing.epoch !== input.expected.epoch
  ) {
    throw new Error("E2EE_RECEIVE_SCOPE_MISMATCH");
  }
  const signatureValid = await input.verifier.verifyCanonicalPayload({
    payload: canonicalEncryptedEnvelopeSignaturePayload(
      unsignedEnvelope(envelope)
    ),
    signature: envelope.deviceSignature,
    ...(input.publicKeyJwk ? { publicKeyJwk: input.publicKeyJwk } : {}),
  });
  if (!signatureValid) throw new Error("E2EE_DEVICE_SIGNATURE_INVALID");
  const ciphertext = ciphertextFromBase64Url(envelope.ciphertext);
  if (ciphertext.byteLength !== envelope.ciphertextByteLength) {
    throw new Error("E2EE_CIPHERTEXT_LENGTH_MISMATCH");
  }
  if (
    (await computeCiphertextFingerprint(ciphertext)) !==
    envelope.ciphertextFingerprint
  ) {
    throw new Error("E2EE_CIPHERTEXT_FINGERPRINT_INVALID");
  }
  const opened = await input.cipher.unprotectApplicationMessage({
    groupHandle: input.groupHandle,
    privateMessage: ciphertext,
  });
  if (
    opened.epoch !== envelope.routing.epoch ||
    !equalBytes(
      opened.authenticatedData,
      canonicalRoutingBytes(envelope.routing)
    )
  ) {
    throw new Error("E2EE_AUTHENTICATED_ROUTING_MISMATCH");
  }
  const operation = JSON.parse(
    decoder.decode(opened.plaintext)
  ) as CollaborationOperation;
  assertOperationBindings(envelope.routing, operation);
  await input.project(operation);
  return operation;
}
