import type {
  MlsVaultBinding,
  MlsVaultKeyStore,
  MlsVaultSnapshotStore,
  StoredMlsVaultSnapshot,
} from "./mlsStateVault";

const DATABASE_VERSION = 1;
const KEY_STORE = "wrapping-keys";
const SNAPSHOT_STORE = "sealed-snapshots";

function bindingKey(binding: MlsVaultBinding): string {
  return JSON.stringify([
    binding.accountId,
    binding.deviceKeyId,
    binding.projectId,
    binding.groupId,
  ]);
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error("MLS_INDEXEDDB_REQUEST_FAILED"));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = transaction.onerror = () =>
      reject(new Error("MLS_INDEXEDDB_TRANSACTION_FAILED"));
  });
}

export class IndexedDbMlsStateStore
  implements MlsVaultKeyStore, MlsVaultSnapshotStore
{
  readonly #database: Promise<IDBDatabase>;

  constructor(input?: { databaseName?: string; indexedDb?: IDBFactory }) {
    const factory = input?.indexedDb ?? globalThis.indexedDB;
    if (!factory) {
      throw new Error("MLS_INDEXEDDB_UNAVAILABLE");
    }
    const request = factory.open(
      input?.databaseName ?? "white-box-mls-state",
      DATABASE_VERSION
    );
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(KEY_STORE)) {
        database.createObjectStore(KEY_STORE);
      }
      if (!database.objectStoreNames.contains(SNAPSHOT_STORE)) {
        database.createObjectStore(SNAPSHOT_STORE);
      }
    };
    this.#database = requestResult(request);
  }

  async put(reference: string, key: CryptoKey): Promise<void> {
    if (key.extractable || key.algorithm.name !== "AES-GCM") {
      throw new Error("MLS_VAULT_KEY_INVALID");
    }
    const database = await this.#database;
    const transaction = database.transaction(KEY_STORE, "readwrite");
    try {
      transaction.objectStore(KEY_STORE).put(key, reference);
    } catch {
      transaction.abort();
      throw new Error("MLS_CRYPTO_KEY_CLONE_UNSUPPORTED");
    }
    await transactionDone(transaction).catch(() => {
      throw new Error("MLS_CRYPTO_KEY_CLONE_UNSUPPORTED");
    });
  }

  async get(reference: string): Promise<CryptoKey | undefined> {
    const database = await this.#database;
    const transaction = database.transaction(KEY_STORE, "readonly");
    const key = await requestResult(
      transaction.objectStore(KEY_STORE).get(reference)
    );
    await transactionDone(transaction);
    return key as CryptoKey | undefined;
  }

  async delete(referenceOrBinding: string | MlsVaultBinding): Promise<void> {
    const database = await this.#database;
    const isReference = typeof referenceOrBinding === "string";
    const storeName = isReference ? KEY_STORE : SNAPSHOT_STORE;
    const key = isReference
      ? referenceOrBinding
      : bindingKey(referenceOrBinding);
    const transaction = database.transaction(storeName, "readwrite");
    transaction.objectStore(storeName).delete(key);
    await transactionDone(transaction);
  }

  async read(
    binding: MlsVaultBinding
  ): Promise<StoredMlsVaultSnapshot | undefined> {
    const database = await this.#database;
    const transaction = database.transaction(SNAPSHOT_STORE, "readonly");
    const snapshot = await requestResult(
      transaction.objectStore(SNAPSHOT_STORE).get(bindingKey(binding))
    );
    await transactionDone(transaction);
    return snapshot as StoredMlsVaultSnapshot | undefined;
  }

  async write(
    binding: MlsVaultBinding,
    snapshot: StoredMlsVaultSnapshot
  ): Promise<void> {
    const database = await this.#database;
    const transaction = database.transaction(SNAPSHOT_STORE, "readwrite");
    transaction
      .objectStore(SNAPSHOT_STORE)
      .put(snapshot, bindingKey(binding));
    await transactionDone(transaction);
  }
}
