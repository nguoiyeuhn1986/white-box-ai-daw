import type { CiphertextSha256 } from "./types";

export type CiphertextCacheScope = Readonly<{
  accountId: string;
  projectId: string;
  publicationId: string;
  revision: number;
}>;

export type CiphertextCacheEntry = Readonly<{
  cacheKey: string;
  scope: CiphertextCacheScope;
  opaqueId: string;
  kind: "manifest" | "chunk";
  ciphertextSha256: CiphertextSha256;
  ciphertextByteLength: number;
  ciphertext: Uint8Array;
  lastAccessUnixMs: number;
}>;

export interface CiphertextChunkCache {
  get(cacheKey: string): Promise<CiphertextCacheEntry | undefined>;
  put(entry: CiphertextCacheEntry): Promise<void>;
  delete(cacheKey: string): Promise<boolean>;
  pin(cacheKey: string): void;
  unpin(cacheKey: string): void;
  clearScope(scope: CiphertextCacheScope): Promise<void>;
  stats(): Readonly<{ entries: number; bytes: number; pinned: number }>;
}

export function encryptedAssetCiphertextCacheKey(
  scope: CiphertextCacheScope,
  kind: "manifest" | "chunk",
  opaqueId: string
): string {
  return [scope.accountId, scope.projectId, scope.publicationId, scope.revision, kind, opaqueId].join("\u0000");
}

function copyEntry(entry: CiphertextCacheEntry): CiphertextCacheEntry {
  return Object.freeze({
    ...entry,
    scope: Object.freeze({ ...entry.scope }),
    ciphertext: Uint8Array.from(entry.ciphertext),
  });
}

export class InMemoryCiphertextChunkCache implements CiphertextChunkCache {
  readonly #entries = new Map<string, CiphertextCacheEntry>();
  readonly #pins = new Map<string, number>();
  readonly #quotaBytes: number;
  readonly #now: () => number;
  #bytes = 0;

  constructor(input: { quotaBytes: number; now: () => number }) {
    if (!Number.isSafeInteger(input.quotaBytes) || input.quotaBytes < 1) {
      throw new Error("ASSET_CACHE_QUOTA_INVALID");
    }
    this.#quotaBytes = input.quotaBytes;
    this.#now = input.now;
  }

  async get(cacheKey: string): Promise<CiphertextCacheEntry | undefined> {
    const entry = this.#entries.get(cacheKey);
    if (!entry) return undefined;
    const accessed = copyEntry({ ...entry, lastAccessUnixMs: this.#now() });
    this.#entries.set(cacheKey, accessed);
    return copyEntry(accessed);
  }

  async put(entry: CiphertextCacheEntry): Promise<void> {
    if (entry.ciphertext.byteLength !== entry.ciphertextByteLength) {
      throw new Error("ASSET_CACHE_SIZE_MISMATCH");
    }
    const existing = this.#entries.get(entry.cacheKey);
    let projected = this.#bytes - (existing?.ciphertextByteLength ?? 0) + entry.ciphertextByteLength;
    const candidates = [...this.#entries.values()]
      .filter((candidate) => candidate.cacheKey !== entry.cacheKey && !this.#pins.has(candidate.cacheKey))
      .sort((left, right) => left.lastAccessUnixMs - right.lastAccessUnixMs || left.cacheKey.localeCompare(right.cacheKey));
    while (projected > this.#quotaBytes && candidates.length > 0) {
      const evicted = candidates.shift()!;
      this.#entries.delete(evicted.cacheKey);
      this.#bytes -= evicted.ciphertextByteLength;
      projected -= evicted.ciphertextByteLength;
    }
    if (projected > this.#quotaBytes) throw new Error("ASSET_CACHE_QUOTA_EXCEEDED");
    if (existing) this.#bytes -= existing.ciphertextByteLength;
    const stored = copyEntry({ ...entry, lastAccessUnixMs: this.#now() });
    this.#entries.set(entry.cacheKey, stored);
    this.#bytes += stored.ciphertextByteLength;
  }

  async delete(cacheKey: string): Promise<boolean> {
    if (this.#pins.has(cacheKey)) return false;
    const existing = this.#entries.get(cacheKey);
    if (!existing) return false;
    existing.ciphertext.fill(0);
    this.#bytes -= existing.ciphertextByteLength;
    return this.#entries.delete(cacheKey);
  }

  pin(cacheKey: string): void {
    this.#pins.set(cacheKey, (this.#pins.get(cacheKey) ?? 0) + 1);
  }

  unpin(cacheKey: string): void {
    const count = this.#pins.get(cacheKey) ?? 0;
    if (count <= 1) this.#pins.delete(cacheKey);
    else this.#pins.set(cacheKey, count - 1);
  }

  async clearScope(scope: CiphertextCacheScope): Promise<void> {
    for (const entry of [...this.#entries.values()]) {
      if (
        entry.scope.accountId === scope.accountId &&
        entry.scope.projectId === scope.projectId &&
        entry.scope.publicationId === scope.publicationId &&
        entry.scope.revision === scope.revision
      ) await this.delete(entry.cacheKey);
    }
  }

  stats(): Readonly<{ entries: number; bytes: number; pinned: number }> {
    return Object.freeze({ entries: this.#entries.size, bytes: this.#bytes, pinned: this.#pins.size });
  }
}

type IndexedDbCacheRecord = Omit<CiphertextCacheEntry, "ciphertext"> & {
  ciphertext: Uint8Array;
};

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("ASSET_CACHE_IDB_ERROR"));
  });
}

export class IndexedDbCiphertextChunkCache implements CiphertextChunkCache {
  readonly #databaseName: string;
  readonly #quotaBytes: number;
  readonly #now: () => number;
  readonly #pins = new Map<string, number>();
  #database?: Promise<IDBDatabase>;
  #entryCount = 0;
  #byteCount = 0;

  constructor(input?: string | { databaseName?: string; quotaBytes: number; now?: () => number }) {
    this.#databaseName = typeof input === "string"
      ? input
      : input?.databaseName ?? "white-box-encrypted-asset-ciphertext-v1";
    this.#quotaBytes = typeof input === "object" ? input.quotaBytes : 512 * 1024 * 1024;
    this.#now = typeof input === "object" && input.now ? input.now : Date.now;
    if (!Number.isSafeInteger(this.#quotaBytes) || this.#quotaBytes < 1) {
      throw new Error("ASSET_CACHE_QUOTA_INVALID");
    }
  }

  #open(): Promise<IDBDatabase> {
    if (!globalThis.indexedDB) return Promise.reject(new Error("ASSET_CACHE_INDEXEDDB_UNAVAILABLE"));
    this.#database ??= new Promise((resolve, reject) => {
      const request = globalThis.indexedDB.open(this.#databaseName, 1);
      request.onupgradeneeded = () => request.result.createObjectStore("ciphertext", { keyPath: "cacheKey" });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("ASSET_CACHE_IDB_OPEN_FAILED"));
    });
    return this.#database;
  }

  async get(cacheKey: string): Promise<CiphertextCacheEntry | undefined> {
    const database = await this.#open();
    const record = await requestResult(database.transaction("ciphertext", "readonly").objectStore("ciphertext").get(cacheKey)) as IndexedDbCacheRecord | undefined;
    if (!record) return undefined;
    const accessed = copyEntry({ ...record, lastAccessUnixMs: this.#now() });
    await requestResult(database.transaction("ciphertext", "readwrite").objectStore("ciphertext").put(accessed));
    return copyEntry(accessed);
  }

  async put(entry: CiphertextCacheEntry): Promise<void> {
    const database = await this.#open();
    const records = await requestResult(database.transaction("ciphertext", "readonly").objectStore("ciphertext").getAll()) as IndexedDbCacheRecord[];
    const existing = records.find((record) => record.cacheKey === entry.cacheKey);
    let projected = records.reduce((sum, record) => sum + record.ciphertextByteLength, 0) - (existing?.ciphertextByteLength ?? 0) + entry.ciphertextByteLength;
    const candidates = records.filter((record) => record.cacheKey !== entry.cacheKey && !this.#pins.has(record.cacheKey)).sort((left, right) => left.lastAccessUnixMs - right.lastAccessUnixMs || left.cacheKey.localeCompare(right.cacheKey));
    const evictedKeys = new Set<string>();
    while (projected > this.#quotaBytes && candidates.length > 0) {
      const evicted = candidates.shift()!;
      await requestResult(database.transaction("ciphertext", "readwrite").objectStore("ciphertext").delete(evicted.cacheKey));
      projected -= evicted.ciphertextByteLength;
      evictedKeys.add(evicted.cacheKey);
    }
    if (projected > this.#quotaBytes) throw new Error("ASSET_CACHE_QUOTA_EXCEEDED");
    const stored = copyEntry({ ...entry, lastAccessUnixMs: this.#now() });
    await requestResult(database.transaction("ciphertext", "readwrite").objectStore("ciphertext").put(stored));
    this.#entryCount = new Set([
      ...records.filter((record) => !evictedKeys.has(record.cacheKey)).map((record) => record.cacheKey),
      entry.cacheKey,
    ]).size;
    this.#byteCount = projected;
  }

  async delete(cacheKey: string): Promise<boolean> {
    if (this.#pins.has(cacheKey)) return false;
    const database = await this.#open();
    const store = database.transaction("ciphertext", "readwrite").objectStore("ciphertext");
    const exists = (await requestResult(store.getKey(cacheKey))) !== undefined;
    if (exists) await requestResult(store.delete(cacheKey));
    return exists;
  }

  pin(cacheKey: string): void { this.#pins.set(cacheKey, (this.#pins.get(cacheKey) ?? 0) + 1); }
  unpin(cacheKey: string): void { const count = this.#pins.get(cacheKey) ?? 0; if (count <= 1) this.#pins.delete(cacheKey); else this.#pins.set(cacheKey, count - 1); }
  async clearScope(scope: CiphertextCacheScope): Promise<void> {
    const database = await this.#open();
    const records = await requestResult(database.transaction("ciphertext", "readonly").objectStore("ciphertext").getAll()) as IndexedDbCacheRecord[];
    for (const record of records) if (record.scope.accountId === scope.accountId && record.scope.projectId === scope.projectId && record.scope.publicationId === scope.publicationId && record.scope.revision === scope.revision) await this.delete(record.cacheKey);
  }
  stats(): Readonly<{ entries: number; bytes: number; pinned: number }> { return Object.freeze({ entries: this.#entryCount, bytes: this.#byteCount, pinned: this.#pins.size }); }
}
