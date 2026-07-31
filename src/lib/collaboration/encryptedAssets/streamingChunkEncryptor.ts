import type { CollaborationProjectId } from "../types";
import type { AssetCryptoProvider } from "./assetCryptoProvider";
import { zeroize } from "./assetCryptoProvider";
import {
  DEFAULT_ENCRYPTED_ASSET_CHUNK_SIZE,
  MAX_ENCRYPTED_ASSET_CHUNK_COUNT,
  MAX_ENCRYPTED_ASSET_CHUNK_SIZE,
  MIN_ENCRYPTED_ASSET_CHUNK_SIZE,
} from "./chunkPlan";
import {
  canonicalEncryptedAssetChunkAad,
  deriveAssetChunkNonce,
} from "./chunkAuthentication";
import {
  asAssetChunkIndex,
  asCiphertextSha256,
  asEncryptedAssetChunkId,
  EncryptedAssetModelError,
  type EncryptedAssetCiphertextChunk,
  type EncryptedAssetId,
  type EncryptedAssetKeyId,
  type EncryptedAssetPrivateChunk,
  type EncryptedAssetRevision,
} from "./types";

export type AssetByteStream =
  | ReadableStream<Uint8Array>
  | AsyncIterable<Uint8Array>;

export type EncryptedStreamingChunk = Readonly<{
  ciphertext: Uint8Array;
  privateDescriptor: EncryptedAssetPrivateChunk;
  publicDescriptor: EncryptedAssetCiphertextChunk;
}>;

export type StreamingChunkObserver = Readonly<{
  inFlight?(count: number): void;
  plaintextReleased?(bytes: Uint8Array): void;
}>;

function assertNotAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException("Asset encryption aborted", "AbortError");
}

async function* sourceIterator(
  source: AssetByteStream,
  signal?: AbortSignal
): AsyncGenerator<Uint8Array> {
  if ("getReader" in source) {
    const reader = source.getReader();
    try {
      for (;;) {
        assertNotAborted(signal);
        const result = await reader.read();
        if (result.done) return;
        yield result.value;
      }
    } catch (error) {
      await reader.cancel(error).catch(() => undefined);
      throw error;
    } finally {
      reader.releaseLock();
    }
  } else {
    for await (const bytes of source) {
      assertNotAborted(signal);
      yield bytes;
    }
  }
}

function ciphertextSha256(bytes: Uint8Array): string {
  return `sha256-${Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("")}`;
}

export async function* encryptAssetChunks(input: {
  source: AssetByteStream;
  plaintextByteLength: number;
  chunkSize?: number;
  noncePrefix: readonly number[];
  key: CryptoKey;
  provider: AssetCryptoProvider;
  projectId: CollaborationProjectId;
  assetId: EncryptedAssetId;
  revision: EncryptedAssetRevision;
  keyId: EncryptedAssetKeyId;
  signal?: AbortSignal;
  observer?: StreamingChunkObserver;
}): AsyncGenerator<EncryptedStreamingChunk> {
  const chunkSize = input.chunkSize ?? DEFAULT_ENCRYPTED_ASSET_CHUNK_SIZE;
  if (
    !Number.isSafeInteger(chunkSize) ||
    chunkSize < MIN_ENCRYPTED_ASSET_CHUNK_SIZE ||
    chunkSize > MAX_ENCRYPTED_ASSET_CHUNK_SIZE
  ) {
    throw new EncryptedAssetModelError("ASSET_CHUNK_SIZE_INVALID");
  }
  if (!Number.isSafeInteger(input.plaintextByteLength) || input.plaintextByteLength < 1) {
    throw new EncryptedAssetModelError("ASSET_EMPTY");
  }
  const totalChunkCount = Math.ceil(input.plaintextByteLength / chunkSize);
  if (totalChunkCount > MAX_ENCRYPTED_ASSET_CHUNK_COUNT) {
    throw new EncryptedAssetModelError("ASSET_CHUNK_COUNT_OVERFLOW");
  }

  let chunkIndex = 0;
  let consumed = 0;
  let pending = new Uint8Array(chunkSize);
  let pendingLength = 0;

  const encryptPending = async (): Promise<EncryptedStreamingChunk> => {
    const plaintext = pendingLength === pending.byteLength
      ? pending
      : pending.slice(0, pendingLength);
    const index = asAssetChunkIndex(chunkIndex);
    const iv = deriveAssetChunkNonce(input.noncePrefix, index);
    const aad = canonicalEncryptedAssetChunkAad({
      protocolVersion: 1,
      projectId: input.projectId,
      assetId: input.assetId,
      revision: input.revision,
      keyId: input.keyId,
      chunkIndex: index,
      totalChunkCount,
      plaintextChunkLength: plaintext.byteLength,
    });
    input.observer?.inFlight?.(1);
    try {
      const ciphertext = await input.provider.encryptAesGcm({
        key: input.key,
        iv: Uint8Array.from(iv),
        additionalData: aad,
        plaintext,
      });
      const digest = await input.provider.sha256(ciphertext);
      const hash = asCiphertextSha256(ciphertextSha256(digest));
      return Object.freeze({
        ciphertext,
        privateDescriptor: Object.freeze({
          chunkId: asEncryptedAssetChunkId(hash),
          chunkIndex: index,
          iv,
          plaintextChunkLength: plaintext.byteLength,
        }),
        publicDescriptor: Object.freeze({
          chunkId: asEncryptedAssetChunkId(hash),
          chunkIndex: index,
          ciphertextSha256: hash,
          ciphertextByteLength: ciphertext.byteLength,
        }),
      });
    } finally {
      zeroize(plaintext);
      if (plaintext !== pending) zeroize(pending);
      input.observer?.plaintextReleased?.(plaintext);
      input.observer?.inFlight?.(0);
    }
  };

  try {
    for await (const sourceBytes of sourceIterator(input.source, input.signal)) {
      if (!(sourceBytes instanceof Uint8Array)) {
        throw new TypeError("ASSET_STREAM_CHUNK_INVALID");
      }
      let sourceOffset = 0;
      consumed += sourceBytes.byteLength;
      if (consumed > input.plaintextByteLength) {
        throw new Error("ASSET_STREAM_LENGTH_MISMATCH");
      }
      while (sourceOffset < sourceBytes.byteLength) {
        assertNotAborted(input.signal);
        const copied = Math.min(
          pending.byteLength - pendingLength,
          sourceBytes.byteLength - sourceOffset
        );
        pending.set(sourceBytes.subarray(sourceOffset, sourceOffset + copied), pendingLength);
        pendingLength += copied;
        sourceOffset += copied;
        if (pendingLength === chunkSize) {
          yield await encryptPending();
          chunkIndex += 1;
          pending = new Uint8Array(chunkSize);
          pendingLength = 0;
        }
      }
    }
    if (consumed !== input.plaintextByteLength) {
      throw new Error("ASSET_STREAM_LENGTH_MISMATCH");
    }
    if (pendingLength > 0) {
      yield await encryptPending();
      chunkIndex += 1;
      pendingLength = 0;
    }
    if (chunkIndex !== totalChunkCount) {
      throw new Error("ASSET_STREAM_CHUNK_COUNT_MISMATCH");
    }
  } finally {
    zeroize(pending);
  }
}
