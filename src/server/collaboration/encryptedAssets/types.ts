import type { DeviceKeyState } from "@/lib/collaboration/deviceTrust";
import type {
  BlindEncryptedAssetPublication,
  CiphertextSha256,
  EncryptedAssetId,
  EncryptedAssetRevision,
} from "@/lib/collaboration/encryptedAssets/types";

export type EncryptedAssetUploadSessionId = string & {
  readonly __brand: "EncryptedAssetUploadSessionId";
};
export type EncryptedAssetPublicationId = string & {
  readonly __brand: "EncryptedAssetPublicationId";
};

export type EncryptedAssetAuthorization = Readonly<{
  accountId: string;
  actorId: string;
  deviceKeyId: string;
  projectId: string;
  collaborationSessionId: string;
  deviceKeyState: DeviceKeyState;
  projectAuthorized: boolean;
}>;

export type InitializeEncryptedAssetUpload = Readonly<{
  authorization: EncryptedAssetAuthorization;
  descriptor: BlindEncryptedAssetPublication;
  idempotencyKey: string;
}>;

export type EncryptedAssetReceipt = Readonly<{
  kind: "chunk" | "manifest";
  chunkIndex?: number;
  opaqueId: string;
  ciphertextSha256: CiphertextSha256;
  ciphertextByteLength: number;
  contentKey: string;
  receivedAtUnixMs: number;
}>;

export type EncryptedAssetUploadState =
  | "open"
  | "completed"
  | "cancelled"
  | "expired";

export type EncryptedAssetUploadSession = Readonly<{
  sessionId: EncryptedAssetUploadSessionId;
  accountId: string;
  actorId: string;
  deviceKeyId: string;
  projectId: string;
  collaborationSessionId: string;
  assetId: EncryptedAssetId;
  revision: EncryptedAssetRevision;
  descriptor: BlindEncryptedAssetPublication;
  descriptorFingerprint: string;
  idempotencyKey: string;
  state: EncryptedAssetUploadState;
  createdAtUnixMs: number;
  leaseExpiresAtUnixMs: number;
  receipts: readonly EncryptedAssetReceipt[];
  publicationId?: EncryptedAssetPublicationId;
}>;

export type DurableEncryptedAssetPublication = Readonly<{
  publicationId: EncryptedAssetPublicationId;
  projectId: string;
  assetId: EncryptedAssetId;
  revision: EncryptedAssetRevision;
  descriptor: BlindEncryptedAssetPublication;
  receipts: readonly EncryptedAssetReceipt[];
  finalizedAtUnixMs: number;
  tombstonedAtUnixMs?: number;
}>;

export type EncryptedAssetUploadStatus = Readonly<{
  sessionId: EncryptedAssetUploadSessionId;
  state: EncryptedAssetUploadState;
  received: readonly Readonly<{ kind: "chunk" | "manifest"; opaqueId: string; chunkIndex?: number }>[];
  missingChunkIndices: readonly number[];
  manifestMissing: boolean;
  leaseExpiresAtUnixMs: number;
}>;

export type EncryptedAssetServiceErrorCode =
  | "ASSET_AUTHORIZATION_DENIED"
  | "ASSET_DEVICE_STATE_DENIED"
  | "ASSET_UPLOAD_LIMIT_EXCEEDED"
  | "ASSET_UPLOAD_DESCRIPTOR_INVALID"
  | "ASSET_UPLOAD_IDEMPOTENCY_CONFLICT"
  | "ASSET_UPLOAD_SESSION_NOT_FOUND"
  | "ASSET_UPLOAD_SESSION_INACTIVE"
  | "ASSET_UPLOAD_SESSION_EXPIRED"
  | "ASSET_UPLOAD_SCOPE_MISMATCH"
  | "ASSET_UPLOAD_PART_CONFLICT"
  | "ASSET_UPLOAD_DIGEST_MISMATCH"
  | "ASSET_UPLOAD_SIZE_MISMATCH"
  | "ASSET_UPLOAD_INCOMPLETE"
  | "ASSET_PUBLICATION_IMMUTABLE"
  | "ASSET_DOWNLOAD_NOT_FOUND"
  | "ASSET_DOWNLOAD_REFERENCE_DENIED";

export class EncryptedAssetServiceError extends Error {
  readonly code: EncryptedAssetServiceErrorCode;

  constructor(code: EncryptedAssetServiceErrorCode) {
    super(code);
    this.name = "EncryptedAssetServiceError";
    this.code = code;
  }
}

export const asEncryptedAssetUploadSessionId = (value: string) =>
  value as EncryptedAssetUploadSessionId;
export const asEncryptedAssetPublicationId = (value: string) =>
  value as EncryptedAssetPublicationId;
