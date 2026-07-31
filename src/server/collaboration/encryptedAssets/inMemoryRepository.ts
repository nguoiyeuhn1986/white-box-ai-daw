import type {
  EncryptedAssetRepository,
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
      incrementContentReference: (contentKey) => {
        this.#references.set(contentKey, (this.#references.get(contentKey) ?? 0) + 1);
      },
    };
    try {
      return await operation(transaction);
    } catch (error) {
      this.#sessions = sessions;
      this.#idempotency = idempotency;
      this.#publications = publications;
      this.#references = references;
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
