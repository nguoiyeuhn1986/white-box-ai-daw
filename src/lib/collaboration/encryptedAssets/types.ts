import type { CollaborationProjectId } from "../types";
import type { MlsEpoch, MlsGroupId, MlsMessageRef } from "../e2ee";

export const ENCRYPTED_ASSET_PROTOCOL_VERSION = 1 as const;
export const ENCRYPTED_ASSET_ALGORITHM_VERSION = 1 as const;
export const ENCRYPTED_ASSET_ALGORITHM = "AES-256-GCM" as const;
export const ENCRYPTED_ASSET_AUTH_TAG_BITS = 128 as const;
export const ENCRYPTED_ASSET_CIPHERTEXT_HASH = "SHA-256" as const;

export type EncryptedAssetId = string & { readonly __brand: "EncryptedAssetId" };
export type EncryptedAssetRevision = number & {
  readonly __brand: "EncryptedAssetRevision";
};
export type EncryptedAssetKeyId = string & {
  readonly __brand: "EncryptedAssetKeyId";
};
export type EncryptedAssetManifestId = string & {
  readonly __brand: "EncryptedAssetManifestId";
};
export type EncryptedAssetChunkId = string & {
  readonly __brand: "EncryptedAssetChunkId";
};
export type CiphertextSha256 = string & {
  readonly __brand: "CiphertextSha256";
};
export type AssetKeyHandle = string & { readonly __brand: "AssetKeyHandle" };
export type AssetChunkIndex = number & { readonly __brand: "AssetChunkIndex" };

export type EncryptedAssetValidationCode =
  | "ASSET_IDENTIFIER_INVALID"
  | "ASSET_REVISION_INVALID"
  | "ASSET_CHUNK_INDEX_INVALID"
  | "ASSET_CIPHERTEXT_SHA256_INVALID"
  | "ASSET_EMPTY"
  | "ASSET_CHUNK_SIZE_INVALID"
  | "ASSET_CHUNK_COUNT_OVERFLOW"
  | "ASSET_NONCE_PREFIX_INVALID"
  | "ASSET_NONCE_REUSE_FORBIDDEN"
  | "ASSET_AAD_INVALID"
  | "ASSET_MANIFEST_INVALID"
  | "ASSET_PUBLICATION_PRIVATE_METADATA_FORBIDDEN"
  | "ASSET_KEY_EXPOSURE_FORBIDDEN"
  | "ASSET_KEY_ANNOUNCEMENT_INVALID"
  | "ASSET_PROTOCOL_DOWNGRADE_FORBIDDEN"
  | "ASSET_RETRY_CIPHERTEXT_MISMATCH";

export class EncryptedAssetModelError extends Error {
  readonly code: EncryptedAssetValidationCode;

  constructor(code: EncryptedAssetValidationCode, message = code) {
    super(message);
    this.name = "EncryptedAssetModelError";
    this.code = code;
  }
}

function brandedId<T extends string>(value: string): T {
  if (
    value.length < 8 ||
    value.length > 160 ||
    !/^[A-Za-z0-9][A-Za-z0-9._:@/-]*$/u.test(value)
  ) {
    throw new EncryptedAssetModelError("ASSET_IDENTIFIER_INVALID");
  }
  return value as T;
}

export const asEncryptedAssetId = (value: string) =>
  brandedId<EncryptedAssetId>(value);
export const asEncryptedAssetKeyId = (value: string) =>
  brandedId<EncryptedAssetKeyId>(value);
export const asEncryptedAssetManifestId = (value: string) =>
  brandedId<EncryptedAssetManifestId>(value);
export const asEncryptedAssetChunkId = (value: string) =>
  brandedId<EncryptedAssetChunkId>(value);
export const asAssetKeyHandle = (value: string) =>
  brandedId<AssetKeyHandle>(value);

export function asEncryptedAssetRevision(value: number): EncryptedAssetRevision {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new EncryptedAssetModelError("ASSET_REVISION_INVALID");
  }
  return value as EncryptedAssetRevision;
}

export function asAssetChunkIndex(value: number): AssetChunkIndex {
  if (!Number.isInteger(value) || value < 0 || value > 0xffff_ffff) {
    throw new EncryptedAssetModelError("ASSET_CHUNK_INDEX_INVALID");
  }
  return value as AssetChunkIndex;
}

export function asCiphertextSha256(value: string): CiphertextSha256 {
  if (!/^sha256-[0-9a-f]{64}$/u.test(value)) {
    throw new EncryptedAssetModelError("ASSET_CIPHERTEXT_SHA256_INVALID");
  }
  return value as CiphertextSha256;
}

export type LocalPlaintextAssetMetadata = Readonly<{
  filename: string;
  mediaType: string;
  codec: string;
  durationMs: number;
  sampleRateHz: number;
  channelCount: number;
  plaintextByteLength: number;
  localPlaintextSha256?: string;
}>;

export type EncryptedAssetPrivateChunk = Readonly<{
  chunkId: EncryptedAssetChunkId;
  chunkIndex: AssetChunkIndex;
  iv: readonly number[];
  plaintextChunkLength: number;
}>;

export type EncryptedAssetPrivateManifest = Readonly<{
  protocolVersion: typeof ENCRYPTED_ASSET_PROTOCOL_VERSION;
  projectId: CollaborationProjectId;
  assetId: EncryptedAssetId;
  revision: EncryptedAssetRevision;
  keyId: EncryptedAssetKeyId;
  manifestId: EncryptedAssetManifestId;
  localMetadata: LocalPlaintextAssetMetadata;
  chunks: readonly EncryptedAssetPrivateChunk[];
}>;

export type EncryptedAssetCiphertextChunk = Readonly<{
  chunkId: EncryptedAssetChunkId;
  chunkIndex: AssetChunkIndex;
  ciphertextSha256: CiphertextSha256;
  ciphertextByteLength: number;
}>;

export type BlindEncryptedAssetPublication = Readonly<{
  protocolVersion: typeof ENCRYPTED_ASSET_PROTOCOL_VERSION;
  algorithmVersion: typeof ENCRYPTED_ASSET_ALGORITHM_VERSION;
  projectId: CollaborationProjectId;
  assetId: EncryptedAssetId;
  revision: EncryptedAssetRevision;
  encryptedManifest: Readonly<{
    manifestId: EncryptedAssetManifestId;
    ciphertextSha256: CiphertextSha256;
    ciphertextByteLength: number;
  }>;
  chunks: readonly EncryptedAssetCiphertextChunk[];
  totalCiphertextByteLength: number;
}>;

export type SealedAssetKeyAnnouncement = Readonly<{
  protocolVersion: typeof ENCRYPTED_ASSET_PROTOCOL_VERSION;
  projectId: CollaborationProjectId;
  assetId: EncryptedAssetId;
  revision: EncryptedAssetRevision;
  keyId: EncryptedAssetKeyId;
  groupId: MlsGroupId;
  epoch: MlsEpoch;
  privateMessageRef: MlsMessageRef;
}>;
