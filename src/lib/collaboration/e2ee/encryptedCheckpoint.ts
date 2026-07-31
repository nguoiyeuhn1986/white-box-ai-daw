import type {
  CollaborationProjectId,
  CollaborationSessionId,
} from "../types";
import type { DeviceKeyState } from "../deviceTrust";
import type { EncryptedOutbox } from "./encryptedOutbox";
import {
  canonicalEncryptedEnvelopeSignaturePayload,
  canonicalRoutingBytes,
  ciphertextFromBase64Url,
  ciphertextToBase64Url,
  computeCiphertextFingerprint,
  type CanonicalPayloadSigner,
  type EncryptedOperationEnvelope,
  type EncryptedOperationRouting,
  type MlsApplicationCipher,
} from "./encryptedOperationPipeline";
import type { MlsEpoch, MlsGroupId } from "./types";

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

function canonicalCheckpoint(value: unknown): Uint8Array {
  return encoder.encode(JSON.stringify(value));
}

export async function createEncryptedCheckpoint<T>(input: {
  checkpoint: T;
  routing: EncryptedOperationRouting;
  groupHandle: string;
  cipher: MlsApplicationCipher;
  signer: CanonicalPayloadSigner;
  outbox: EncryptedOutbox;
  keyState?: DeviceKeyState;
}): Promise<EncryptedOperationEnvelope> {
  if (input.routing.contentType !== "checkpoint") {
    throw new Error("E2EE_CHECKPOINT_CONTENT_TYPE_INVALID");
  }
  const ciphertext = await input.cipher.protectApplicationMessage({
    groupHandle: input.groupHandle,
    plaintext: canonicalCheckpoint(input.checkpoint),
    authenticatedData: canonicalRoutingBytes(input.routing),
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

export async function restoreEncryptedCheckpoint<T>(input: {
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
  restore(checkpoint: T): Promise<void> | void;
}): Promise<T> {
  const { envelope } = input;
  if (
    envelope.routing.contentType !== "checkpoint" ||
    String(envelope.routing.projectId) !== String(input.expected.projectId) ||
    String(envelope.routing.sessionId) !== String(input.expected.sessionId) ||
    String(envelope.routing.groupId) !== String(input.expected.groupId) ||
    envelope.routing.epoch !== input.expected.epoch
  ) {
    throw new Error("E2EE_CHECKPOINT_SCOPE_MISMATCH");
  }
  const unsigned = {
    routing: envelope.routing,
    ciphertext: envelope.ciphertext,
    ciphertextByteLength: envelope.ciphertextByteLength,
    ciphertextFingerprint: envelope.ciphertextFingerprint,
    signatureVersion: envelope.signatureVersion,
  };
  if (
    !(await input.verifier.verifyCanonicalPayload({
      payload: canonicalEncryptedEnvelopeSignaturePayload(unsigned),
      signature: envelope.deviceSignature,
      ...(input.publicKeyJwk ? { publicKeyJwk: input.publicKeyJwk } : {}),
    }))
  ) {
    throw new Error("E2EE_DEVICE_SIGNATURE_INVALID");
  }
  const ciphertext = ciphertextFromBase64Url(envelope.ciphertext);
  if (
    ciphertext.byteLength !== envelope.ciphertextByteLength ||
    (await computeCiphertextFingerprint(ciphertext)) !==
      envelope.ciphertextFingerprint
  ) {
    throw new Error("E2EE_CIPHERTEXT_INVALID");
  }
  const opened = await input.cipher.unprotectApplicationMessage({
    groupHandle: input.groupHandle,
    privateMessage: ciphertext,
  });
  const expectedAad = canonicalRoutingBytes(envelope.routing);
  if (
    opened.epoch !== envelope.routing.epoch ||
    opened.authenticatedData.byteLength !== expectedAad.byteLength ||
    !opened.authenticatedData.every((byte, index) => byte === expectedAad[index])
  ) {
    throw new Error("E2EE_CHECKPOINT_AAD_MISMATCH");
  }
  const checkpoint = JSON.parse(decoder.decode(opened.plaintext)) as T;
  await input.restore(checkpoint);
  return checkpoint;
}
