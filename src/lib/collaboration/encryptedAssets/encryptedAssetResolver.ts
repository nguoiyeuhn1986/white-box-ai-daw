import type { DeviceKeyState } from "../deviceTrust";
import type { AssetCryptoProvider } from "./assetCryptoProvider";
import { zeroize } from "./assetCryptoProvider";
import {
  type AssetKeyBinding,
  type AssetKeyStore,
} from "./assetKeyStore";
import {
  ENCRYPTED_ASSET_MANIFEST_NONCE_INDEX,
  canonicalEncryptedAssetManifestAad,
} from "./assetEncryptionSession";
import {
  encryptedAssetCiphertextCacheKey,
  type CiphertextCacheScope,
  type CiphertextChunkCache,
} from "./ciphertextChunkCache";
import {
  canonicalEncryptedAssetChunkAad,
  deriveAssetChunkNonce,
} from "./chunkAuthentication";
import {
  EncryptedAssetRecoverableError,
  requestEncryptedAssetKeyRecovery,
  type AssetKeyReannouncementRequester,
} from "./encryptedAssetRecovery";
import type { EncryptedAssetReference } from "./encryptedAssetReference";
import {
  validateEncryptedAssetMediaMetadata,
  type MediaDecodeSafetyPolicy,
} from "./mediaDecodeSafetyPolicy";
import {
  asAssetChunkIndex,
  asAssetKeyHandle,
  asCiphertextSha256,
  type CiphertextSha256,
  type EncryptedAssetPrivateManifest,
  type LocalPlaintextAssetMetadata,
} from "./types";
import { createEncryptedAssetPrivateManifest } from "./manifest";

export interface AuthorizedEncryptedAssetDownloader {
  download(input: {
    accountId: string;
    deviceKeyId: string;
    projectId: string;
    publicationId: string;
    opaqueId: string;
    signal?: AbortSignal;
  }): Promise<Readonly<{
    ciphertextByteLength: number;
    stream: AsyncIterable<Uint8Array>;
  }>>;
}

export type EncryptedAssetResolutionContext = Readonly<{
  accountId: string;
  deviceKeyId: string;
  projectId: string;
  projectAuthorized: boolean;
  deviceState: DeviceKeyState | "removed";
}>;

export type ResolvedEncryptedAsset = Readonly<{
  reference: EncryptedAssetReference;
  metadata: LocalPlaintextAssetMetadata;
  plaintext: AsyncIterable<Uint8Array>;
  release(): void;
}>;

function equalBytes(left: readonly number[], right: readonly number[]): boolean {
  return left.length === right.length && left.every((byte, index) => byte === right[index]);
}

function sha256String(bytes: Uint8Array): string {
  return `sha256-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}

async function collectCiphertext(
  stream: AsyncIterable<Uint8Array>,
  expectedLength: number,
  signal?: AbortSignal
): Promise<Uint8Array> {
  const output = new Uint8Array(expectedLength);
  let offset = 0;
  for await (const bytes of stream) {
    if (signal?.aborted) throw new DOMException("Asset resolution aborted", "AbortError");
    if (offset + bytes.byteLength > output.byteLength) throw new Error("ASSET_CIPHERTEXT_SIZE_MISMATCH");
    output.set(bytes, offset);
    offset += bytes.byteLength;
  }
  if (offset !== output.byteLength) throw new Error("ASSET_CIPHERTEXT_SIZE_MISMATCH");
  return output;
}

export class EncryptedAssetResolver {
  readonly #provider: AssetCryptoProvider;
  readonly #keyStore: AssetKeyStore;
  readonly #cache: CiphertextChunkCache;
  readonly #downloader: AuthorizedEncryptedAssetDownloader;
  readonly #reannouncement: AssetKeyReannouncementRequester;
  readonly #mediaPolicy: MediaDecodeSafetyPolicy;
  readonly #now: () => number;
  readonly #lookahead: number;
  readonly #inFlight = new Map<string, Promise<Uint8Array>>();

  constructor(input: {
    provider: AssetCryptoProvider;
    keyStore: AssetKeyStore;
    cache: CiphertextChunkCache;
    downloader: AuthorizedEncryptedAssetDownloader;
    reannouncement: AssetKeyReannouncementRequester;
    mediaPolicy: MediaDecodeSafetyPolicy;
    now: () => number;
    lookahead?: number;
  }) {
    const lookahead = input.lookahead ?? 2;
    if (!Number.isSafeInteger(lookahead) || lookahead < 1 || lookahead > 8) {
      throw new Error("ASSET_LOOKAHEAD_INVALID");
    }
    this.#provider = input.provider;
    this.#keyStore = input.keyStore;
    this.#cache = input.cache;
    this.#downloader = input.downloader;
    this.#reannouncement = input.reannouncement;
    this.#mediaPolicy = input.mediaPolicy;
    this.#now = input.now;
    this.#lookahead = lookahead;
  }

  async #verify(bytes: Uint8Array, digest: CiphertextSha256, size: number): Promise<boolean> {
    return bytes.byteLength === size &&
      sha256String(await this.#provider.sha256(bytes)) === digest;
  }

  async #loadCiphertext(input: {
    scope: CiphertextCacheScope;
    kind: "manifest" | "chunk";
    opaqueId: string;
    digest: CiphertextSha256;
    size?: number;
    context: EncryptedAssetResolutionContext;
    signal?: AbortSignal;
  }): Promise<Readonly<{ bytes: Uint8Array; cacheKey: string }>> {
    const cacheKey = encryptedAssetCiphertextCacheKey(input.scope, input.kind, input.opaqueId);
    const cached = await this.#cache.get(cacheKey);
    if (cached) {
      const expectedSize = input.size ?? cached.ciphertextByteLength;
      if (
        cached.ciphertextByteLength === expectedSize &&
        await this.#verify(cached.ciphertext, input.digest, expectedSize)
      ) {
        this.#cache.pin(cacheKey);
        return Object.freeze({ bytes: cached.ciphertext, cacheKey });
      }
      await this.#cache.delete(cacheKey);
    }
    let pending = this.#inFlight.get(cacheKey);
    if (!pending) {
      pending = (async () => {
        const response = await this.#downloader.download({
          accountId: input.context.accountId,
          deviceKeyId: input.context.deviceKeyId,
          projectId: input.context.projectId,
          publicationId: input.scope.publicationId,
          opaqueId: input.opaqueId,
          ...(input.signal ? { signal: input.signal } : {}),
        });
        const expectedSize = input.size ?? response.ciphertextByteLength;
        if (response.ciphertextByteLength !== expectedSize) throw new Error("ASSET_CIPHERTEXT_SIZE_MISMATCH");
        const bytes = await collectCiphertext(response.stream, expectedSize, input.signal);
        if (!(await this.#verify(bytes, input.digest, expectedSize))) {
          throw new EncryptedAssetRecoverableError("ASSET_CIPHERTEXT_CORRUPT");
        }
        await this.#cache.put(Object.freeze({
          cacheKey,
          scope: input.scope,
          opaqueId: input.opaqueId,
          kind: input.kind,
          ciphertextSha256: input.digest,
          ciphertextByteLength: expectedSize,
          ciphertext: bytes,
          lastAccessUnixMs: this.#now(),
        }));
        return bytes;
      })().finally(() => this.#inFlight.delete(cacheKey));
      this.#inFlight.set(cacheKey, pending);
    }
    try {
      const bytes = Uint8Array.from(await pending);
      if (!(await this.#verify(bytes, input.digest, input.size ?? bytes.byteLength))) {
        throw new EncryptedAssetRecoverableError("ASSET_CIPHERTEXT_CORRUPT");
      }
      this.#cache.pin(cacheKey);
      return Object.freeze({ bytes, cacheKey });
    } catch (error) {
      if (error instanceof EncryptedAssetRecoverableError) throw error;
      throw new EncryptedAssetRecoverableError("ASSET_CIPHERTEXT_UNAVAILABLE");
    }
  }

  async resolve(input: {
    reference: EncryptedAssetReference;
    context: EncryptedAssetResolutionContext;
    signal?: AbortSignal;
  }): Promise<ResolvedEncryptedAsset> {
    if (
      !input.context.projectAuthorized ||
      input.context.projectId !== input.reference.projectId ||
      input.context.deviceState === "revoked" ||
      input.context.deviceState === "lost" ||
      input.context.deviceState === "removed"
    ) throw new Error("ASSET_RESOLUTION_AUTHORIZATION_DENIED");
    const scope = Object.freeze({
      accountId: input.context.accountId,
      projectId: input.context.projectId,
      publicationId: input.reference.publicationId,
      revision: input.reference.revision,
    });
    const pinned = new Set<string>();
    const manifestCiphertext = await this.#loadCiphertext({
      scope,
      kind: "manifest",
      opaqueId: input.reference.encryptedManifestRef,
      digest: input.reference.encryptedManifestSha256,
      context: input.context,
      ...(input.signal ? { signal: input.signal } : {}),
    });
    pinned.add(manifestCiphertext.cacheKey);
    const binding: AssetKeyBinding = Object.freeze({
      accountId: input.context.accountId,
      deviceKeyId: input.context.deviceKeyId,
      projectId: input.reference.projectId,
      assetId: input.reference.assetId,
      revision: input.reference.revision,
      keyId: input.reference.keyId,
    });
    let key: CryptoKey;
    try {
      key = await this.#keyStore.get(
        asAssetKeyHandle(`assetkeyhandle:${input.reference.keyId}`),
        binding
      );
    } catch (error) {
      this.#cache.unpin(manifestCiphertext.cacheKey);
      if (error instanceof Error && error.message === "ASSET_KEY_NOT_FOUND") {
        return requestEncryptedAssetKeyRecovery({
          reference: input.reference,
          deviceState: input.context.deviceState,
          reason: "missing-local-key",
          requester: this.#reannouncement,
        });
      }
      throw error;
    }
    const prefix = manifestCiphertext.bytes.slice(0, 8);
    let serialized: Uint8Array;
    try {
      serialized = await this.#provider.decryptAesGcm({
        key,
        iv: Uint8Array.from(deriveAssetChunkNonce(Array.from(prefix), asAssetChunkIndex(ENCRYPTED_ASSET_MANIFEST_NONCE_INDEX))),
        additionalData: canonicalEncryptedAssetManifestAad({
          binding,
          manifestId: input.reference.encryptedManifestRef,
        }),
        ciphertext: manifestCiphertext.bytes.slice(8),
      });
    } catch (error) {
      this.#cache.unpin(manifestCiphertext.cacheKey);
      zeroize(prefix);
      throw error;
    }
    let manifest: EncryptedAssetPrivateManifest;
    try {
      const parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(serialized)) as EncryptedAssetPrivateManifest;
      if (
        parsed.protocolVersion !== 1 ||
        parsed.projectId !== input.reference.projectId ||
        parsed.assetId !== input.reference.assetId ||
        parsed.revision !== input.reference.revision ||
        parsed.keyId !== input.reference.keyId ||
        parsed.manifestId !== input.reference.encryptedManifestRef
      ) throw new Error("ASSET_PRIVATE_MANIFEST_BINDING_MISMATCH");
      manifest = createEncryptedAssetPrivateManifest({
        projectId: parsed.projectId,
        assetId: parsed.assetId,
        revision: parsed.revision,
        keyId: parsed.keyId,
        manifestId: parsed.manifestId,
        localMetadata: parsed.localMetadata,
        chunks: parsed.chunks,
      });
    } catch (error) {
      this.#cache.unpin(manifestCiphertext.cacheKey);
      zeroize(prefix);
      throw error;
    } finally {
      zeroize(serialized);
    }
    let metadata: LocalPlaintextAssetMetadata;
    try {
      metadata = validateEncryptedAssetMediaMetadata(manifest.localMetadata, this.#mediaPolicy);
    } catch (error) {
      this.#cache.unpin(manifestCiphertext.cacheKey);
      zeroize(prefix);
      throw error;
    }
    try {
      for (const chunk of manifest.chunks) {
        const loaded = await this.#loadCiphertext({
          scope,
          kind: "chunk",
          opaqueId: chunk.chunkId,
          digest: asCiphertextSha256(chunk.chunkId),
          size: chunk.plaintextChunkLength + 16,
          context: input.context,
          ...(input.signal ? { signal: input.signal } : {}),
        });
        pinned.add(loaded.cacheKey);
        const plaintext = await this.#decryptChunk({ manifest, chunk, ciphertext: loaded.bytes, key, prefix });
        zeroize(plaintext);
      }
    } catch (error) {
      for (const cacheKey of pinned) this.#cache.unpin(cacheKey);
      zeroize(prefix);
      throw error;
    }
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      for (const cacheKey of pinned) this.#cache.unpin(cacheKey);
      pinned.clear();
      zeroize(prefix);
    };
    const plaintext = this.#orderedPlaintext({
      manifest,
      key,
      prefix,
      scope,
      context: input.context,
      pinned,
      ...(input.signal ? { signal: input.signal } : {}),
    });
    return Object.freeze({ reference: input.reference, metadata, plaintext, release });
  }

  async *#orderedPlaintext(input: {
    manifest: EncryptedAssetPrivateManifest;
    key: CryptoKey;
    prefix: Uint8Array;
    scope: CiphertextCacheScope;
    context: EncryptedAssetResolutionContext;
    pinned: Set<string>;
    signal?: AbortSignal;
  }): AsyncGenerator<Uint8Array> {
    const pending = new Map<number, Promise<Readonly<{ bytes: Uint8Array; cacheKey: string }>>>();
    const schedule = (index: number) => {
      const chunk = input.manifest.chunks[index];
      if (!chunk) return;
      const digest = asCiphertextSha256(chunk.chunkId);
      pending.set(index, this.#loadCiphertext({
        scope: input.scope,
        kind: "chunk",
        opaqueId: chunk.chunkId,
        digest,
        size: chunk.plaintextChunkLength + 16,
        context: input.context,
        ...(input.signal ? { signal: input.signal } : {}),
      }));
    };
    for (let index = 0; index < Math.min(this.#lookahead, input.manifest.chunks.length); index++) schedule(index);
    try {
      for (let index = 0; index < input.manifest.chunks.length; index++) {
        if (input.signal?.aborted) throw new DOMException("Asset playback aborted", "AbortError");
        const chunk = input.manifest.chunks[index]!;
        const loaded = await pending.get(index)!;
        pending.delete(index);
        if (input.pinned.has(loaded.cacheKey)) this.#cache.unpin(loaded.cacheKey);
        else input.pinned.add(loaded.cacheKey);
        schedule(index + this.#lookahead);
        const plaintext = await this.#decryptChunk({
          manifest: input.manifest,
          chunk,
          ciphertext: loaded.bytes,
          key: input.key,
          prefix: input.prefix,
        });
        try {
          yield plaintext;
        } finally {
          zeroize(plaintext);
        }
      }
    } finally {
      for (const task of pending.values()) {
        const loaded = await task.catch(() => undefined);
        if (loaded) this.#cache.unpin(loaded.cacheKey);
      }
    }
  }

  async #decryptChunk(input: {
    manifest: EncryptedAssetPrivateManifest;
    chunk: EncryptedAssetPrivateManifest["chunks"][number];
    ciphertext: Uint8Array;
    key: CryptoKey;
    prefix: Uint8Array;
  }): Promise<Uint8Array> {
    const derivedIv = deriveAssetChunkNonce(Array.from(input.prefix), input.chunk.chunkIndex);
    if (!equalBytes(derivedIv, input.chunk.iv)) throw new Error("ASSET_CHUNK_NONCE_MISMATCH");
    return this.#provider.decryptAesGcm({
      key: input.key,
      iv: Uint8Array.from(derivedIv),
      additionalData: canonicalEncryptedAssetChunkAad({
        protocolVersion: 1,
        projectId: input.manifest.projectId,
        assetId: input.manifest.assetId,
        revision: input.manifest.revision,
        keyId: input.manifest.keyId,
        chunkIndex: input.chunk.chunkIndex,
        totalChunkCount: input.manifest.chunks.length,
        plaintextChunkLength: input.chunk.plaintextChunkLength,
      }),
      ciphertext: input.ciphertext,
    });
  }
}
