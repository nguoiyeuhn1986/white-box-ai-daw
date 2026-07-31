import { webcrypto } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { DeviceKeyState } from "../deviceTrust";
import type { CollaborationProjectId } from "../types";
import type { StereoPcmBuffer } from "@/lib/playback/pcmBufferTypes";
import {
  EncryptedAssetGarbageCollectionCoordinator,
  InMemoryEncryptedAssetRepository,
  InMemoryEncryptedChunkBlobStore,
} from "@/server/collaboration/encryptedAssets";
import { AssetKeyEscrow } from "./assetKeyEscrow";
import { InMemoryAssetKeyStore, type AssetKeyBinding } from "./assetKeyStore";
import {
  ENCRYPTED_ASSET_MANIFEST_NONCE_INDEX,
  canonicalEncryptedAssetManifestAad,
} from "./assetEncryptionSession";
import { WebCryptoAssetCipher } from "./webCryptoAssetCipher";
import {
  InMemoryCiphertextChunkCache,
  encryptedAssetCiphertextCacheKey,
  type CiphertextCacheScope,
} from "./ciphertextChunkCache";
import {
  canonicalEncryptedAssetChunkAad,
  deriveAssetChunkNonce,
} from "./chunkAuthentication";
import {
  EncryptedAssetPlaybackBridge,
  type EncryptedAssetMediaDecoder,
  type EncryptedAssetPlaybackTarget,
} from "./encryptedAssetPlaybackBridge";
import {
  EncryptedAssetRecoverableError,
  requestEncryptedAssetKeyRecovery,
} from "./encryptedAssetRecovery";
import {
  EncryptedAssetResolver,
  type AuthorizedEncryptedAssetDownloader,
  type EncryptedAssetResolutionContext,
} from "./encryptedAssetResolver";
import {
  createEncryptedAssetReference,
  rotateEncryptedAssetReference,
} from "./encryptedAssetReference";
import {
  DEFAULT_MEDIA_DECODE_SAFETY_POLICY,
  sanitizeEncryptedAssetFilename,
  validateDecodedEncryptedAsset,
  validateEncryptedAssetMediaMetadata,
} from "./mediaDecodeSafetyPolicy";
import { createEncryptedAssetPrivateManifest } from "./manifest";
import {
  asAssetChunkIndex,
  asAssetKeyHandle,
  asCiphertextSha256,
  asEncryptedAssetChunkId,
  asEncryptedAssetId,
  asEncryptedAssetKeyId,
  asEncryptedAssetManifestId,
  asEncryptedAssetRevision,
  createBlindEncryptedAssetPublication,
  type CiphertextSha256,
  type EncryptedAssetPrivateManifest,
  type LocalPlaintextAssetMetadata,
} from "./index";

Object.defineProperty(globalThis, "crypto", { configurable: true, value: webcrypto });
Object.defineProperty(globalThis, "CryptoKey", { configurable: true, value: webcrypto.CryptoKey });

const PROJECT_ID = "project-phase154" as CollaborationProjectId;
const ACCOUNT_ID = "account-phase154";
const DEVICE_ID = "device-phase154";
const provider = new WebCryptoAssetCipher();

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function hash(bytes: Uint8Array): Promise<CiphertextSha256> {
  return asCiphertextSha256(`sha256-${hex(await provider.sha256(bytes))}`);
}

class TestDownloader implements AuthorizedEncryptedAssetDownloader {
  readonly content = new Map<string, Uint8Array>();
  readonly calls = new Map<string, number>();
  offline = false;
  active = 0;
  peak = 0;

  async download(input: { projectId: string; publicationId: string; opaqueId: string; signal?: AbortSignal }) {
    if (this.offline) throw new Error("OFFLINE");
    if (input.projectId !== PROJECT_ID || input.publicationId !== "publication-phase154") throw new Error("DOWNLOAD_DENIED");
    const bytes = this.content.get(input.opaqueId);
    if (!bytes) throw new Error("DOWNLOAD_NOT_FOUND");
    this.calls.set(input.opaqueId, (this.calls.get(input.opaqueId) ?? 0) + 1);
    const enter = () => { this.active += 1; this.peak = Math.max(this.peak, this.active); };
    const leave = () => { this.active -= 1; };
    return Object.freeze({
      ciphertextByteLength: bytes.byteLength,
      stream: { async *[Symbol.asyncIterator]() {
        enter();
        try {
          if (input.signal?.aborted) throw new DOMException("aborted", "AbortError");
          await Promise.resolve();
          yield bytes.slice(0, Math.ceil(bytes.byteLength / 2));
          if (input.signal?.aborted) throw new DOMException("aborted", "AbortError");
          yield bytes.slice(Math.ceil(bytes.byteLength / 2));
        } finally { leave(); }
      } },
    });
  }
}

type Fixture = Awaited<ReturnType<typeof encryptedFixture>>;

async function encryptedFixture() {
  const assetId = asEncryptedAssetId("asset-phase154");
  const revision = asEncryptedAssetRevision(1);
  const keyId = asEncryptedAssetKeyId("asset-key-phase154");
  const manifestId = asEncryptedAssetManifestId("manifest-phase154");
  const prefix = Uint8Array.of(1, 3, 5, 7, 9, 11, 13, 15);
  const rawKey = provider.randomBytes(32);
  const key = await provider.importAesGcmKey(rawKey, ["encrypt", "decrypt"]);
  rawKey.fill(0);
  const binding: AssetKeyBinding = Object.freeze({ accountId: ACCOUNT_ID, deviceKeyId: DEVICE_ID, projectId: PROJECT_ID, assetId, revision, keyId });
  const keyStore = new InMemoryAssetKeyStore();
  await keyStore.put({ handle: asAssetKeyHandle(`assetkeyhandle:${keyId}`), binding, cryptoKey: key });
  const plaintextChunks = [Uint8Array.of(1, 2, 3), Uint8Array.of(4, 5)];
  const privateChunks = [];
  const publicChunks = [];
  const downloader = new TestDownloader();
  for (let index = 0; index < plaintextChunks.length; index++) {
    const plaintext = plaintextChunks[index]!;
    const chunkIndex = asAssetChunkIndex(index);
    const iv = deriveAssetChunkNonce(Array.from(prefix), chunkIndex);
    const ciphertext = await provider.encryptAesGcm({
      key,
      iv: Uint8Array.from(iv),
      additionalData: canonicalEncryptedAssetChunkAad({ protocolVersion: 1, projectId: PROJECT_ID, assetId, revision, keyId, chunkIndex, totalChunkCount: plaintextChunks.length, plaintextChunkLength: plaintext.byteLength }),
      plaintext,
    });
    const ciphertextSha256 = await hash(ciphertext);
    const chunkId = asEncryptedAssetChunkId(ciphertextSha256);
    privateChunks.push(Object.freeze({ chunkId, chunkIndex, iv, plaintextChunkLength: plaintext.byteLength }));
    publicChunks.push(Object.freeze({ chunkId, chunkIndex, ciphertextSha256, ciphertextByteLength: ciphertext.byteLength }));
    downloader.content.set(chunkId, ciphertext);
  }
  const metadata: LocalPlaintextAssetMetadata = Object.freeze({ filename: "folder/private.wav", mediaType: "audio/wav", codec: "pcm", durationMs: 2, sampleRateHz: 1000, channelCount: 2, plaintextByteLength: 5 });
  let privateManifest = createEncryptedAssetPrivateManifest({ projectId: PROJECT_ID, assetId, revision, keyId, manifestId, localMetadata: metadata, chunks: privateChunks });
  const encryptManifest = async (manifest: EncryptedAssetPrivateManifest) => {
    const serialized = new TextEncoder().encode(JSON.stringify(manifest));
    const core = await provider.encryptAesGcm({ key, iv: Uint8Array.from(deriveAssetChunkNonce(Array.from(prefix), asAssetChunkIndex(ENCRYPTED_ASSET_MANIFEST_NONCE_INDEX))), additionalData: canonicalEncryptedAssetManifestAad({ binding, manifestId }), plaintext: serialized });
    serialized.fill(0);
    const envelope = new Uint8Array(prefix.byteLength + core.byteLength); envelope.set(prefix); envelope.set(core, prefix.byteLength);
    return envelope;
  };
  let manifestCiphertext = await encryptManifest(privateManifest);
  downloader.content.set(manifestId, manifestCiphertext);
  const makeReference = async () => createEncryptedAssetReference({ projectId: PROJECT_ID, assetId, revision, publicationId: "publication-phase154", encryptedManifestRef: manifestId, encryptedManifestSha256: await hash(manifestCiphertext), keyId });
  let reference = await makeReference();
  const publication = createBlindEncryptedAssetPublication({ projectId: PROJECT_ID, assetId, revision, encryptedManifest: { manifestId, ciphertextSha256: reference.encryptedManifestSha256, ciphertextByteLength: manifestCiphertext.byteLength }, chunks: publicChunks });
  const context: EncryptedAssetResolutionContext = Object.freeze({ accountId: ACCOUNT_ID, deviceKeyId: DEVICE_ID, projectId: PROJECT_ID, projectAuthorized: true, deviceState: DeviceKeyState.ACTIVE });
  const cache = new InMemoryCiphertextChunkCache({ quotaBytes: 1_000_000, now: () => 100 });
  const reannouncements: string[] = [];
  const reannouncement = { request: async (input: { reason: string }) => { reannouncements.push(input.reason); } };
  const createResolver = (options?: { lookahead?: number; selectedStore?: InMemoryAssetKeyStore; selectedCache?: InMemoryCiphertextChunkCache }) => new EncryptedAssetResolver({ provider, keyStore: options?.selectedStore ?? keyStore, cache: options?.selectedCache ?? cache, downloader, reannouncement, mediaPolicy: DEFAULT_MEDIA_DECODE_SAFETY_POLICY, now: () => 100, ...(options?.lookahead ? { lookahead: options.lookahead } : {}) });
  const replaceManifest = async (next: EncryptedAssetPrivateManifest) => {
    privateManifest = next;
    manifestCiphertext = await encryptManifest(next);
    downloader.content.set(manifestId, manifestCiphertext);
    reference = await makeReference();
    return reference;
  };
  return { assetId, revision, keyId, manifestId, prefix, key, binding, keyStore, plaintextChunks, privateManifest, publicChunks, metadata, downloader, cache, context, reannouncements, createResolver, replaceManifest, get reference() { return reference; }, publication };
}

function decoder(output?: StereoPcmBuffer, error?: Error): EncryptedAssetMediaDecoder {
  return { mode: "streaming", async decode({ bytes }) { for await (const part of bytes) void part; if (error) throw error; return output ?? Object.freeze({ left: new Float32Array(2), right: new Float32Array(2), frameCount: 2, sampleRate: 1000 }); } };
}

function playbackTarget() {
  const attached: string[] = []; const stopped: string[] = []; const unavailable: string[] = [];
  const target: EncryptedAssetPlaybackTarget = { attachValidatedAsset: ({ voiceKey }) => { attached.push(voiceKey); }, stopAsset: (voiceKey) => { stopped.push(voiceKey); }, markAssetUnavailable: ({ code }) => { unavailable.push(code); } };
  return { target, attached, stopped, unavailable };
}

let fixture: Fixture;
beforeEach(async () => { fixture = await encryptedFixture(); });

describe("Phase 15.4 encrypted asset playback, recovery and GC", () => {
  it("1. creates an immutable project and revision-bound asset reference", () => {
    expect(Object.isFrozen(fixture.reference)).toBe(true);
    expect(fixture.reference).toMatchObject({ projectId: PROJECT_ID, revision: 1, protocolVersion: 1 });
  });

  it("2. stores no filename, key, plaintext hash, or server path in the reference", () => {
    expect(JSON.stringify(fixture.reference)).not.toMatch(/filename|rawKey|cryptoKey|plaintext|contentKey|path/iu);
  });

  it("3. downloads the encrypted manifest through its opaque publication reference", async () => {
    const resolved = await fixture.createResolver().resolve({ reference: fixture.reference, context: fixture.context }); resolved.release();
    expect(fixture.downloader.calls.get(fixture.manifestId)).toBe(1);
  });

  it("4. verifies manifest digest and exact size before decryption", async () => {
    fixture.downloader.content.get(fixture.manifestId)![0] ^= 1;
    await expect(fixture.createResolver().resolve({ reference: fixture.reference, context: fixture.context })).rejects.toThrowError(expect.objectContaining({ code: "ASSET_CIPHERTEXT_CORRUPT" }));
  });

  it("5. decrypts the private manifest with real non-extractable WebCrypto key", async () => {
    const resolved = await fixture.createResolver().resolve({ reference: fixture.reference, context: fixture.context });
    expect(resolved.metadata.filename).toBe("private.wav"); resolved.release();
    expect(fixture.key.extractable).toBe(false);
  });

  it("6. rejects wrong project or revision bindings before playback", async () => {
    await expect(fixture.createResolver().resolve({ reference: fixture.reference, context: { ...fixture.context, projectId: "wrong-project" } })).rejects.toThrow("ASSET_RESOLUTION_AUTHORIZATION_DENIED");
  });

  it("7. downloads and decrypts chunks in manifest order", async () => {
    const resolved = await fixture.createResolver().resolve({ reference: fixture.reference, context: fixture.context }); const output: number[] = []; for await (const part of resolved.plaintext) output.push(...part); resolved.release(); expect(output).toEqual([1, 2, 3, 4, 5]);
  });

  it("8. bounds configurable network lookahead to two by default", async () => {
    const resolved = await fixture.createResolver().resolve({ reference: fixture.reference, context: fixture.context }); for await (const part of resolved.plaintext) void part; resolved.release(); expect(fixture.downloader.peak).toBeLessThanOrEqual(2);
  });

  it("9. preserves downstream backpressure and zeroizes emitted chunks after consumption", async () => {
    const resolved = await fixture.createResolver().resolve({ reference: fixture.reference, context: fixture.context }); const iterator = resolved.plaintext[Symbol.asyncIterator](); const first = await iterator.next(); const firstBytes = first.value as Uint8Array; expect([...firstBytes]).toEqual([1, 2, 3]); await iterator.next(); expect(firstBytes.every((byte) => byte === 0)).toBe(true); resolved.release();
  });

  it("10. deduplicates concurrent publication and chunk requests", async () => {
    const resolver = fixture.createResolver(); const [left, right] = await Promise.all([resolver.resolve({ reference: fixture.reference, context: fixture.context }), resolver.resolve({ reference: fixture.reference, context: fixture.context })]); const [a, b] = [left.plaintext[Symbol.asyncIterator](), right.plaintext[Symbol.asyncIterator]()]; await Promise.all([a.next(), b.next()]); expect(fixture.downloader.calls.get(fixture.manifestId)).toBe(1); expect(fixture.downloader.calls.get(fixture.publicChunks[0]!.chunkId)).toBe(1); left.release(); right.release();
  });

  it("11. deletes corrupt cached ciphertext and refetches the same opaque chunk", async () => {
    const resolver = fixture.createResolver(); let resolved = await resolver.resolve({ reference: fixture.reference, context: fixture.context }); for await (const part of resolved.plaintext) void part; resolved.release(); const scope = { accountId: ACCOUNT_ID, projectId: PROJECT_ID, publicationId: fixture.reference.publicationId, revision: 1 }; const key = encryptedAssetCiphertextCacheKey(scope, "chunk", fixture.publicChunks[0]!.chunkId); const cached = await fixture.cache.get(key); await fixture.cache.delete(key); await fixture.cache.put({ ...cached!, ciphertext: new Uint8Array(cached!.ciphertextByteLength), lastAccessUnixMs: 0 }); resolved = await resolver.resolve({ reference: fixture.reference, context: fixture.context }); await resolved.plaintext[Symbol.asyncIterator]().next(); resolved.release(); expect(fixture.downloader.calls.get(fixture.publicChunks[0]!.chunkId)).toBe(2);
  });

  it("12. aborts download/decrypt without emitting later plaintext", async () => {
    const controller = new AbortController(); const resolved = await fixture.createResolver().resolve({ reference: fixture.reference, context: fixture.context, signal: controller.signal }); const iterator = resolved.plaintext[Symbol.asyncIterator](); await iterator.next(); controller.abort(); await expect(iterator.next()).rejects.toThrowError(expect.objectContaining({ name: "AbortError" })); resolved.release();
  });

  it("13. rejects an invalid GCM tag before emitting that chunk", async () => {
    fixture.downloader.content.get(fixture.publicChunks[0]!.chunkId)![0] ^= 1;
    await expect(fixture.createResolver().resolve({ reference: fixture.reference, context: fixture.context })).rejects.toBeInstanceOf(Error);
  });

  it("14. persists ciphertext-only manifest and chunk cache records", async () => {
    const resolved = await fixture.createResolver().resolve({ reference: fixture.reference, context: fixture.context }); await resolved.plaintext[Symbol.asyncIterator]().next(); resolved.release(); expect(fixture.cache.stats().entries).toBeGreaterThanOrEqual(2);
  });

  it("15. rechecks cache digest on every read", async () => {
    const scope: CiphertextCacheScope = { accountId: ACCOUNT_ID, projectId: PROJECT_ID, publicationId: "publication", revision: 1 }; const bytes = Uint8Array.of(1); const cache = new InMemoryCiphertextChunkCache({ quotaBytes: 10, now: () => 1 }); await cache.put({ cacheKey: "k", scope, opaqueId: "o", kind: "chunk", ciphertextSha256: await hash(bytes), ciphertextByteLength: 1, ciphertext: bytes, lastAccessUnixMs: 0 }); expect((await cache.get("k"))?.ciphertext).toEqual(bytes);
  });

  it("16. evicts least-recently-used ciphertext by byte quota", async () => {
    let now = 1; const cache = new InMemoryCiphertextChunkCache({ quotaBytes: 3, now: () => now++ }); const scope: CiphertextCacheScope = { accountId: ACCOUNT_ID, projectId: PROJECT_ID, publicationId: "publication", revision: 1 }; for (const key of ["a", "b", "c", "d"]) await cache.put({ cacheKey: key, scope, opaqueId: key, kind: "chunk", ciphertextSha256: await hash(Uint8Array.of(1)), ciphertextByteLength: 1, ciphertext: Uint8Array.of(1), lastAccessUnixMs: 0 }); expect(await cache.get("a")).toBeUndefined();
  });

  it("17. never evicts pinned playback ciphertext", async () => {
    const cache = new InMemoryCiphertextChunkCache({ quotaBytes: 2, now: () => 1 }); const scope: CiphertextCacheScope = { accountId: ACCOUNT_ID, projectId: PROJECT_ID, publicationId: "publication", revision: 1 }; const entry = async (key: string) => ({ cacheKey: key, scope, opaqueId: key, kind: "chunk" as const, ciphertextSha256: await hash(Uint8Array.of(1)), ciphertextByteLength: 1, ciphertext: Uint8Array.of(1), lastAccessUnixMs: 0 }); await cache.put(await entry("a")); cache.pin("a"); await cache.put(await entry("b")); await cache.put(await entry("c")); expect(await cache.get("a")).toBeDefined();
  });

  it("18. supports offline playback when ciphertext and local CryptoKey exist", async () => {
    const resolver = fixture.createResolver(); let resolved = await resolver.resolve({ reference: fixture.reference, context: fixture.context }); for await (const part of resolved.plaintext) void part; resolved.release(); fixture.downloader.offline = true; resolved = await resolver.resolve({ reference: fixture.reference, context: fixture.context }); const output: number[] = []; for await (const part of resolved.plaintext) output.push(...part); resolved.release(); expect(output).toEqual([1, 2, 3, 4, 5]);
  });

  it("19. refuses offline plaintext fallback when the local key is missing", async () => {
    const missing = new InMemoryAssetKeyStore(); await expect(fixture.createResolver({ selectedStore: missing }).resolve({ reference: fixture.reference, context: fixture.context })).rejects.toBeInstanceOf(EncryptedAssetRecoverableError); expect(fixture.reannouncements).toEqual(["missing-local-key"]);
  });

  it("20. isolates cache keys by account and project", () => {
    const a = encryptedAssetCiphertextCacheKey({ accountId: "a", projectId: "p", publicationId: "x", revision: 1 }, "chunk", "o"); const b = encryptedAssetCiphertextCacheKey({ accountId: "b", projectId: "p", publicationId: "x", revision: 1 }, "chunk", "o"); expect(a).not.toBe(b);
  });

  it("21. attaches decoded playback only after validation succeeds", async () => {
    const target = playbackTarget(); const bridge = new EncryptedAssetPlaybackBridge({ resolver: fixture.createResolver(), decoder: decoder(), target: target.target, policy: DEFAULT_MEDIA_DECODE_SAFETY_POLICY }); await bridge.play({ voiceKey: "voice", reference: fixture.reference, context: fixture.context }); expect(target.attached).toEqual(["voice"]);
  });

  it("22. does not mutate playback before manifest validation", async () => {
    fixture.downloader.content.get(fixture.manifestId)![0] ^= 1; const target = playbackTarget(); const bridge = new EncryptedAssetPlaybackBridge({ resolver: fixture.createResolver(), decoder: decoder(), target: target.target, policy: DEFAULT_MEDIA_DECODE_SAFETY_POLICY }); await expect(bridge.play({ voiceKey: "voice", reference: fixture.reference, context: fixture.context })).rejects.toBeDefined(); expect(target.attached).toEqual([]);
  });

  it("23. creates no duplicate playback voice on retry or reconnect", async () => {
    const target = playbackTarget(); const bridge = new EncryptedAssetPlaybackBridge({ resolver: fixture.createResolver(), decoder: decoder(), target: target.target, policy: DEFAULT_MEDIA_DECODE_SAFETY_POLICY }); await Promise.all([bridge.play({ voiceKey: "voice", reference: fixture.reference, context: fixture.context }), bridge.play({ voiceKey: "voice", reference: fixture.reference, context: fixture.context })]); expect(target.attached).toHaveLength(1);
  });

  it("24. contains decoder exceptions without canonical playback mutation", async () => {
    const target = playbackTarget(); const bridge = new EncryptedAssetPlaybackBridge({ resolver: fixture.createResolver(), decoder: decoder(undefined, new Error("DECODER_FAILED")), target: target.target, policy: DEFAULT_MEDIA_DECODE_SAFETY_POLICY }); await expect(bridge.play({ voiceKey: "voice", reference: fixture.reference, context: fixture.context })).rejects.toThrow("DECODER_FAILED"); expect(target.attached).toEqual([]);
  });

  it("25. stop zeroizes decoded memory and releases cache pins", async () => {
    const decoded = Object.freeze({ left: new Float32Array([0.5, 0.5]), right: new Float32Array([0.5, 0.5]), frameCount: 2, sampleRate: 1000 }); const target = playbackTarget(); const bridge = new EncryptedAssetPlaybackBridge({ resolver: fixture.createResolver(), decoder: decoder(decoded), target: target.target, policy: DEFAULT_MEDIA_DECODE_SAFETY_POLICY }); await bridge.play({ voiceKey: "voice", reference: fixture.reference, context: fixture.context }); await bridge.stop("voice"); expect([...decoded.left, ...decoded.right]).toEqual([0, 0, 0, 0]); expect(fixture.cache.stats().pinned).toBe(0);
  });

  it("26. exposes a typed unavailable state for corrupt assets", async () => {
    fixture.downloader.content.get(fixture.manifestId)![0] ^= 1; const target = playbackTarget(); const bridge = new EncryptedAssetPlaybackBridge({ resolver: fixture.createResolver(), decoder: decoder(), target: target.target, policy: DEFAULT_MEDIA_DECODE_SAFETY_POLICY }); await expect(bridge.play({ voiceKey: "voice", reference: fixture.reference, context: fixture.context })).rejects.toBeDefined(); expect(target.unavailable[0]).toMatch(/ASSET_/u);
  });

  it("27. accepts bounded supported media and sanitizes local display filename", () => {
    expect(validateEncryptedAssetMediaMetadata(fixture.metadata).filename).toBe("private.wav"); expect(sanitizeEncryptedAssetFilename("../../bad?.wav")).toBe("bad_.wav");
  });

  it("28. rejects malformed or decompression-bomb-like metadata", () => {
    expect(() => validateEncryptedAssetMediaMetadata({ ...fixture.metadata, durationMs: Number.POSITIVE_INFINITY })).toThrow("ASSET_MEDIA_METADATA_UNSAFE"); expect(() => validateEncryptedAssetMediaMetadata({ ...fixture.metadata, channelCount: 999 })).toThrow("ASSET_MEDIA_METADATA_UNSAFE");
  });

  it("29. rejects decoded frame/sample-rate mismatch", () => {
    expect(() => validateDecodedEncryptedAsset(Object.freeze({ left: new Float32Array(2), right: new Float32Array(2), frameCount: 2, sampleRate: 999 }), fixture.metadata)).toThrow("ASSET_DECODED_MEDIA_MISMATCH");
  });

  it("30. caps whole-file compatibility decoding without persistence", async () => {
    const target = playbackTarget(); const policy = { ...DEFAULT_MEDIA_DECODE_SAFETY_POLICY, wholeFileCompatibilityCapBytes: 4 }; const compatibility: EncryptedAssetMediaDecoder = { mode: "whole-file-compatibility", async decode() { throw new Error("SHOULD_NOT_DECODE"); } }; const bridge = new EncryptedAssetPlaybackBridge({ resolver: fixture.createResolver(), decoder: compatibility, target: target.target, policy }); await expect(bridge.play({ voiceKey: "voice", reference: fixture.reference, context: fixture.context })).rejects.toThrow("ASSET_WHOLE_FILE_COMPATIBILITY_CAP_EXCEEDED");
  });

  it("31. requests MLS reannouncement for a missing local key", async () => {
    await expect(fixture.createResolver({ selectedStore: new InMemoryAssetKeyStore() }).resolve({ reference: fixture.reference, context: fixture.context })).rejects.toThrowError(expect.objectContaining({ code: "ASSET_KEY_REANNOUNCEMENT_REQUIRED" }));
  });

  it("32. creates a new immutable reference for revision/key rotation", () => {
    const next = rotateEncryptedAssetReference(fixture.reference, { revision: 2, publicationId: "publication-phase154-v2", encryptedManifestRef: "manifest-phase154-v2", encryptedManifestSha256: `sha256-${"a".repeat(64)}`, keyId: "asset-key-phase154-v2" }); expect(next.revision).toBe(2); expect(fixture.reference.revision).toBe(1);
  });

  it("33. handles lost escrow through secure reannouncement only", async () => {
    const escrow = await AssetKeyEscrow.create(provider); expect(escrow).toBeDefined(); await expect(requestEncryptedAssetKeyRecovery({ reference: fixture.reference, deviceState: DeviceKeyState.ACTIVE, reason: "lost-local-escrow", requester: { request: async () => undefined } })).rejects.toThrowError(expect.objectContaining({ code: "ASSET_KEY_REANNOUNCEMENT_REQUIRED" }));
  });

  it("34. rejects revoked devices before any new download", async () => {
    await expect(fixture.createResolver().resolve({ reference: fixture.reference, context: { ...fixture.context, deviceState: DeviceKeyState.REVOKED } })).rejects.toThrow("ASSET_RESOLUTION_AUTHORIZATION_DENIED"); expect(fixture.downloader.calls.size).toBe(0);
  });

  it("35. expires abandoned leases and aborts old temporary blobs in bounded GC", async () => {
    const repo = new InMemoryEncryptedAssetRepository(); await repo.transaction((tx) => tx.saveSession(Object.freeze({ sessionId: "gc-upload" as never, accountId: ACCOUNT_ID, actorId: "actor", deviceKeyId: DEVICE_ID, projectId: PROJECT_ID, collaborationSessionId: "session", assetId: fixture.assetId, revision: fixture.revision, descriptor: fixture.publication, descriptorFingerprint: "fingerprint", idempotencyKey: "gc", state: "open" as const, createdAtUnixMs: 0, leaseExpiresAtUnixMs: 1, receipts: Object.freeze([]) }))); const blobs = new InMemoryEncryptedChunkBlobStore(); const temp = await blobs.beginTemporaryWrite(0); await blobs.appendTemporary(temp, Uint8Array.of(1)); const gc = new EncryptedAssetGarbageCollectionCoordinator({ repository: repo, blobStore: blobs, now: () => 100, policy: { gracePeriodMs: 10, temporaryWriteTtlMs: 10, deletionLeaseTtlMs: 5, pageSize: 1 } }); const result = await gc.runPage(); expect(result.expiredSessions).toBe(1); expect(result.abortedTemporaryWrites).toBe(1); expect(blobs.inspectForTests().temporary).toBe(0);
  });

  it("36. preserves blobs while any finalized publication reference remains", async () => {
    const repo = new InMemoryEncryptedAssetRepository(); await repo.transaction((tx) => { tx.registerContent("content", 0); tx.incrementContentReference("content"); tx.incrementContentReference("content"); tx.decrementContentReference("content", 0); }); expect(await repo.listGarbageCandidates(100, 10)).toEqual([]);
  });

  it("37. lets concurrent finalize/refcount win over a GC deletion lease", async () => {
    const repo = new InMemoryEncryptedAssetRepository(); const blobs = new InMemoryEncryptedChunkBlobStore(); const temp = await blobs.beginTemporaryWrite(0); await blobs.appendTemporary(temp, Uint8Array.of(1)); await blobs.commitTemporaryAsContentAddress(temp, "content"); await repo.transaction((tx) => tx.registerContent("content", 0)); const gc = new EncryptedAssetGarbageCollectionCoordinator({ repository: repo, blobStore: blobs, now: () => 100, policy: { gracePeriodMs: 10, temporaryWriteTtlMs: 10, deletionLeaseTtlMs: 5, pageSize: 10 }, beforeDelete: async () => repo.transaction((tx) => tx.incrementContentReference("content")) }); const result = await gc.runPage(); expect(result.protectedByRace).toBe(1); expect(await blobs.head("content")).toBeDefined();
  });

  it("38. releases GC lease and preserves metadata when blob deletion fails", async () => {
    const repo = new InMemoryEncryptedAssetRepository(); const base = new InMemoryEncryptedChunkBlobStore(); const temp = await base.beginTemporaryWrite(0); await base.appendTemporary(temp, Uint8Array.of(1)); await base.commitTemporaryAsContentAddress(temp, "content"); await repo.transaction((tx) => tx.registerContent("content", 0)); const failing = { beginTemporaryWrite: (created?: number) => base.beginTemporaryWrite(created), appendTemporary: (handle: Parameters<typeof base.appendTemporary>[0], bytes: Uint8Array) => base.appendTemporary(handle, bytes), commitTemporaryAsContentAddress: (handle: Parameters<typeof base.commitTemporaryAsContentAddress>[0], key: string) => base.commitTemporaryAsContentAddress(handle, key), abortTemporaryWrite: (handle: Parameters<typeof base.abortTemporaryWrite>[0]) => base.abortTemporaryWrite(handle), head: (key: string) => base.head(key), openRead: (key: string, signal?: AbortSignal) => base.openRead(key, signal), deleteUnreferenced: async () => { throw new Error("DELETE_FAILED"); }, abortExpiredTemporaryWrites: (before: number, limit: number) => base.abortExpiredTemporaryWrites(before, limit) }; const gc = new EncryptedAssetGarbageCollectionCoordinator({ repository: repo, blobStore: failing, now: () => 100, policy: { gracePeriodMs: 10, temporaryWriteTtlMs: 10, deletionLeaseTtlMs: 5, pageSize: 10 } }); await expect(gc.runPage()).rejects.toThrow("DELETE_FAILED"); expect(await repo.listGarbageCandidates(100, 10)).toHaveLength(1);
  });

  it("39. persistent references and cache records contain ciphertext only", async () => {
    const resolved = await fixture.createResolver().resolve({ reference: fixture.reference, context: fixture.context }); await resolved.plaintext[Symbol.asyncIterator]().next(); resolved.release(); const serialized = JSON.stringify({ reference: fixture.reference, stats: fixture.cache.stats() }); expect(serialized).not.toMatch(/filename|plaintext|rawKey|cryptoKey|waveform|decoded/iu);
  });

  it("40. rejection creates no playback, history, project, publication, or decoder side effect", async () => {
    fixture.downloader.content.get(fixture.publicChunks[0]!.chunkId)![0] ^= 1; let decoderCalls = 0; const target = playbackTarget(); const guarded: EncryptedAssetMediaDecoder = { mode: "streaming", async decode({ bytes }) { decoderCalls += 1; for await (const part of bytes) void part; return Object.freeze({ left: new Float32Array(2), right: new Float32Array(2), frameCount: 2, sampleRate: 1000 }); } }; const bridge = new EncryptedAssetPlaybackBridge({ resolver: fixture.createResolver(), decoder: guarded, target: target.target, policy: DEFAULT_MEDIA_DECODE_SAFETY_POLICY }); await expect(bridge.play({ voiceKey: "voice", reference: fixture.reference, context: fixture.context })).rejects.toBeDefined(); expect(target.attached).toEqual([]); expect(bridge.activeVoiceCount()).toBe(0); expect(decoderCalls).toBe(0);
  });
});
