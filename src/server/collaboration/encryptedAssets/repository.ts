import type {
  DurableEncryptedAssetPublication,
  EncryptedAssetPublicationId,
  EncryptedAssetUploadSession,
  EncryptedAssetUploadSessionId,
} from "./types";

export interface EncryptedAssetRepositoryTransaction {
  getSession(sessionId: EncryptedAssetUploadSessionId): EncryptedAssetUploadSession | undefined;
  findSessionByIdempotency(scopeKey: string): EncryptedAssetUploadSession | undefined;
  countOpenSessionsForDevice(deviceKeyId: string, nowUnixMs: number): number;
  saveSession(session: EncryptedAssetUploadSession): void;
  getPublication(publicationId: EncryptedAssetPublicationId): DurableEncryptedAssetPublication | undefined;
  savePublication(publication: DurableEncryptedAssetPublication): void;
  incrementContentReference(contentKey: string): void;
}

export interface EncryptedAssetRepository {
  transaction<T>(
    operation: (transaction: EncryptedAssetRepositoryTransaction) => Promise<T> | T
  ): Promise<T>;
  getSession(sessionId: EncryptedAssetUploadSessionId): Promise<EncryptedAssetUploadSession | undefined>;
  getPublication(publicationId: EncryptedAssetPublicationId): Promise<DurableEncryptedAssetPublication | undefined>;
  countOpenSessionsForDevice(deviceKeyId: string, nowUnixMs: number): Promise<number>;
  contentReferenceCount(contentKey: string): Promise<number>;
  contentLeaseCount(contentKey: string): Promise<number>;
}
