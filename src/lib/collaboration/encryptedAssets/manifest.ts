import type { CollaborationProjectId } from "../types";
import type { MlsEpoch, MlsGroupId, MlsMessageRef } from "../e2ee";
import {
  ENCRYPTED_ASSET_ALGORITHM_VERSION,
  ENCRYPTED_ASSET_PROTOCOL_VERSION,
  EncryptedAssetModelError,
  type BlindEncryptedAssetPublication,
  type EncryptedAssetCiphertextChunk,
  type EncryptedAssetId,
  type EncryptedAssetKeyId,
  type EncryptedAssetManifestId,
  type EncryptedAssetPrivateChunk,
  type EncryptedAssetPrivateManifest,
  type EncryptedAssetRevision,
  type LocalPlaintextAssetMetadata,
  type SealedAssetKeyAnnouncement,
  type CiphertextSha256,
} from "./types";

function freezeLocalMetadata(
  metadata: LocalPlaintextAssetMetadata
): LocalPlaintextAssetMetadata {
  if (
    !metadata.filename ||
    !metadata.mediaType ||
    !metadata.codec ||
    !Number.isFinite(metadata.durationMs) ||
    metadata.durationMs < 0 ||
    !Number.isSafeInteger(metadata.sampleRateHz) ||
    metadata.sampleRateHz < 1 ||
    !Number.isSafeInteger(metadata.channelCount) ||
    metadata.channelCount < 1 ||
    !Number.isSafeInteger(metadata.plaintextByteLength) ||
    metadata.plaintextByteLength < 1 ||
    (metadata.localPlaintextSha256 !== undefined &&
      !/^sha256-[0-9a-f]{64}$/u.test(metadata.localPlaintextSha256))
  ) {
    throw new EncryptedAssetModelError("ASSET_MANIFEST_INVALID");
  }
  return Object.freeze({ ...metadata });
}

function freezePrivateChunk(
  chunk: EncryptedAssetPrivateChunk,
  expectedIndex: number
): EncryptedAssetPrivateChunk {
  if (
    chunk.chunkIndex !== expectedIndex ||
    chunk.iv.length !== 12 ||
    chunk.iv.some(
      (byte) => !Number.isInteger(byte) || byte < 0 || byte > 255
    ) ||
    !Number.isSafeInteger(chunk.plaintextChunkLength) ||
    chunk.plaintextChunkLength < 1
  ) {
    throw new EncryptedAssetModelError("ASSET_MANIFEST_INVALID");
  }
  return Object.freeze({
    ...chunk,
    iv: Object.freeze([...chunk.iv]),
  });
}

export function createEncryptedAssetPrivateManifest(input: {
  projectId: CollaborationProjectId;
  assetId: EncryptedAssetId;
  revision: EncryptedAssetRevision;
  keyId: EncryptedAssetKeyId;
  manifestId: EncryptedAssetManifestId;
  localMetadata: LocalPlaintextAssetMetadata;
  chunks: readonly EncryptedAssetPrivateChunk[];
}): EncryptedAssetPrivateManifest {
  if (input.chunks.length < 1) {
    throw new EncryptedAssetModelError("ASSET_MANIFEST_INVALID");
  }
  const chunks = input.chunks.map(freezePrivateChunk);
  const plannedPlaintextBytes = chunks.reduce(
    (total, chunk) => total + chunk.plaintextChunkLength,
    0
  );
  if (plannedPlaintextBytes !== input.localMetadata.plaintextByteLength) {
    throw new EncryptedAssetModelError("ASSET_MANIFEST_INVALID");
  }
  return Object.freeze({
    protocolVersion: ENCRYPTED_ASSET_PROTOCOL_VERSION,
    projectId: input.projectId,
    assetId: input.assetId,
    revision: input.revision,
    keyId: input.keyId,
    manifestId: input.manifestId,
    localMetadata: freezeLocalMetadata(input.localMetadata),
    chunks: Object.freeze(chunks),
  });
}

function freezeCiphertextChunk(
  chunk: EncryptedAssetCiphertextChunk,
  expectedIndex: number
): EncryptedAssetCiphertextChunk {
  if (
    chunk.chunkIndex !== expectedIndex ||
    !Number.isSafeInteger(chunk.ciphertextByteLength) ||
    chunk.ciphertextByteLength < 17
  ) {
    throw new EncryptedAssetModelError("ASSET_MANIFEST_INVALID");
  }
  return Object.freeze({ ...chunk });
}

export function createBlindEncryptedAssetPublication(input: {
  projectId: CollaborationProjectId;
  assetId: EncryptedAssetId;
  revision: EncryptedAssetRevision;
  encryptedManifest: Readonly<{
    manifestId: EncryptedAssetManifestId;
    ciphertextSha256: CiphertextSha256;
    ciphertextByteLength: number;
  }>;
  chunks: readonly EncryptedAssetCiphertextChunk[];
}): BlindEncryptedAssetPublication {
  if (
    input.chunks.length < 1 ||
    !Number.isSafeInteger(input.encryptedManifest.ciphertextByteLength) ||
    input.encryptedManifest.ciphertextByteLength < 17
  ) {
    throw new EncryptedAssetModelError("ASSET_MANIFEST_INVALID");
  }
  const chunks = input.chunks.map(freezeCiphertextChunk);
  const totalCiphertextByteLength = chunks.reduce(
    (total, chunk) => total + chunk.ciphertextByteLength,
    0
  );
  if (!Number.isSafeInteger(totalCiphertextByteLength)) {
    throw new EncryptedAssetModelError("ASSET_CHUNK_COUNT_OVERFLOW");
  }
  return Object.freeze({
    protocolVersion: ENCRYPTED_ASSET_PROTOCOL_VERSION,
    algorithmVersion: ENCRYPTED_ASSET_ALGORITHM_VERSION,
    projectId: input.projectId,
    assetId: input.assetId,
    revision: input.revision,
    encryptedManifest: Object.freeze({ ...input.encryptedManifest }),
    chunks: Object.freeze(chunks),
    totalCiphertextByteLength,
  });
}

export function createSealedAssetKeyAnnouncement(input: {
  projectId: CollaborationProjectId;
  assetId: EncryptedAssetId;
  revision: EncryptedAssetRevision;
  keyId: EncryptedAssetKeyId;
  groupId: MlsGroupId;
  epoch: MlsEpoch;
  privateMessageRef: MlsMessageRef;
}): SealedAssetKeyAnnouncement {
  if (
    !input.projectId ||
    !input.assetId ||
    !input.keyId ||
    !input.groupId ||
    !input.privateMessageRef ||
    !Number.isSafeInteger(input.epoch) ||
    input.epoch < 0
  ) {
    throw new EncryptedAssetModelError("ASSET_KEY_ANNOUNCEMENT_INVALID");
  }
  return Object.freeze({
    protocolVersion: ENCRYPTED_ASSET_PROTOCOL_VERSION,
    ...input,
  });
}
