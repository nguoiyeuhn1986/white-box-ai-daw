import type {
  EncryptedBlobHead,
  EncryptedChunkBlobStore,
  TemporaryEncryptedBlobHandle,
} from "./blobStore";

function concatenate(parts: readonly Uint8Array[]): Uint8Array {
  const length = parts.reduce((total, part) => total + part.byteLength, 0);
  const output = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.byteLength;
  }
  return output;
}

export class InMemoryEncryptedChunkBlobStore implements EncryptedChunkBlobStore {
  readonly #temporary = new Map<TemporaryEncryptedBlobHandle, Readonly<{
    createdAtUnixMs: number;
    parts: Uint8Array[];
  }>>();
  readonly #durable = new Map<string, Uint8Array>();
  #nextHandle = 1;
  #aborted = 0;

  async beginTemporaryWrite(createdAtUnixMs = 0): Promise<TemporaryEncryptedBlobHandle> {
    const handle = `temporary-encrypted-asset-${String(this.#nextHandle++)}` as TemporaryEncryptedBlobHandle;
    this.#temporary.set(handle, { createdAtUnixMs, parts: [] });
    return handle;
  }

  async appendTemporary(
    handle: TemporaryEncryptedBlobHandle,
    bytes: Uint8Array
  ): Promise<void> {
    const temporary = this.#temporary.get(handle);
    if (!temporary) throw new Error("ASSET_TEMPORARY_BLOB_NOT_FOUND");
    temporary.parts.push(Uint8Array.from(bytes));
  }

  async commitTemporaryAsContentAddress(
    handle: TemporaryEncryptedBlobHandle,
    contentKey: string
  ): Promise<Readonly<{ created: boolean }>> {
    const temporary = this.#temporary.get(handle);
    if (!temporary) throw new Error("ASSET_TEMPORARY_BLOB_NOT_FOUND");
    const bytes = concatenate(temporary.parts);
    this.#temporary.delete(handle);
    if (this.#durable.has(contentKey)) return Object.freeze({ created: false });
    this.#durable.set(contentKey, bytes);
    return Object.freeze({ created: true });
  }

  async abortTemporaryWrite(handle: TemporaryEncryptedBlobHandle): Promise<void> {
    const temporary = this.#temporary.get(handle);
    if (temporary) {
      for (const part of temporary.parts) part.fill(0);
      this.#temporary.delete(handle);
      this.#aborted += 1;
    }
  }

  async head(contentKey: string): Promise<EncryptedBlobHead | undefined> {
    const bytes = this.#durable.get(contentKey);
    return bytes
      ? Object.freeze({ contentKey, byteLength: bytes.byteLength })
      : undefined;
  }

  async *openRead(contentKey: string, signal?: AbortSignal): AsyncIterable<Uint8Array> {
    const bytes = this.#durable.get(contentKey);
    if (!bytes) throw new Error("ASSET_BLOB_NOT_FOUND");
    for (let offset = 0; offset < bytes.byteLength; offset += 64 * 1024) {
      if (signal?.aborted) throw new DOMException("Download aborted", "AbortError");
      yield bytes.slice(offset, Math.min(offset + 64 * 1024, bytes.byteLength));
    }
  }

  async deleteUnreferenced(contentKey: string): Promise<boolean> {
    const bytes = this.#durable.get(contentKey);
    if (bytes) bytes.fill(0);
    return this.#durable.delete(contentKey);
  }

  async abortExpiredTemporaryWrites(beforeUnixMs: number, limit: number): Promise<number> {
    let aborted = 0;
    for (const [handle, temporary] of this.#temporary) {
      if (aborted >= limit) break;
      if (temporary.createdAtUnixMs <= beforeUnixMs) {
        await this.abortTemporaryWrite(handle);
        aborted += 1;
      }
    }
    return aborted;
  }

  inspectForTests(): Readonly<{ temporary: number; durable: number; aborted: number }> {
    return Object.freeze({
      temporary: this.#temporary.size,
      durable: this.#durable.size,
      aborted: this.#aborted,
    });
  }
}
