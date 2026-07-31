import type { EncryptedChunkBlobStore } from "./blobStore";
import { assertCanResumeEncryptedAssetUpload } from "./policy";
import type { EncryptedAssetRepository } from "./repository";
import {
  EncryptedAssetServiceError,
  type EncryptedAssetAuthorization,
  type EncryptedAssetPublicationId,
} from "./types";

export class EncryptedAssetDownloadService {
  readonly #repository: EncryptedAssetRepository;
  readonly #blobStore: EncryptedChunkBlobStore;

  constructor(input: {
    repository: EncryptedAssetRepository;
    blobStore: EncryptedChunkBlobStore;
  }) {
    this.#repository = input.repository;
    this.#blobStore = input.blobStore;
  }

  async open(input: {
    publicationId: EncryptedAssetPublicationId;
    authorization: EncryptedAssetAuthorization;
    opaqueId: string;
    signal?: AbortSignal;
  }): Promise<Readonly<{
    ciphertextByteLength: number;
    stream: AsyncIterable<Uint8Array>;
  }>> {
    assertCanResumeEncryptedAssetUpload(
      input.authorization.deviceKeyState,
      input.authorization.projectAuthorized
    );
    const publication = await this.#repository.getPublication(input.publicationId);
    if (
      !publication ||
      publication.tombstonedAtUnixMs !== undefined ||
      publication.projectId !== input.authorization.projectId
    ) {
      throw new EncryptedAssetServiceError("ASSET_DOWNLOAD_NOT_FOUND");
    }
    const receipt = publication.receipts.find((candidate) => candidate.opaqueId === input.opaqueId);
    if (!receipt) {
      throw new EncryptedAssetServiceError("ASSET_DOWNLOAD_REFERENCE_DENIED");
    }
    const head = await this.#blobStore.head(receipt.contentKey);
    if (!head || head.byteLength !== receipt.ciphertextByteLength) {
      throw new EncryptedAssetServiceError("ASSET_DOWNLOAD_NOT_FOUND");
    }
    return Object.freeze({
      ciphertextByteLength: receipt.ciphertextByteLength,
      stream: this.#blobStore.openRead(receipt.contentKey, input.signal),
    });
  }
}
