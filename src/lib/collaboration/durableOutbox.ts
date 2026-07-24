/**
 * Phase 9.7 — Credential-free durable operation outbox.
 *
 * This storage is device-local and separate from `PersistedScoreProject`.
 * Sign-out removes actor-scoped records. Authentication material is never an
 * accepted field.
 */

import {
  cloneCanonicalJson,
  deepFreezeCanonical,
  stableJsonStringify,
  utf8ByteLength,
} from "./canonicalJson";
import type {
  CollaborationActorId,
  CollaborationOperation,
  CollaborationProjectId,
} from "./types";
import { validateCollaborationOperation } from "./operation";

export type DurableCollaborationOutboxRecord = Readonly<{
  key: string;
  projectId: CollaborationProjectId;
  actorId: CollaborationActorId;
  operation: CollaborationOperation;
  enqueuedAtUnixMs: number;
  attemptCount: number;
  nextAttemptAtUnixMs: number;
  lastErrorCode?: string;
}>;

export interface CollaborationDurableOutboxStore {
  put(record: DurableCollaborationOutboxRecord): Promise<void>;
  remove(key: string): Promise<void>;
  list(input: {
    projectId: CollaborationProjectId;
    actorId: CollaborationActorId;
  }): Promise<readonly DurableCollaborationOutboxRecord[]>;
  clearActor(actorId: CollaborationActorId): Promise<number>;
}

export function collaborationOutboxKey(
  operation: CollaborationOperation
): string {
  return `${String(operation.projectId)}:${String(operation.actorId)}:${String(
    operation.id
  )}`;
}

export function createDurableCollaborationOutboxRecord(input: {
  operation: CollaborationOperation;
  enqueuedAtUnixMs: number;
  attemptCount?: number;
  nextAttemptAtUnixMs?: number;
  lastErrorCode?: string;
  maxBytes?: number;
}): DurableCollaborationOutboxRecord {
  const diagnostics = validateCollaborationOperation(input.operation);
  if (diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
    throw new TypeError("Cannot persist an invalid collaboration operation");
  }
  if (
    !Number.isSafeInteger(input.enqueuedAtUnixMs) ||
    input.enqueuedAtUnixMs < 0
  ) {
    throw new TypeError("Outbox enqueue time is invalid");
  }
  const attemptCount = input.attemptCount ?? 0;
  const nextAttemptAtUnixMs =
    input.nextAttemptAtUnixMs ?? input.enqueuedAtUnixMs;
  if (
    !Number.isSafeInteger(attemptCount) ||
    attemptCount < 0 ||
    !Number.isSafeInteger(nextAttemptAtUnixMs) ||
    nextAttemptAtUnixMs < 0
  ) {
    throw new TypeError("Outbox retry metadata is invalid");
  }
  const operation = cloneCanonicalJson(input.operation);
  if (
    utf8ByteLength(stableJsonStringify(operation)) >
    (input.maxBytes ?? 512 * 1024)
  ) {
    throw new TypeError("Outbox operation exceeds configured size");
  }
  return deepFreezeCanonical({
    key: collaborationOutboxKey(operation),
    projectId: operation.projectId,
    actorId: operation.actorId,
    operation,
    enqueuedAtUnixMs: input.enqueuedAtUnixMs,
    attemptCount,
    nextAttemptAtUnixMs,
    ...(input.lastErrorCode
      ? { lastErrorCode: input.lastErrorCode.slice(0, 120) }
      : {}),
  });
}

export function createInMemoryCollaborationDurableOutbox(
  maxRecords = 2_000
): CollaborationDurableOutboxStore {
  if (!Number.isSafeInteger(maxRecords) || maxRecords < 1) {
    throw new TypeError("Outbox capacity must be positive");
  }
  const records = new Map<string, DurableCollaborationOutboxRecord>();
  return {
    async put(record) {
      const normalized = createDurableCollaborationOutboxRecord(record);
      const existing = records.get(record.key);
      if (
        existing &&
        existing.operation.contentFingerprint !==
          normalized.operation.contentFingerprint
      ) {
        throw new Error("Outbox key was reused with divergent operation");
      }
      if (!existing && records.size >= maxRecords) {
        throw new Error("Durable collaboration outbox capacity exceeded");
      }
      records.set(record.key, normalized);
    },
    async remove(key) {
      records.delete(key);
    },
    async list(input) {
      return [...records.values()]
        .filter(
          (record) =>
            record.projectId === input.projectId &&
            record.actorId === input.actorId
        )
        .sort((left, right) => {
          if (
            left.operation.clientSequence !== right.operation.clientSequence
          ) {
            return (
              left.operation.clientSequence -
              right.operation.clientSequence
            );
          }
          return left.key.localeCompare(right.key);
        })
        .map((record) =>
          deepFreezeCanonical(cloneCanonicalJson(record))
        );
    },
    async clearActor(actorId) {
      let removed = 0;
      for (const [key, record] of records) {
        if (record.actorId === actorId) {
          records.delete(key);
          removed += 1;
        }
      }
      return removed;
    },
  };
}

function indexedDbRequest<T>(request: IDBRequest<T>): Promise<T> {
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

export async function createIndexedDbCollaborationDurableOutbox(input: {
  databaseName?: string;
  storeName?: string;
  maxRecords?: number;
} = {}): Promise<CollaborationDurableOutboxStore> {
  if (typeof indexedDB === "undefined") {
    throw new Error("IndexedDB is unavailable in this runtime");
  }
  const databaseName =
    input.databaseName ?? "white-box-ai-daw-collaboration";
  const storeName = input.storeName ?? "operation-outbox-v1";
  const maxRecords = input.maxRecords ?? 2_000;
  if (!Number.isSafeInteger(maxRecords) || maxRecords < 1) {
    throw new TypeError("Outbox capacity must be positive");
  }
  const opened = indexedDB.open(databaseName, 1);
  opened.onupgradeneeded = () => {
    const database = opened.result;
    if (!database.objectStoreNames.contains(storeName)) {
      const store = database.createObjectStore(storeName, {
        keyPath: "key",
      });
      store.createIndex("projectActor", ["projectId", "actorId"], {
        unique: false,
      });
      store.createIndex("actorId", "actorId", { unique: false });
    }
  };
  const database = await indexedDbRequest(opened);

  return {
    async put(record) {
      const normalized = createDurableCollaborationOutboxRecord(record);
      const transaction = database.transaction(storeName, "readwrite");
      const store = transaction.objectStore(storeName);
      const existing = await indexedDbRequest(store.get(normalized.key));
      const count = await indexedDbRequest(store.count());
      if (existing === undefined && count >= maxRecords) {
        transaction.abort();
        throw new Error("Durable collaboration outbox capacity exceeded");
      }
      store.put(cloneCanonicalJson(normalized));
      await transactionDone(transaction);
    },
    async remove(key) {
      const transaction = database.transaction(storeName, "readwrite");
      transaction.objectStore(storeName).delete(key);
      await transactionDone(transaction);
    },
    async list(request) {
      const transaction = database.transaction(storeName, "readonly");
      const index = transaction
        .objectStore(storeName)
        .index("projectActor");
      const values = await indexedDbRequest(
        index.getAll([
          String(request.projectId),
          String(request.actorId),
        ])
      );
      await transactionDone(transaction);
      return (values as DurableCollaborationOutboxRecord[])
        .map((record) => createDurableCollaborationOutboxRecord(record))
        .sort(
          (left, right) =>
            left.operation.clientSequence -
            right.operation.clientSequence
        );
    },
    async clearActor(actorId) {
      const read = database.transaction(storeName, "readonly");
      const keys = await indexedDbRequest(
        read.objectStore(storeName).index("actorId").getAllKeys(String(actorId))
      );
      await transactionDone(read);
      const write = database.transaction(storeName, "readwrite");
      const store = write.objectStore(storeName);
      for (const key of keys) store.delete(key);
      await transactionDone(write);
      return keys.length;
    },
  };
}
