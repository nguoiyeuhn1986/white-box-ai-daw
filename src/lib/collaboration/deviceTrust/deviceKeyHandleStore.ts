/**
 * Phase 13.2 — Browser key-handle persistence.
 *
 * Private Ed25519 material remains a non-extractable CryptoKey. IndexedDB
 * stores the structured-cloneable handle; this module never serializes raw
 * private-key bytes.
 */

import type { DeviceKeyId } from "./types";

export type DeviceKeyHandles = Readonly<{
  deviceKeyId: DeviceKeyId;
  privateKey: CryptoKey;
  publicKey: CryptoKey;
  publicKeyJwk: Readonly<JsonWebKey>;
}>;

export interface DeviceKeyHandleStore {
  save(handles: DeviceKeyHandles): Promise<void>;
  load(deviceKeyId: DeviceKeyId): Promise<DeviceKeyHandles | undefined>;
  delete(deviceKeyId: DeviceKeyId): Promise<boolean>;
  listDeviceKeyIds(): Promise<readonly DeviceKeyId[]>;
}

function copyPublicKeyJwk(jwk: Readonly<JsonWebKey>): Readonly<JsonWebKey> {
  const copy = JSON.parse(JSON.stringify(jwk)) as JsonWebKey;
  if (copy.key_ops) {
    Object.freeze(copy.key_ops);
  }
  return Object.freeze(copy);
}

function freezeHandles(handles: DeviceKeyHandles): DeviceKeyHandles {
  return Object.freeze({
    ...handles,
    publicKeyJwk: copyPublicKeyJwk(handles.publicKeyJwk),
  });
}

function assertEd25519Handle(
  key: CryptoKey,
  usage: KeyUsage,
  label: string
): void {
  if (key.algorithm.name !== "Ed25519") {
    throw new TypeError(`${label} must use Ed25519`);
  }
  if (!key.usages.includes(usage)) {
    throw new TypeError(`${label} must allow ${usage}`);
  }
}

export function validateDeviceKeyHandles(handles: DeviceKeyHandles): void {
  assertEd25519Handle(handles.privateKey, "sign", "privateKey");
  assertEd25519Handle(handles.publicKey, "verify", "publicKey");
  if (handles.privateKey.extractable) {
    throw new TypeError("privateKey must be non-extractable");
  }
  if (
    handles.publicKeyJwk.kty !== "OKP" ||
    handles.publicKeyJwk.crv !== "Ed25519" ||
    typeof handles.publicKeyJwk.x !== "string" ||
    handles.publicKeyJwk.x.length === 0
  ) {
    throw new TypeError("publicKeyJwk must be an Ed25519 public key");
  }
  if (typeof handles.publicKeyJwk.d === "string") {
    throw new TypeError("publicKeyJwk must not contain private key material");
  }
}

export function createInMemoryDeviceKeyHandleStore(): DeviceKeyHandleStore {
  const records = new Map<DeviceKeyId, DeviceKeyHandles>();

  return {
    async save(handles) {
      validateDeviceKeyHandles(handles);
      if (records.has(handles.deviceKeyId)) {
        throw new Error(`Device key handle already exists: ${handles.deviceKeyId}`);
      }
      records.set(handles.deviceKeyId, freezeHandles(handles));
    },

    async load(deviceKeyId) {
      const handles = records.get(deviceKeyId);
      return handles ? freezeHandles(handles) : undefined;
    },

    async delete(deviceKeyId) {
      return records.delete(deviceKeyId);
    },

    async listDeviceKeyIds() {
      return Object.freeze(
        [...records.keys()].sort((a, b) => String(a).localeCompare(String(b)))
      );
    },
  };
}

type IndexedDbDeviceKeyRecord = Readonly<{
  deviceKeyId: string;
  privateKey: CryptoKey;
  publicKey: CryptoKey;
  publicKeyJwk: JsonWebKey;
}>;

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("IndexedDB request failed"));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () =>
      reject(transaction.error ?? new Error("IndexedDB transaction aborted"));
    transaction.onerror = () =>
      reject(transaction.error ?? new Error("IndexedDB transaction failed"));
  });
}

export type IndexedDbDeviceKeyHandleStoreOptions = Readonly<{
  indexedDb?: IDBFactory | null;
  databaseName?: string;
}>;

export class IndexedDbDeviceKeyHandleStore implements DeviceKeyHandleStore {
  readonly #databasePromise: Promise<IDBDatabase>;

  constructor(options: IndexedDbDeviceKeyHandleStoreOptions = {}) {
    const indexedDb =
      options.indexedDb === undefined
        ? globalThis.indexedDB
        : options.indexedDb;
    if (!indexedDb) {
      throw new Error("IndexedDB is unavailable");
    }
    const request = indexedDb.open(
      options.databaseName ?? "white-box-ai-daw-device-trust",
      1
    );
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains("deviceKeys")) {
        request.result.createObjectStore("deviceKeys", {
          keyPath: "deviceKeyId",
        });
      }
    };
    this.#databasePromise = requestResult(request);
  }

  async save(handles: DeviceKeyHandles): Promise<void> {
    validateDeviceKeyHandles(handles);
    const database = await this.#databasePromise;
    const transaction = database.transaction("deviceKeys", "readwrite");
    const completed = transactionDone(transaction);
    const record: IndexedDbDeviceKeyRecord = {
      deviceKeyId: String(handles.deviceKeyId),
      privateKey: handles.privateKey,
      publicKey: handles.publicKey,
      publicKeyJwk: { ...handles.publicKeyJwk },
    };
    await requestResult(transaction.objectStore("deviceKeys").add(record));
    await completed;
  }

  async load(
    deviceKeyId: DeviceKeyId
  ): Promise<DeviceKeyHandles | undefined> {
    const database = await this.#databasePromise;
    const transaction = database.transaction("deviceKeys", "readonly");
    const record = await requestResult(
      transaction
        .objectStore("deviceKeys")
        .get(String(deviceKeyId)) as IDBRequest<
        IndexedDbDeviceKeyRecord | undefined
      >
    );
    if (!record) {
      return undefined;
    }
    return freezeHandles({
      deviceKeyId,
      privateKey: record.privateKey,
      publicKey: record.publicKey,
      publicKeyJwk: record.publicKeyJwk,
    });
  }

  async delete(deviceKeyId: DeviceKeyId): Promise<boolean> {
    const existing = await this.load(deviceKeyId);
    if (!existing) {
      return false;
    }
    const database = await this.#databasePromise;
    const transaction = database.transaction("deviceKeys", "readwrite");
    const completed = transactionDone(transaction);
    await requestResult(
      transaction.objectStore("deviceKeys").delete(String(deviceKeyId))
    );
    await completed;
    return true;
  }

  async listDeviceKeyIds(): Promise<readonly DeviceKeyId[]> {
    const database = await this.#databasePromise;
    const transaction = database.transaction("deviceKeys", "readonly");
    const keys = await requestResult(
      transaction.objectStore("deviceKeys").getAllKeys()
    );
    return Object.freeze(
      keys.map((key) => String(key) as DeviceKeyId).sort()
    );
  }
}
