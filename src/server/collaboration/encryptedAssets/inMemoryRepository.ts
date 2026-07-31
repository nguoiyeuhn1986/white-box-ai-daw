import type {
  EncryptedAssetRepository,
  EncryptedAssetGarbageCandidate,
  EncryptedAssetGarbageLease,
  EncryptedAssetRepositoryTransaction,
} from "./repository";
import type {
  DurableEncryptedAssetPublication,
  EncryptedAssetPublicationId,
  EncryptedAssetUploadSession,
  EncryptedAssetUploadSessionId,
} from "./types";

function idempotencyScope(session: EncryptedAssetUploadSession): string {
  return `${session.accountId}\u0000${session.deviceKeyId}\u0000${session.projectId}\u0000${session.idempotencyKey}`;
}

export class InMemoryEncryptedAssetRepository implements EncryptedAssetRepository {
  #sessions = new Map<EncryptedAssetUploadSessionId, EncryptedAssetUploadSession>();
  #idempotency = new Map<string, EncryptedAssetUploadSessionId>();
  #publications = new Map<EncryptedAssetPublicationId, DurableEncryptedAssetPublication>();
  #references = new Map<string, number>();
  #content = new Map<string, {
    version: number;
    unreferencedAtUnixMs: number;
    leaseExpiresAtUnixMs?: number;
    leaseVersion?: number;
    collectedAtUnixMs?: number;
  }>();
  #tail: Promise<void> = Promise.resolve();

  async transaction<T>(
    operation: (transaction: EncryptedAssetRepositoryTransaction) => Promise<T> | T
  ): Promise<T> {
    const previous = this.#tail;
    let release!: () => void;
    this.#tail = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    const sessions = new Map(this.#sessions);
    const idempotency = new Map(this.#idempotency);
    const publications = new Map(this.#publications);
    const references = new Map(this.#references);
    const content = new Map([...this.#content].map(([key, value]) => [key, { ...value }]));
    const transaction: EncryptedAssetRepositoryTransaction = {
      getSession: (sessionId) => this.#sessions.get(sessionId),
      findSessionByIdempotency: (scopeKey) => {
        const sessionId = this.#idempotency.get(scopeKey);
        return sessionId ? this.#sessions.get(sessionId) : undefined;
      },
      countOpenSessionsForDevice: (deviceKeyId, nowUnixMs) =>
        [...this.#sessions.values()].filter(
          (session) =>
            session.deviceKeyId === deviceKeyId &&
            session.state === "open" &&
            session.leaseExpiresAtUnixMs > nowUnixMs
        ).length,
      saveSession: (session) => {
        this.#sessions.set(session.sessionId, session);
        this.#idempotency.set(idempotencyScope(session), session.sessionId);
      },
      getPublication: (publicationId) => this.#publications.get(publicationId),
      savePublication: (publication) => {
        const existing = this.#publications.get(publication.publicationId);
        if (existing && existing !== publication) throw new Error("ASSET_PUBLICATION_IMMUTABLE");
        this.#publications.set(publication.publicationId, publication);
      },
      tombstonePublication: (publicationId, nowUnixMs) => {
        const existing = this.#publications.get(publicationId);
        if (!existing || existing.tombstonedAtUnixMs !== undefined) return existing;
        const tombstoned = Object.freeze({ ...existing, tombstonedAtUnixMs: nowUnixMs });
        this.#publications.set(publicationId, tombstoned);
        for (const receipt of existing.receipts) transaction.decrementContentReference(receipt.contentKey, nowUnixMs);
        return tombstoned;
      },
      incrementContentReference: (contentKey) => {
        this.#references.set(contentKey, (this.#references.get(contentKey) ?? 0) + 1);
        const record = this.#content.get(contentKey) ?? { version: 0, unreferencedAtUnixMs: 0 };
        this.#content.set(contentKey, { ...record, version: record.version + 1, leaseExpiresAtUnixMs: undefined, leaseVersion: undefined });
      },
      decrementContentReference: (contentKey, nowUnixMs) => {
        const count = this.#references.get(contentKey) ?? 0;
        if (count < 1) throw new Error("ASSET_CONTENT_REFERENCE_UNDERFLOW");
        this.#references.set(contentKey, count - 1);
        const record = this.#content.get(contentKey) ?? { version: 0, unreferencedAtUnixMs: nowUnixMs };
        this.#content.set(contentKey, {
          ...record,
          version: record.version + 1,
          ...(count === 1 ? { unreferencedAtUnixMs: nowUnixMs } : {}),
        });
      },
      registerContent: (contentKey, nowUnixMs) => {
        if (!this.#content.has(contentKey)) {
          this.#content.set(contentKey, { version: 1, unreferencedAtUnixMs: nowUnixMs });
        }
      },
    };
    try {
      return await operation(transaction);
    } catch (error) {
      this.#sessions = sessions;
      this.#idempotency = idempotency;
      this.#publications = publications;
      this.#references = references;
      this.#content = content;
      throw error;
    } finally {
      release();
    }
  }

  async getSession(
    sessionId: EncryptedAssetUploadSessionId
  ): Promise<EncryptedAssetUploadSession | undefined> {
    await this.#tail;
    return this.#sessions.get(sessionId);
  }

  async getPublication(
    publicationId: EncryptedAssetPublicationId
  ): Promise<DurableEncryptedAssetPublication | undefined> {
    await this.#tail;
    return this.#publications.get(publicationId);
  }

  async countOpenSessionsForDevice(deviceKeyId: string, nowUnixMs: number): Promise<number> {
    await this.#tail;
    return [...this.#sessions.values()].filter(
      (session) =>
        session.deviceKeyId === deviceKeyId &&
        session.state === "open" &&
        session.leaseExpiresAtUnixMs > nowUnixMs
    ).length;
  }

  async contentReferenceCount(contentKey: string): Promise<number> {
    await this.#tail;
    return this.#references.get(contentKey) ?? 0;
  }

  async contentLeaseCount(contentKey: string): Promise<number> {
    await this.#tail;
    return [...this.#sessions.values()].filter(
      (session) =>
        session.state === "open" &&
        session.receipts.some((receipt) => receipt.contentKey === contentKey)
    ).length;
  }

  async listExpiredOpenSessions(nowUnixMs: number, limit: number): Promise<readonly EncryptedAssetUploadSession[]> {
    await this.#tail;
    return Object.freeze([...this.#sessions.values()]
      .filter((session) => session.state === "open" && session.leaseExpiresAtUnixMs <= nowUnixMs)
      .sort((left, right) => left.leaseExpiresAtUnixMs - right.leaseExpiresAtUnixMs || left.sessionId.localeCompare(right.sessionId))
      .slice(0, limit));
  }

  async expireOpenSession(sessionId: EncryptedAssetUploadSessionId, nowUnixMs: number): Promise<boolean> {
    return this.transaction((transaction) => {
      const session = transaction.getSession(sessionId);
      if (!session || session.state !== "open" || session.leaseExpiresAtUnixMs > nowUnixMs) return false;
      transaction.saveSession(Object.freeze({ ...session, state: "expired" as const }));
      return true;
    });
  }

  async listGarbageCandidates(beforeUnixMs: number, limit: number): Promise<readonly EncryptedAssetGarbageCandidate[]> {
    await this.#tail;
    const candidates: EncryptedAssetGarbageCandidate[] = [];
    for (const [contentKey, record] of this.#content) {
      if (
        (this.#references.get(contentKey) ?? 0) === 0 &&
        this.#leaseCountNow(contentKey) === 0 &&
        record.unreferencedAtUnixMs <= beforeUnixMs &&
        record.collectedAtUnixMs === undefined &&
        record.leaseExpiresAtUnixMs === undefined
      ) candidates.push(Object.freeze({ contentKey, version: record.version, unreferencedAtUnixMs: record.unreferencedAtUnixMs }));
    }
    return Object.freeze(candidates.sort((left, right) => left.unreferencedAtUnixMs - right.unreferencedAtUnixMs || left.contentKey.localeCompare(right.contentKey)).slice(0, limit));
  }

  async acquireGarbageLease(
    candidate: EncryptedAssetGarbageCandidate,
    leaseExpiresAtUnixMs: number
  ): Promise<EncryptedAssetGarbageLease | undefined> {
    return this.transaction(() => {
      const record = this.#content.get(candidate.contentKey);
      if (!record || record.version !== candidate.version || (this.#references.get(candidate.contentKey) ?? 0) !== 0 || this.#leaseCountNow(candidate.contentKey) !== 0 || record.collectedAtUnixMs !== undefined || record.leaseExpiresAtUnixMs !== undefined) return undefined;
      this.#content.set(candidate.contentKey, { ...record, leaseExpiresAtUnixMs, leaseVersion: candidate.version });
      return Object.freeze({ ...candidate, leaseExpiresAtUnixMs });
    });
  }

  async garbageLeaseStillDeletable(lease: EncryptedAssetGarbageLease): Promise<boolean> {
    await this.#tail;
    const record = this.#content.get(lease.contentKey);
    return Boolean(record && record.version === lease.version && record.leaseVersion === lease.version && record.leaseExpiresAtUnixMs === lease.leaseExpiresAtUnixMs && (this.#references.get(lease.contentKey) ?? 0) === 0 && this.#leaseCountNow(lease.contentKey) === 0 && record.collectedAtUnixMs === undefined);
  }

  async markGarbageCollected(lease: EncryptedAssetGarbageLease, collectedAtUnixMs: number): Promise<boolean> {
    return this.transaction(() => {
      const record = this.#content.get(lease.contentKey);
      if (!record || record.version !== lease.version || record.leaseVersion !== lease.version || (this.#references.get(lease.contentKey) ?? 0) !== 0) return false;
      this.#content.set(lease.contentKey, { ...record, collectedAtUnixMs, leaseExpiresAtUnixMs: undefined, leaseVersion: undefined });
      return true;
    });
  }

  async releaseGarbageLease(lease: EncryptedAssetGarbageLease): Promise<void> {
    await this.transaction(() => {
      const record = this.#content.get(lease.contentKey);
      if (record?.leaseVersion === lease.version) this.#content.set(lease.contentKey, { ...record, leaseExpiresAtUnixMs: undefined, leaseVersion: undefined });
    });
  }

  #leaseCountNow(contentKey: string): number {
    return [...this.#sessions.values()].filter((session) => session.state === "open" && session.receipts.some((receipt) => receipt.contentKey === contentKey)).length;
  }

  inspectForTests(): Readonly<{
    sessions: number;
    publications: number;
    references: number;
  }> {
    return Object.freeze({
      sessions: this.#sessions.size,
      publications: this.#publications.size,
      references: [...this.#references.values()].reduce((sum, value) => sum + value, 0),
    });
  }
}
