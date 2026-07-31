import type {
  AssetKeyHandle,
  EncryptedAssetId,
  EncryptedAssetKeyId,
  EncryptedAssetRevision,
} from "./types";

export type AssetKeyBinding = Readonly<{
  accountId: string;
  deviceKeyId: string;
  projectId: string;
  assetId: EncryptedAssetId;
  revision: EncryptedAssetRevision;
  keyId: EncryptedAssetKeyId;
}>;

export type StoredAssetKey = Readonly<{
  handle: AssetKeyHandle;
  binding: AssetKeyBinding;
  cryptoKey: CryptoKey;
}>;

export interface AssetKeyStore {
  put(record: StoredAssetKey): Promise<void>;
  get(handle: AssetKeyHandle, expected: AssetKeyBinding): Promise<CryptoKey>;
  delete(handle: AssetKeyHandle): Promise<boolean>;
}

function bindingKey(binding: AssetKeyBinding): string {
  return [
    binding.accountId,
    binding.deviceKeyId,
    binding.projectId,
    binding.assetId,
    binding.revision,
    binding.keyId,
  ].join("\u0000");
}

function cloneBinding(binding: AssetKeyBinding): AssetKeyBinding {
  return Object.freeze({ ...binding });
}

function assertBinding(
  actual: AssetKeyBinding,
  expected: AssetKeyBinding
): void {
  if (bindingKey(actual) !== bindingKey(expected)) {
    throw new Error("ASSET_KEY_BINDING_MISMATCH");
  }
}

export class InMemoryAssetKeyStore implements AssetKeyStore {
  readonly #records = new Map<AssetKeyHandle, StoredAssetKey>();

  async put(record: StoredAssetKey): Promise<void> {
    const existing = this.#records.get(record.handle);
    if (existing && bindingKey(existing.binding) !== bindingKey(record.binding)) {
      throw new Error("ASSET_KEY_HANDLE_CONFLICT");
    }
    this.#records.set(
      record.handle,
      Object.freeze({
        handle: record.handle,
        binding: cloneBinding(record.binding),
        cryptoKey: record.cryptoKey,
      })
    );
  }

  async get(
    handle: AssetKeyHandle,
    expected: AssetKeyBinding
  ): Promise<CryptoKey> {
    const record = this.#records.get(handle);
    if (!record) throw new Error("ASSET_KEY_NOT_FOUND");
    assertBinding(record.binding, expected);
    return record.cryptoKey;
  }

  async delete(handle: AssetKeyHandle): Promise<boolean> {
    return this.#records.delete(handle);
  }

  inspectForTests(): readonly StoredAssetKey[] {
    return Object.freeze([...this.#records.values()]);
  }
}

type IndexedDbAssetKeyRecord = Readonly<{
  handle: AssetKeyHandle;
  binding: AssetKeyBinding;
  cryptoKey: CryptoKey;
}>;

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("ASSET_IDB_ERROR"));
  });
}

export class IndexedDbAssetKeyStore implements AssetKeyStore {
  readonly #databaseName: string;
  #database?: Promise<IDBDatabase>;

  constructor(databaseName = "white-box-encrypted-asset-keys-v1") {
    this.#databaseName = databaseName;
  }

  #open(): Promise<IDBDatabase> {
    if (!globalThis.indexedDB) {
      return Promise.reject(new Error("ASSET_INDEXEDDB_UNAVAILABLE"));
    }
    this.#database ??= new Promise((resolve, reject) => {
      const request = globalThis.indexedDB.open(this.#databaseName, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains("keys")) {
          request.result.createObjectStore("keys", { keyPath: "handle" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("ASSET_IDB_OPEN_FAILED"));
    });
    return this.#database;
  }

  async put(record: StoredAssetKey): Promise<void> {
    const database = await this.#open();
    const transaction = database.transaction("keys", "readwrite");
    try {
      await requestResult(
        transaction.objectStore("keys").put({
          handle: record.handle,
          binding: cloneBinding(record.binding),
          cryptoKey: record.cryptoKey,
        } satisfies IndexedDbAssetKeyRecord)
      );
    } catch (error) {
      transaction.abort();
      throw new Error("ASSET_CRYPTOKEY_CLONE_FAILED", { cause: error });
    }
  }

  async get(
    handle: AssetKeyHandle,
    expected: AssetKeyBinding
  ): Promise<CryptoKey> {
    const database = await this.#open();
    const transaction = database.transaction("keys", "readonly");
    const record = await requestResult(
      transaction.objectStore("keys").get(handle)
    ) as IndexedDbAssetKeyRecord | undefined;
    if (!record || !(record.cryptoKey instanceof CryptoKey)) {
      throw new Error("ASSET_KEY_NOT_FOUND");
    }
    assertBinding(record.binding, expected);
    return record.cryptoKey;
  }

  async delete(handle: AssetKeyHandle): Promise<boolean> {
    const database = await this.#open();
    const transaction = database.transaction("keys", "readwrite");
    const store = transaction.objectStore("keys");
    const existed = (await requestResult(store.getKey(handle))) !== undefined;
    if (existed) await requestResult(store.delete(handle));
    return existed;
  }
}
