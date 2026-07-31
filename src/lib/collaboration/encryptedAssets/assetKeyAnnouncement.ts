import type { CollaborationProjectId } from "../types";
import type { DeviceKeyState } from "../deviceTrust";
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
} from "../e2ee";
import type { MlsEpoch, MlsGroupId } from "../e2ee";
import { zeroize } from "./assetCryptoProvider";
import type { AssetCryptoProvider } from "./assetCryptoProvider";
import type { AssetKeyBinding, AssetKeyStore } from "./assetKeyStore";
import type { AssetKeyEscrow, SealedAssetKeyEscrow } from "./assetKeyEscrow";
import type { EncryptedAssetOutbox } from "./encryptedAssetOutbox";
import {
  ENCRYPTED_ASSET_ALGORITHM,
  asAssetKeyHandle,
  asEncryptedAssetId,
  asEncryptedAssetKeyId,
  asEncryptedAssetRevision,
  type AssetKeyHandle,
  type EncryptedAssetId,
  type EncryptedAssetKeyId,
  type EncryptedAssetRevision,
} from "./types";

const MAGIC = new TextEncoder().encode("WBAKEY01");
const PAYLOAD_VERSION = 1;
const decoder = new TextDecoder("utf-8", { fatal: true });

export type AssetKeyAnnouncementBinding = Readonly<{
  projectId: CollaborationProjectId;
  assetId: EncryptedAssetId;
  revision: EncryptedAssetRevision;
  keyId: EncryptedAssetKeyId;
  groupId: MlsGroupId;
  epoch: MlsEpoch;
}>;

export type ProtectedAssetKeyAnnouncement = EncryptedOperationEnvelope;

function bytesEqual(left: Uint8Array, right: Uint8Array): boolean {
  return left.byteLength === right.byteLength && left.every((byte, index) => byte === right[index]);
}

async function keyFingerprint(rawKey: Uint8Array): Promise<string> {
  const copy = Uint8Array.from(rawKey);
  try {
    const digest = new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", copy));
    return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
  } finally {
    zeroize(copy);
  }
}

function writeField(target: number[], value: string): void {
  const bytes = new TextEncoder().encode(value);
  if (bytes.byteLength > 0xffff) throw new Error("ASSET_KEY_PAYLOAD_FIELD_TOO_LONG");
  target.push(bytes.byteLength >>> 8, bytes.byteLength & 0xff, ...bytes);
}

function encodeAssetKeyPayload(input: {
  binding: AssetKeyAnnouncementBinding;
  rawKey: Uint8Array;
}): Uint8Array {
  if (input.rawKey.byteLength !== 32) throw new Error("ASSET_KEY_LENGTH_INVALID");
  const output = [...MAGIC, PAYLOAD_VERSION];
  writeField(output, input.binding.projectId);
  writeField(output, input.binding.assetId);
  output.push(
    (input.binding.revision >>> 24) & 0xff,
    (input.binding.revision >>> 16) & 0xff,
    (input.binding.revision >>> 8) & 0xff,
    input.binding.revision & 0xff
  );
  writeField(output, input.binding.keyId);
  writeField(output, ENCRYPTED_ASSET_ALGORITHM);
  output.push(...input.rawKey);
  const encoded = Uint8Array.from(output);
  output.fill(0);
  return encoded;
}

function decodeAssetKeyPayload(payload: Uint8Array): Readonly<{
  projectId: CollaborationProjectId;
  assetId: EncryptedAssetId;
  revision: EncryptedAssetRevision;
  keyId: EncryptedAssetKeyId;
  rawKey: Uint8Array;
}> {
  let offset = 0;
  const take = (length: number): Uint8Array => {
    if (offset + length > payload.byteLength) throw new Error("ASSET_KEY_PAYLOAD_TRUNCATED");
    const value = payload.slice(offset, offset + length);
    offset += length;
    return value;
  };
  if (!bytesEqual(take(MAGIC.byteLength), MAGIC) || take(1)[0] !== PAYLOAD_VERSION) {
    throw new Error("ASSET_KEY_PAYLOAD_VERSION_INVALID");
  }
  const field = (): string => {
    const lengthBytes = take(2);
    return decoder.decode(take((lengthBytes[0]! << 8) | lengthBytes[1]!));
  };
  const projectId = field() as CollaborationProjectId;
  const assetId = asEncryptedAssetId(field());
  const revisionBytes = take(4);
  const revision = asEncryptedAssetRevision(
    new DataView(revisionBytes.buffer, revisionBytes.byteOffset, 4).getUint32(0, false)
  );
  const keyId = asEncryptedAssetKeyId(field());
  if (field() !== ENCRYPTED_ASSET_ALGORITHM) throw new Error("ASSET_KEY_ALGORITHM_INVALID");
  const rawKey = take(32);
  if (offset !== payload.byteLength) {
    zeroize(rawKey);
    throw new Error("ASSET_KEY_PAYLOAD_TRAILING_BYTES");
  }
  return Object.freeze({ projectId, assetId, revision, keyId, rawKey });
}

function expectedOperationId(binding: AssetKeyAnnouncementBinding): string {
  return `asset-key:${binding.assetId}:${String(binding.revision)}:${binding.keyId}:${String(binding.epoch)}`;
}

function assertAnnouncementRouting(
  routing: EncryptedOperationRouting,
  binding: AssetKeyAnnouncementBinding
): void {
  if (
    routing.projectId !== binding.projectId ||
    routing.groupId !== binding.groupId ||
    routing.epoch !== binding.epoch ||
    routing.operationId !== expectedOperationId(binding) ||
    routing.contentType !== "operation"
  ) {
    throw new Error("ASSET_KEY_ANNOUNCEMENT_BINDING_MISMATCH");
  }
}

function unsignedEnvelope(
  envelope: ProtectedAssetKeyAnnouncement
): Omit<EncryptedOperationEnvelope, "deviceSignature"> {
  return {
    routing: envelope.routing,
    ciphertext: envelope.ciphertext,
    ciphertextByteLength: envelope.ciphertextByteLength,
    ciphertextFingerprint: envelope.ciphertextFingerprint,
    signatureVersion: envelope.signatureVersion,
  };
}

export async function protectAssetKeyAnnouncement(input: {
  rawKey: Uint8Array;
  binding: AssetKeyAnnouncementBinding;
  routing: EncryptedOperationRouting;
  groupHandle: string;
  cipher: MlsApplicationCipher;
  signer: CanonicalPayloadSigner;
  outbox: EncryptedAssetOutbox;
  senderState: DeviceKeyState | "removed";
}): Promise<ProtectedAssetKeyAnnouncement> {
  assertAnnouncementRouting(input.routing, input.binding);
  if (input.senderState !== "active") throw new Error("ASSET_KEY_SENDER_NOT_ACTIVE");
  const opaqueRef = expectedOperationId(input.binding);
  const existing = input.outbox.find(opaqueRef);
  if (existing) {
    const existingEnvelope = existing.descriptor.envelope as
      | ProtectedAssetKeyAnnouncement
      | undefined;
    const retryKeyFingerprint = await keyFingerprint(input.rawKey);
    if (
      !existingEnvelope ||
      JSON.stringify(existingEnvelope.routing) !== JSON.stringify(input.routing) ||
      existing.descriptor.keyFingerprint !== retryKeyFingerprint
    ) {
      throw new Error("ASSET_OUTBOX_CONFLICTING_RETRY");
    }
    return existingEnvelope;
  }
  const payload = encodeAssetKeyPayload({ binding: input.binding, rawKey: input.rawKey });
  try {
    const ciphertext = await input.cipher.protectApplicationMessage({
      groupHandle: input.groupHandle,
      plaintext: payload,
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
        keyState: input.senderState,
      }),
    });
    input.outbox.enqueue({
      opaqueRef,
      kind: "announcement",
      ciphertext,
      descriptor: Object.freeze({
        envelope,
        keyFingerprint: await keyFingerprint(input.rawKey),
      }),
    });
    return envelope;
  } finally {
    zeroize(payload);
  }
}

export async function receiveAssetKeyAnnouncement(input: {
  envelope: ProtectedAssetKeyAnnouncement;
  expected: AssetKeyAnnouncementBinding & Readonly<{ accountId: string; deviceKeyId: string }>;
  groupHandle: string;
  cipher: MlsApplicationCipher;
  verifier: CanonicalPayloadSigner;
  provider: AssetCryptoProvider;
  keyStore: AssetKeyStore;
  escrow: AssetKeyEscrow;
  recipientState: DeviceKeyState | "removed";
}): Promise<Readonly<{ handle: AssetKeyHandle; escrow: SealedAssetKeyEscrow }>> {
  if (input.recipientState !== "active") throw new Error("ASSET_KEY_RECIPIENT_NOT_ACTIVE");
  assertAnnouncementRouting(input.envelope.routing, input.expected);
  const unsigned = unsignedEnvelope(input.envelope);
  if (!(await input.verifier.verifyCanonicalPayload({
    payload: canonicalEncryptedEnvelopeSignaturePayload(unsigned),
    signature: input.envelope.deviceSignature,
  }))) {
    throw new Error("ASSET_KEY_ANNOUNCEMENT_SIGNATURE_INVALID");
  }
  const ciphertext = ciphertextFromBase64Url(input.envelope.ciphertext);
  if (
    ciphertext.byteLength !== input.envelope.ciphertextByteLength ||
    await computeCiphertextFingerprint(ciphertext) !== input.envelope.ciphertextFingerprint
  ) {
    throw new Error("ASSET_KEY_ANNOUNCEMENT_CIPHERTEXT_INVALID");
  }
  const opened = await input.cipher.unprotectApplicationMessage({
    groupHandle: input.groupHandle,
    privateMessage: ciphertext,
  });
  let decoded: ReturnType<typeof decodeAssetKeyPayload> | undefined;
  try {
    if (
      opened.epoch !== input.expected.epoch ||
      !bytesEqual(opened.authenticatedData, canonicalRoutingBytes(input.envelope.routing))
    ) {
      throw new Error("ASSET_KEY_ANNOUNCEMENT_AAD_INVALID");
    }
    decoded = decodeAssetKeyPayload(opened.plaintext);
    if (
      decoded.projectId !== input.expected.projectId ||
      decoded.assetId !== input.expected.assetId ||
      decoded.revision !== input.expected.revision ||
      decoded.keyId !== input.expected.keyId
    ) {
      throw new Error("ASSET_KEY_PAYLOAD_BINDING_MISMATCH");
    }
    const binding: AssetKeyBinding = Object.freeze({
      accountId: input.expected.accountId,
      deviceKeyId: input.expected.deviceKeyId,
      projectId: input.expected.projectId,
      assetId: decoded.assetId,
      revision: decoded.revision,
      keyId: decoded.keyId,
    });
    const handle = asAssetKeyHandle(`assetkeyhandle:${decoded.keyId}`);
    const key = await input.provider.importAesGcmKey(decoded.rawKey, ["encrypt", "decrypt"]);
    const sealed = await input.escrow.seal(decoded.rawKey, binding);
    await input.keyStore.put({ handle, binding, cryptoKey: key });
    return Object.freeze({ handle, escrow: sealed });
  } finally {
    if (decoded) zeroize(decoded.rawKey);
    zeroize(opened.plaintext);
  }
}

export { expectedOperationId as assetKeyAnnouncementOperationId };
