import type { EncryptedChunkBlobStore } from "./blobStore";
import type {
  EncryptedAssetGarbageLease,
  EncryptedAssetRepository,
} from "./repository";

export type EncryptedAssetGarbageCollectionPolicy = Readonly<{
  gracePeriodMs: number;
  temporaryWriteTtlMs: number;
  deletionLeaseTtlMs: number;
  pageSize: number;
}>;

export const DEFAULT_ENCRYPTED_ASSET_GC_POLICY: EncryptedAssetGarbageCollectionPolicy =
  Object.freeze({
    gracePeriodMs: 24 * 60 * 60 * 1000,
    temporaryWriteTtlMs: 24 * 60 * 60 * 1000,
    deletionLeaseTtlMs: 5 * 60 * 1000,
    pageSize: 100,
  });

export type EncryptedAssetGarbageCollectionResult = Readonly<{
  expiredSessions: number;
  abortedTemporaryWrites: number;
  examinedCandidates: number;
  collectedBlobs: number;
  protectedByRace: number;
}>;

export class EncryptedAssetGarbageCollectionCoordinator {
  readonly #repository: EncryptedAssetRepository;
  readonly #blobStore: EncryptedChunkBlobStore;
  readonly #policy: EncryptedAssetGarbageCollectionPolicy;
  readonly #now: () => number;
  readonly #beforeDelete?: (lease: EncryptedAssetGarbageLease) => Promise<void> | void;

  constructor(input: {
    repository: EncryptedAssetRepository;
    blobStore: EncryptedChunkBlobStore;
    policy?: EncryptedAssetGarbageCollectionPolicy;
    now: () => number;
    beforeDelete?: (lease: EncryptedAssetGarbageLease) => Promise<void> | void;
  }) {
    this.#repository = input.repository;
    this.#blobStore = input.blobStore;
    this.#policy = input.policy ?? DEFAULT_ENCRYPTED_ASSET_GC_POLICY;
    this.#now = input.now;
    this.#beforeDelete = input.beforeDelete;
  }

  async runPage(): Promise<EncryptedAssetGarbageCollectionResult> {
    const nowUnixMs = this.#now();
    const expired = await this.#repository.listExpiredOpenSessions(
      nowUnixMs,
      this.#policy.pageSize
    );
    let expiredSessions = 0;
    for (const session of expired) {
      if (await this.#repository.expireOpenSession(session.sessionId, nowUnixMs)) {
        expiredSessions += 1;
      }
    }
    const abortedTemporaryWrites = await this.#blobStore.abortExpiredTemporaryWrites(
      nowUnixMs - this.#policy.temporaryWriteTtlMs,
      this.#policy.pageSize
    );
    const candidates = await this.#repository.listGarbageCandidates(
      nowUnixMs - this.#policy.gracePeriodMs,
      this.#policy.pageSize
    );
    let collectedBlobs = 0;
    let protectedByRace = 0;
    for (const candidate of candidates) {
      const lease = await this.#repository.acquireGarbageLease(
        candidate,
        nowUnixMs + this.#policy.deletionLeaseTtlMs
      );
      if (!lease) { protectedByRace += 1; continue; }
      try {
        await this.#beforeDelete?.(lease);
        if (!(await this.#repository.garbageLeaseStillDeletable(lease))) {
          protectedByRace += 1;
          await this.#repository.releaseGarbageLease(lease);
          continue;
        }
        await this.#blobStore.deleteUnreferenced(lease.contentKey);
        if (!(await this.#repository.markGarbageCollected(lease, this.#now()))) {
          throw new Error("ASSET_GC_MARK_COLLECTED_FAILED");
        }
        collectedBlobs += 1;
      } catch (error) {
        await this.#repository.releaseGarbageLease(lease);
        throw error;
      }
    }
    return Object.freeze({
      expiredSessions,
      abortedTemporaryWrites,
      examinedCandidates: candidates.length,
      collectedBlobs,
      protectedByRace,
    });
  }
}
