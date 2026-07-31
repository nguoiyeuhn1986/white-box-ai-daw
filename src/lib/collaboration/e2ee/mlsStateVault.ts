import {
  OpenMlsGroupClient,
  type SealedMlsProviderEnvelope,
} from "./openMlsGroupClient";
import type { MlsGroupState, MlsGroupStateHandle } from "./provider";

export type MlsVaultBinding = Readonly<{
  accountId: string;
  deviceKeyId: string;
  projectId: string;
  groupId: string;
}>;

export type StoredMlsVaultSnapshot = SealedMlsProviderEnvelope &
  Readonly<{
    keyReference: string;
    snapshotVersion: number;
    createdAt: number;
  }>;

export interface MlsVaultKeyStore {
  put(reference: string, key: CryptoKey): Promise<void>;
  get(reference: string): Promise<CryptoKey | undefined>;
  delete(reference: string): Promise<void>;
}

export interface MlsVaultSnapshotStore {
  read(binding: MlsVaultBinding): Promise<StoredMlsVaultSnapshot | undefined>;
  write(
    binding: MlsVaultBinding,
    snapshot: StoredMlsVaultSnapshot
  ): Promise<void>;
  delete(binding: MlsVaultBinding): Promise<void>;
}

function bindingKey(binding: MlsVaultBinding): string {
  return JSON.stringify([
    binding.accountId,
    binding.deviceKeyId,
    binding.projectId,
    binding.groupId,
  ]);
}

function cloneSnapshot(
  snapshot: StoredMlsVaultSnapshot
): StoredMlsVaultSnapshot {
  return Object.freeze({
    ...snapshot,
    iv: Uint8Array.from(snapshot.iv),
    ciphertext: Uint8Array.from(snapshot.ciphertext),
  });
}

export function createInMemoryMlsVaultKeyStore(): MlsVaultKeyStore {
  const keys = new Map<string, CryptoKey>();
  return {
    async put(reference, key) {
      if (key.extractable || key.algorithm.name !== "AES-GCM") {
        throw new Error("MLS_VAULT_KEY_INVALID");
      }
      keys.set(reference, key);
    },
    async get(reference) {
      return keys.get(reference);
    },
    async delete(reference) {
      keys.delete(reference);
    },
  };
}

export function createInMemoryMlsVaultSnapshotStore(): MlsVaultSnapshotStore {
  const snapshots = new Map<string, StoredMlsVaultSnapshot>();
  return {
    async read(binding) {
      const snapshot = snapshots.get(bindingKey(binding));
      return snapshot && cloneSnapshot(snapshot);
    },
    async write(binding, snapshot) {
      snapshots.set(bindingKey(binding), cloneSnapshot(snapshot));
    },
    async delete(binding) {
      snapshots.delete(bindingKey(binding));
    },
  };
}

async function generateWrappingKey(): Promise<CryptoKey> {
  return globalThis.crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

function randomReference(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return `mlsvaultkey_${Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("")}`;
}

export class MlsStateVault {
  readonly #client: OpenMlsGroupClient;
  readonly #keys: MlsVaultKeyStore;
  readonly #snapshots: MlsVaultSnapshotStore;
  readonly #now: () => number;

  constructor(input: {
    client: OpenMlsGroupClient;
    keyStore: MlsVaultKeyStore;
    snapshotStore: MlsVaultSnapshotStore;
    now?: () => number;
  }) {
    this.#client = input.client;
    this.#keys = input.keyStore;
    this.#snapshots = input.snapshotStore;
    this.#now = input.now ?? Date.now;
  }

  async seal(
    groupHandle: MlsGroupStateHandle,
    binding: MlsVaultBinding
  ): Promise<StoredMlsVaultSnapshot> {
    const previous = await this.#snapshots.read(binding);
    const keyReference = randomReference();
    const key = await generateWrappingKey();
    await this.#keys.put(keyReference, key);
    try {
      const sealed = await this.#client.sealProviderState({
        cryptoKeyHandle: key,
        ...binding,
      });
      const snapshot = Object.freeze({
        ...sealed,
        keyReference,
        snapshotVersion: (previous?.snapshotVersion ?? 0) + 1,
        createdAt: this.#now(),
      });
      await this.#snapshots.write(binding, snapshot);
      if (previous && previous.keyReference !== keyReference) {
        await this.#keys.delete(previous.keyReference);
      }
      return cloneSnapshot(snapshot);
    } catch (error) {
      await this.#keys.delete(keyReference);
      throw error;
    }
  }

  async restore(binding: MlsVaultBinding): Promise<MlsGroupState> {
    const snapshot = await this.#snapshots.read(binding);
    if (!snapshot) {
      throw new Error("MLS_SECURE_REJOIN_REQUIRED");
    }
    const key = await this.#keys.get(snapshot.keyReference);
    if (!key) {
      throw new Error("MLS_SECURE_REJOIN_REQUIRED");
    }
    return this.#client.restoreProviderState({
      cryptoKeyHandle: key,
      sealedEnvelope: snapshot,
      expected: binding,
    });
  }

  async rotateAfterEpochTransition(
    groupHandle: MlsGroupStateHandle,
    binding: MlsVaultBinding
  ): Promise<StoredMlsVaultSnapshot> {
    return this.seal(groupHandle, binding);
  }

  async destroy(binding: MlsVaultBinding): Promise<void> {
    const snapshot = await this.#snapshots.read(binding);
    await this.#snapshots.delete(binding);
    if (snapshot) {
      await this.#keys.delete(snapshot.keyReference);
    }
  }
}
