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
  tombstonePublication(publicationId: EncryptedAssetPublicationId, nowUnixMs: number): DurableEncryptedAssetPublication | undefined;
  incrementContentReference(contentKey: string): void;
  decrementContentReference(contentKey: string, nowUnixMs: number): void;
  registerContent(contentKey: string, nowUnixMs: number): void;
}

export type EncryptedAssetGarbageCandidate = Readonly<{
  contentKey: string;
  version: number;
  unreferencedAtUnixMs: number;
}>;

export type EncryptedAssetGarbageLease = EncryptedAssetGarbageCandidate & Readonly<{
  leaseExpiresAtUnixMs: number;
}>;

export interface EncryptedAssetRepository {
  transaction<T>(
    operation: (transaction: EncryptedAssetRepositoryTransaction) => Promise<T> | T
  ): Promise<T>;
  getSession(sessionId: EncryptedAssetUploadSessionId): Promise<EncryptedAssetUploadSession | undefined>;
  getPublication(publicationId: EncryptedAssetPublicationId): Promise<DurableEncryptedAssetPublication | undefined>;
  countOpenSessionsForDevice(deviceKeyId: string, nowUnixMs: number): Promise<number>;
  contentReferenceCount(contentKey: string): Promise<number>;
  contentLeaseCount(contentKey: string): Promise<number>;
  listExpiredOpenSessions(nowUnixMs: number, limit: number): Promise<readonly EncryptedAssetUploadSession[]>;
  expireOpenSession(sessionId: EncryptedAssetUploadSessionId, nowUnixMs: number): Promise<boolean>;
  listGarbageCandidates(beforeUnixMs: number, limit: number): Promise<readonly EncryptedAssetGarbageCandidate[]>;
  acquireGarbageLease(candidate: EncryptedAssetGarbageCandidate, leaseExpiresAtUnixMs: number): Promise<EncryptedAssetGarbageLease | undefined>;
  garbageLeaseStillDeletable(lease: EncryptedAssetGarbageLease): Promise<boolean>;
  markGarbageCollected(lease: EncryptedAssetGarbageLease, collectedAtUnixMs: number): Promise<boolean>;
  releaseGarbageLease(lease: EncryptedAssetGarbageLease): Promise<void>;
}
