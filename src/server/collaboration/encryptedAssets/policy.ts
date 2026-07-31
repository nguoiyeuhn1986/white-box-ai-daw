import { DeviceKeyState } from "@/lib/collaboration/deviceTrust";
import type { BlindEncryptedAssetPublication } from "@/lib/collaboration/encryptedAssets/types";
import { EncryptedAssetServiceError } from "./types";

export type EncryptedAssetStoragePolicy = Readonly<{
  maxChunkCiphertextBytes: number;
  maxChunksPerAsset: number;
  maxCiphertextBytesPerAsset: bigint;
  maxConcurrentSessionsPerDevice: number;
  uploadLeaseTtlMs: number;
}>;

export const DEFAULT_ENCRYPTED_ASSET_STORAGE_POLICY: EncryptedAssetStoragePolicy =
  Object.freeze({
    maxChunkCiphertextBytes: 8 * 1024 * 1024 + 16,
    maxChunksPerAsset: 262_144,
    maxCiphertextBytesPerAsset: BigInt(1024) ** BigInt(4),
    maxConcurrentSessionsPerDevice: 4,
    uploadLeaseTtlMs: 24 * 60 * 60 * 1000,
  });

export function assertCanOpenEncryptedAssetUpload(
  state: DeviceKeyState,
  projectAuthorized: boolean
): void {
  if (!projectAuthorized) throw new EncryptedAssetServiceError("ASSET_AUTHORIZATION_DENIED");
  if (state !== DeviceKeyState.ACTIVE) {
    throw new EncryptedAssetServiceError("ASSET_DEVICE_STATE_DENIED");
  }
}

export function assertCanResumeEncryptedAssetUpload(
  state: DeviceKeyState,
  projectAuthorized: boolean
): void {
  if (!projectAuthorized) throw new EncryptedAssetServiceError("ASSET_AUTHORIZATION_DENIED");
  if (state !== DeviceKeyState.ACTIVE && state !== DeviceKeyState.RETIRING) {
    throw new EncryptedAssetServiceError("ASSET_DEVICE_STATE_DENIED");
  }
}

export function validateBlindUploadDescriptor(
  descriptor: BlindEncryptedAssetPublication,
  policy: EncryptedAssetStoragePolicy
): void {
  if (
    descriptor.protocolVersion !== 1 ||
    descriptor.algorithmVersion !== 1 ||
    descriptor.chunks.length < 1 ||
    descriptor.chunks.length > policy.maxChunksPerAsset ||
    !Number.isSafeInteger(descriptor.encryptedManifest.ciphertextByteLength) ||
    descriptor.encryptedManifest.ciphertextByteLength < 17 ||
    descriptor.encryptedManifest.ciphertextByteLength >
      policy.maxChunkCiphertextBytes ||
    !Number.isSafeInteger(descriptor.totalCiphertextByteLength) ||
    descriptor.totalCiphertextByteLength < 17
  ) {
    throw new EncryptedAssetServiceError("ASSET_UPLOAD_DESCRIPTOR_INVALID");
  }
  let total = BigInt(0);
  descriptor.chunks.forEach((chunk, index) => {
    if (
      chunk.chunkIndex !== index ||
      !Number.isSafeInteger(chunk.ciphertextByteLength) ||
      chunk.ciphertextByteLength < 17 ||
      chunk.ciphertextByteLength > policy.maxChunkCiphertextBytes
    ) {
      throw new EncryptedAssetServiceError("ASSET_UPLOAD_DESCRIPTOR_INVALID");
    }
    total += BigInt(chunk.ciphertextByteLength);
    if (total > policy.maxCiphertextBytesPerAsset) {
      throw new EncryptedAssetServiceError("ASSET_UPLOAD_LIMIT_EXCEEDED");
    }
  });
  if (
    total !== BigInt(descriptor.totalCiphertextByteLength) ||
    total + BigInt(descriptor.encryptedManifest.ciphertextByteLength) >
      policy.maxCiphertextBytesPerAsset
  ) {
    throw new EncryptedAssetServiceError("ASSET_UPLOAD_DESCRIPTOR_INVALID");
  }
}
