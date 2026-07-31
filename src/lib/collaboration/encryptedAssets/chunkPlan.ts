import {
  EncryptedAssetModelError,
  asAssetChunkIndex,
  type AssetChunkIndex,
} from "./types";

export const DEFAULT_ENCRYPTED_ASSET_CHUNK_SIZE = 1024 * 1024;
export const MIN_ENCRYPTED_ASSET_CHUNK_SIZE = 64 * 1024;
export const MAX_ENCRYPTED_ASSET_CHUNK_SIZE = 8 * 1024 * 1024;
// 0xffffffff is reserved for private-manifest encryption.
export const MAX_ENCRYPTED_ASSET_CHUNK_COUNT = 0xffff_ffff;

export type EncryptedAssetChunkPlanEntry = Readonly<{
  chunkIndex: AssetChunkIndex;
  plaintextOffset: bigint;
  plaintextChunkLength: number;
}>;

export type EncryptedAssetChunkPlan = Readonly<{
  chunkSize: number;
  totalPlaintextByteLength: bigint;
  totalChunkCount: number;
  chunks: readonly EncryptedAssetChunkPlanEntry[];
}>;

function assertChunkSize(chunkSize: number): void {
  if (
    !Number.isSafeInteger(chunkSize) ||
    chunkSize < MIN_ENCRYPTED_ASSET_CHUNK_SIZE ||
    chunkSize > MAX_ENCRYPTED_ASSET_CHUNK_SIZE
  ) {
    throw new EncryptedAssetModelError("ASSET_CHUNK_SIZE_INVALID");
  }
}

export function planEncryptedAssetChunks(
  plaintextByteLength: bigint,
  chunkSize = DEFAULT_ENCRYPTED_ASSET_CHUNK_SIZE
): EncryptedAssetChunkPlan {
  assertChunkSize(chunkSize);
  if (plaintextByteLength <= BigInt(0)) {
    throw new EncryptedAssetModelError("ASSET_EMPTY");
  }
  const size = BigInt(chunkSize);
  const count = (plaintextByteLength + size - BigInt(1)) / size;
  if (count > BigInt(MAX_ENCRYPTED_ASSET_CHUNK_COUNT)) {
    throw new EncryptedAssetModelError("ASSET_CHUNK_COUNT_OVERFLOW");
  }
  const totalChunkCount = Number(count);
  const chunks = Array.from({ length: totalChunkCount }, (_, index) => {
    const plaintextOffset = BigInt(index) * size;
    const remaining = plaintextByteLength - plaintextOffset;
    return Object.freeze({
      chunkIndex: asAssetChunkIndex(index),
      plaintextOffset,
      plaintextChunkLength: Number(remaining < size ? remaining : size),
    });
  });
  return Object.freeze({
    chunkSize,
    totalPlaintextByteLength: plaintextByteLength,
    totalChunkCount,
    chunks: Object.freeze(chunks),
  });
}
