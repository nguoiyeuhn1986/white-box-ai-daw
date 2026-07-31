import type { BlindEncryptedAssetPublication } from "./types";

export type EncryptedAssetOutboxKind = "chunk" | "manifest" | "announcement";

export type EncryptedAssetOutboxEntry = Readonly<{
  opaqueRef: string;
  kind: EncryptedAssetOutboxKind;
  ciphertext: Uint8Array;
  descriptor: Readonly<Record<string, unknown>>;
  attempts: number;
}>;

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  return (
    left.byteLength === right.byteLength &&
    left.every((byte, index) => byte === right[index])
  );
}

function sameDescriptor(
  left: Readonly<Record<string, unknown>>,
  right: Readonly<Record<string, unknown>>
): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function copyEntry(entry: EncryptedAssetOutboxEntry): EncryptedAssetOutboxEntry {
  return Object.freeze({
    ...entry,
    ciphertext: Uint8Array.from(entry.ciphertext),
    descriptor: Object.freeze({ ...entry.descriptor }),
  });
}

export class EncryptedAssetOutbox {
  readonly #entries = new Map<string, EncryptedAssetOutboxEntry>();
  readonly #maxEntries: number;
  readonly #maxBytes: number;
  #bytes = 0;
  #publication?: BlindEncryptedAssetPublication;

  constructor(input: { maxEntries: number; maxBytes: number }) {
    if (
      !Number.isSafeInteger(input.maxEntries) ||
      input.maxEntries < 1 ||
      !Number.isSafeInteger(input.maxBytes) ||
      input.maxBytes < 17
    ) {
      throw new Error("ASSET_OUTBOX_LIMIT_INVALID");
    }
    this.#maxEntries = input.maxEntries;
    this.#maxBytes = input.maxBytes;
  }

  enqueue(input: Omit<EncryptedAssetOutboxEntry, "attempts">): EncryptedAssetOutboxEntry {
    const existing = this.#entries.get(input.opaqueRef);
    if (existing) {
      if (
        existing.kind !== input.kind ||
        !sameBytes(existing.ciphertext, input.ciphertext) ||
        !sameDescriptor(existing.descriptor, input.descriptor)
      ) {
        throw new Error("ASSET_OUTBOX_CONFLICTING_RETRY");
      }
      return copyEntry(existing);
    }
    if (
      this.#entries.size >= this.#maxEntries ||
      this.#bytes + input.ciphertext.byteLength > this.#maxBytes
    ) {
      throw new Error("ASSET_OUTBOX_CAPACITY_EXCEEDED");
    }
    const stored = copyEntry({ ...input, attempts: 0 });
    this.#entries.set(input.opaqueRef, stored);
    this.#bytes += stored.ciphertext.byteLength;
    return copyEntry(stored);
  }

  find(opaqueRef: string): EncryptedAssetOutboxEntry | undefined {
    const entry = this.#entries.get(opaqueRef);
    return entry ? copyEntry(entry) : undefined;
  }

  retry(opaqueRef: string): EncryptedAssetOutboxEntry {
    const existing = this.#entries.get(opaqueRef);
    if (!existing) throw new Error("ASSET_OUTBOX_ENTRY_NOT_FOUND");
    const retried = copyEntry({ ...existing, attempts: existing.attempts + 1 });
    this.#entries.set(opaqueRef, retried);
    return copyEntry(retried);
  }

  remove(opaqueRef: string): boolean {
    const existing = this.#entries.get(opaqueRef);
    if (!existing) return false;
    existing.ciphertext.fill(0);
    this.#bytes -= existing.ciphertext.byteLength;
    return this.#entries.delete(opaqueRef);
  }

  cancel(): void {
    for (const entry of this.#entries.values()) entry.ciphertext.fill(0);
    this.#entries.clear();
    this.#bytes = 0;
    this.#publication = undefined;
  }

  complete(publication: BlindEncryptedAssetPublication): void {
    if (this.#publication && this.#publication !== publication) {
      throw new Error("ASSET_OUTBOX_PUBLICATION_IMMUTABLE");
    }
    this.#publication = publication;
  }

  publication(): BlindEncryptedAssetPublication | undefined {
    return this.#publication;
  }

  stats(): Readonly<{ entries: number; bytes: number }> {
    return Object.freeze({ entries: this.#entries.size, bytes: this.#bytes });
  }
}
