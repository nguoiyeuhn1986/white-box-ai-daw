import type { CollaborationProjectId } from "../types";
import {
  ENCRYPTED_ASSET_PROTOCOL_VERSION,
  asCiphertextSha256,
  asEncryptedAssetId,
  asEncryptedAssetKeyId,
  asEncryptedAssetManifestId,
  asEncryptedAssetRevision,
  type CiphertextSha256,
  type EncryptedAssetId,
  type EncryptedAssetKeyId,
  type EncryptedAssetManifestId,
  type EncryptedAssetRevision,
} from "./types";

export type OpaqueEncryptedAssetPublicationId = string & {
  readonly __brand: "OpaqueEncryptedAssetPublicationId";
};

export type EncryptedAssetReference = Readonly<{
  protocolVersion: typeof ENCRYPTED_ASSET_PROTOCOL_VERSION;
  projectId: CollaborationProjectId;
  assetId: EncryptedAssetId;
  revision: EncryptedAssetRevision;
  publicationId: OpaqueEncryptedAssetPublicationId;
  encryptedManifestRef: EncryptedAssetManifestId;
  encryptedManifestSha256: CiphertextSha256;
  keyId: EncryptedAssetKeyId;
}>;

export function asOpaqueEncryptedAssetPublicationId(
  value: string
): OpaqueEncryptedAssetPublicationId {
  if (value.length < 8 || value.length > 200 || !/^[A-Za-z0-9][A-Za-z0-9._:@/-]*$/u.test(value)) {
    throw new Error("ASSET_PUBLICATION_ID_INVALID");
  }
  return value as OpaqueEncryptedAssetPublicationId;
}

export function createEncryptedAssetReference(input: {
  projectId: CollaborationProjectId;
  assetId: string;
  revision: number;
  publicationId: string;
  encryptedManifestRef: string;
  encryptedManifestSha256: string;
  keyId: string;
}): EncryptedAssetReference {
  if (!input.projectId) {
    throw new Error("ASSET_REFERENCE_INVALID");
  }
  return Object.freeze({
    protocolVersion: ENCRYPTED_ASSET_PROTOCOL_VERSION,
    projectId: input.projectId,
    assetId: asEncryptedAssetId(input.assetId),
    revision: asEncryptedAssetRevision(input.revision),
    publicationId: asOpaqueEncryptedAssetPublicationId(input.publicationId),
    encryptedManifestRef: asEncryptedAssetManifestId(input.encryptedManifestRef),
    encryptedManifestSha256: asCiphertextSha256(input.encryptedManifestSha256),
    keyId: asEncryptedAssetKeyId(input.keyId),
  });
}

export function rotateEncryptedAssetReference(
  previous: EncryptedAssetReference,
  next: Omit<Parameters<typeof createEncryptedAssetReference>[0], "projectId" | "assetId">
): EncryptedAssetReference {
  if (next.revision <= previous.revision) throw new Error("ASSET_REVISION_NOT_ADVANCING");
  return createEncryptedAssetReference({
    ...next,
    projectId: previous.projectId,
    assetId: previous.assetId,
  });
}
