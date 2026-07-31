import type { CollaborationProjectId } from "../types";
import {
  ENCRYPTED_ASSET_PROTOCOL_VERSION,
  EncryptedAssetModelError,
  asAssetChunkIndex,
  type AssetChunkIndex,
  type EncryptedAssetCiphertextChunk,
  type EncryptedAssetId,
  type EncryptedAssetKeyId,
  type EncryptedAssetRevision,
} from "./types";

export const ENCRYPTED_ASSET_NONCE_PREFIX_BYTES = 8;
export const ENCRYPTED_ASSET_NONCE_BYTES = 12;

export function createAssetNoncePrefix(bytes: Uint8Array): readonly number[] {
  if (bytes.byteLength !== ENCRYPTED_ASSET_NONCE_PREFIX_BYTES) {
    throw new EncryptedAssetModelError("ASSET_NONCE_PREFIX_INVALID");
  }
  return Object.freeze(Array.from(bytes));
}

export function deriveAssetChunkNonce(
  prefix: readonly number[],
  chunkIndex: AssetChunkIndex
): readonly number[] {
  if (
    prefix.length !== ENCRYPTED_ASSET_NONCE_PREFIX_BYTES ||
    prefix.some((byte) => !Number.isInteger(byte) || byte < 0 || byte > 255)
  ) {
    throw new EncryptedAssetModelError("ASSET_NONCE_PREFIX_INVALID");
  }
  const index = asAssetChunkIndex(chunkIndex);
  const nonce = new Uint8Array(ENCRYPTED_ASSET_NONCE_BYTES);
  nonce.set(prefix, 0);
  new DataView(nonce.buffer).setUint32(8, index, false);
  return Object.freeze(Array.from(nonce));
}

export type EncryptedAssetChunkAad = Readonly<{
  protocolVersion: typeof ENCRYPTED_ASSET_PROTOCOL_VERSION;
  projectId: CollaborationProjectId;
  assetId: EncryptedAssetId;
  revision: EncryptedAssetRevision;
  keyId: EncryptedAssetKeyId;
  chunkIndex: AssetChunkIndex;
  totalChunkCount: number;
  plaintextChunkLength: number;
}>;

export function canonicalEncryptedAssetChunkAad(
  input: EncryptedAssetChunkAad
): Uint8Array {
  if (
    input.protocolVersion !== ENCRYPTED_ASSET_PROTOCOL_VERSION ||
    !Number.isSafeInteger(input.totalChunkCount) ||
    input.totalChunkCount < 1 ||
    input.totalChunkCount > 0x1_0000_0000 ||
    !Number.isSafeInteger(input.plaintextChunkLength) ||
    input.plaintextChunkLength < 1
  ) {
    throw new EncryptedAssetModelError("ASSET_AAD_INVALID");
  }
  const canonical = {
    assetId: input.assetId,
    chunkIndex: asAssetChunkIndex(input.chunkIndex),
    keyId: input.keyId,
    plaintextChunkLength: input.plaintextChunkLength,
    projectId: input.projectId,
    protocolVersion: input.protocolVersion,
    revision: input.revision,
    totalChunkCount: input.totalChunkCount,
  };
  return new TextEncoder().encode(JSON.stringify(canonical));
}

function sameChunk(
  left: EncryptedAssetCiphertextChunk,
  right: EncryptedAssetCiphertextChunk
): boolean {
  return (
    left.chunkId === right.chunkId &&
    left.chunkIndex === right.chunkIndex &&
    left.ciphertextSha256 === right.ciphertextSha256 &&
    left.ciphertextByteLength === right.ciphertextByteLength
  );
}

export function reuseEncryptedChunkForExactRetry(
  encryptedChunk: EncryptedAssetCiphertextChunk,
  retryDescriptor: EncryptedAssetCiphertextChunk
): EncryptedAssetCiphertextChunk {
  if (!sameChunk(encryptedChunk, retryDescriptor)) {
    throw new EncryptedAssetModelError("ASSET_RETRY_CIPHERTEXT_MISMATCH");
  }
  return encryptedChunk;
}
