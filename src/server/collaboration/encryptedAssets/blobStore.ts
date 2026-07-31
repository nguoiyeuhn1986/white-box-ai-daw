export type TemporaryEncryptedBlobHandle = string & {
  readonly __brand: "TemporaryEncryptedBlobHandle";
};

export type EncryptedBlobHead = Readonly<{
  contentKey: string;
  byteLength: number;
}>;

export interface EncryptedChunkBlobStore {
  beginTemporaryWrite(createdAtUnixMs?: number): Promise<TemporaryEncryptedBlobHandle>;
  appendTemporary(handle: TemporaryEncryptedBlobHandle, bytes: Uint8Array): Promise<void>;
  commitTemporaryAsContentAddress(
    handle: TemporaryEncryptedBlobHandle,
    contentKey: string
  ): Promise<Readonly<{ created: boolean }>>;
  abortTemporaryWrite(handle: TemporaryEncryptedBlobHandle): Promise<void>;
  head(contentKey: string): Promise<EncryptedBlobHead | undefined>;
  openRead(contentKey: string, signal?: AbortSignal): AsyncIterable<Uint8Array>;
  deleteUnreferenced(contentKey: string): Promise<boolean>;
  abortExpiredTemporaryWrites(beforeUnixMs: number, limit: number): Promise<number>;
}

export function ciphertextContentKey(ciphertextSha256: string): string {
  const match = /^sha256-([0-9a-f]{64})$/u.exec(ciphertextSha256);
  if (!match) throw new Error("ASSET_CONTENT_DIGEST_INVALID");
  const hex = match[1]!;
  return `encrypted-assets/sha256/${hex.slice(0, 2)}/${hex}`;
}
