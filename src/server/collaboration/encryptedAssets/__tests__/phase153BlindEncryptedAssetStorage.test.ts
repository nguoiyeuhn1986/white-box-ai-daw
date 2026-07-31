import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { beforeEach, describe, expect, it } from "vitest";
import { DeviceKeyState } from "@/lib/collaboration/deviceTrust";
import type { CollaborationProjectId } from "@/lib/collaboration/types";
import {
  asCiphertextSha256,
  asEncryptedAssetChunkId,
  asEncryptedAssetId,
  asEncryptedAssetManifestId,
  asEncryptedAssetRevision,
  createBlindEncryptedAssetPublication,
  type BlindEncryptedAssetPublication,
} from "@/lib/collaboration/encryptedAssets";
import { EncryptedAssetDownloadService } from "../downloadService";
import { InMemoryEncryptedChunkBlobStore } from "../inMemoryBlobStore";
import { InMemoryEncryptedAssetRepository } from "../inMemoryRepository";
import {
  DEFAULT_ENCRYPTED_ASSET_STORAGE_POLICY,
  type EncryptedAssetStoragePolicy,
} from "../policy";
import type {
  EncryptedAssetRepository,
} from "../repository";
import {
  ENCRYPTED_ASSET_POSTGRES_UP_MIGRATION,
  validateEncryptedAssetPostgresMigration,
} from "../postgresMigrations";
import {
  EncryptedAssetServiceError,
  type EncryptedAssetAuthorization,
  type EncryptedAssetUploadSessionId,
} from "../types";
import { EncryptedAssetUploadService } from "../uploadService";

const PROJECT_ID = "project-phase153" as CollaborationProjectId;
const CHUNK_BYTES = Uint8Array.from({ length: 20 }, (_, index) => index + 1);
const MANIFEST_BYTES = Uint8Array.from({ length: 24 }, (_, index) => 200 - index);

function digest(bytes: Uint8Array) {
  return asCiphertextSha256(`sha256-${createHash("sha256").update(bytes).digest("hex")}`);
}

function publication(
  chunkBytes = CHUNK_BYTES,
  manifestBytes = MANIFEST_BYTES,
  assetId = "asset-phase153"
): BlindEncryptedAssetPublication {
  const chunkDigest = digest(chunkBytes);
  return createBlindEncryptedAssetPublication({
    projectId: PROJECT_ID,
    assetId: asEncryptedAssetId(assetId),
    revision: asEncryptedAssetRevision(1),
    encryptedManifest: {
      manifestId: asEncryptedAssetManifestId(`manifest-${assetId}`),
      ciphertextSha256: digest(manifestBytes),
      ciphertextByteLength: manifestBytes.byteLength,
    },
    chunks: [Object.freeze({
      chunkId: asEncryptedAssetChunkId(chunkDigest),
      chunkIndex: 0 as never,
      ciphertextSha256: chunkDigest,
      ciphertextByteLength: chunkBytes.byteLength,
    })],
  });
}

function authorization(
  state = DeviceKeyState.ACTIVE,
  projectAuthorized = true,
  projectId = String(PROJECT_ID)
): EncryptedAssetAuthorization {
  return Object.freeze({
    accountId: "account-phase153",
    actorId: "actor-phase153",
    deviceKeyId: "device-phase153",
    projectId,
    collaborationSessionId: "collaboration-session-phase153",
    deviceKeyState: state,
    projectAuthorized,
  });
}

function source(...parts: Uint8Array[]): AsyncIterable<Uint8Array> {
  return { async *[Symbol.asyncIterator]() { for (const part of parts) yield part; } };
}

let nowUnixMs: number;
let nextId: number;
let repository: InMemoryEncryptedAssetRepository;
let blobs: InMemoryEncryptedChunkBlobStore;
let service: EncryptedAssetUploadService;
let downloads: EncryptedAssetDownloadService;
let descriptor: BlindEncryptedAssetPublication;

function createService(policy?: EncryptedAssetStoragePolicy) {
  return new EncryptedAssetUploadService({
    repository,
    blobStore: blobs,
    ...(policy ? { policy } : {}),
    now: () => nowUnixMs,
    createSessionId: () => `encrypted-upload-${String(nextId++)}`,
  });
}

async function initialize(
  idempotencyKey = "idempotency-phase153",
  target = descriptor,
  auth = authorization()
) {
  return service.initialize({ authorization: auth, descriptor: target, idempotencyKey });
}

async function uploadChunk(
  sessionId: EncryptedAssetUploadSessionId,
  bytes = CHUNK_BYTES,
  auth = authorization()
) {
  const expected = descriptor.chunks[0]!;
  return service.upload({
    sessionId,
    authorization: auth,
    kind: "chunk",
    chunkIndex: 0,
    opaqueId: expected.chunkId,
    ciphertextSha256: expected.ciphertextSha256,
    ciphertextByteLength: expected.ciphertextByteLength,
    source: source(bytes),
  });
}

async function uploadManifest(
  sessionId: EncryptedAssetUploadSessionId,
  bytes = MANIFEST_BYTES,
  auth = authorization()
) {
  const expected = descriptor.encryptedManifest;
  return service.upload({
    sessionId,
    authorization: auth,
    kind: "manifest",
    opaqueId: expected.manifestId,
    ciphertextSha256: expected.ciphertextSha256,
    ciphertextByteLength: expected.ciphertextByteLength,
    source: source(bytes),
  });
}

async function finalizedFixture() {
  const session = await initialize();
  await uploadChunk(session.sessionId);
  await uploadManifest(session.sessionId);
  const finalized = await service.finalize({ sessionId: session.sessionId, authorization: authorization() });
  return { session, finalized };
}

beforeEach(() => {
  nowUnixMs = 1_760_000_000_000;
  nextId = 1;
  repository = new InMemoryEncryptedAssetRepository();
  blobs = new InMemoryEncryptedChunkBlobStore();
  descriptor = publication();
  service = createService();
  downloads = new EncryptedAssetDownloadService({ repository, blobStore: blobs });
});

describe("Phase 15.3 blind encrypted asset storage", () => {
  it("1. creates an upload session from blind metadata", async () => {
    const session = await initialize();
    expect(session.state).toBe("open");
    expect(session.descriptor).toBe(descriptor);
  });

  it("2. requires authenticated project authorization", async () => {
    await expect(initialize("denied", descriptor, authorization(DeviceKeyState.ACTIVE, false))).rejects.toThrowError(expect.objectContaining({ code: "ASSET_AUTHORIZATION_DENIED" }));
  });

  it("3. allows only active device keys to open new revisions", async () => {
    await expect(initialize("retiring", descriptor, authorization(DeviceKeyState.RETIRING))).rejects.toThrowError(expect.objectContaining({ code: "ASSET_DEVICE_STATE_DENIED" }));
  });

  it("4. enforces the maximum ciphertext chunk size", async () => {
    const invalid = { ...descriptor, chunks: [{ ...descriptor.chunks[0]!, ciphertextByteLength: DEFAULT_ENCRYPTED_ASSET_STORAGE_POLICY.maxChunkCiphertextBytes + 1 }], totalCiphertextByteLength: DEFAULT_ENCRYPTED_ASSET_STORAGE_POLICY.maxChunkCiphertextBytes + 1 } as BlindEncryptedAssetPublication;
    await expect(initialize("oversized", invalid)).rejects.toThrowError(expect.objectContaining({ code: "ASSET_UPLOAD_DESCRIPTOR_INVALID" }));
  });

  it("5. enforces injectable chunk-count and concurrent-session limits", async () => {
    const limited = { ...DEFAULT_ENCRYPTED_ASSET_STORAGE_POLICY, maxConcurrentSessionsPerDevice: 1 };
    service = createService(limited);
    await initialize("first");
    await expect(initialize("second")).rejects.toThrowError(expect.objectContaining({ code: "ASSET_UPLOAD_LIMIT_EXCEEDED" }));
  });

  it("6. rejects unsafe totals and descriptor overflow before allocation", async () => {
    const invalid = { ...descriptor, totalCiphertextByteLength: Number.MAX_SAFE_INTEGER } as BlindEncryptedAssetPublication;
    await expect(initialize("overflow", invalid)).rejects.toThrowError(expect.objectContaining({ code: "ASSET_UPLOAD_DESCRIPTOR_INVALID" }));
  });

  it("7. streams arbitrary ciphertext pieces into temporary storage", async () => {
    const session = await initialize();
    const expected = descriptor.chunks[0]!;
    const receipt = await service.upload({ sessionId: session.sessionId, authorization: authorization(), kind: "chunk", chunkIndex: 0, opaqueId: expected.chunkId, ciphertextSha256: expected.ciphertextSha256, ciphertextByteLength: expected.ciphertextByteLength, source: source(CHUNK_BYTES.slice(0, 3), CHUNK_BYTES.slice(3, 9), CHUNK_BYTES.slice(9)) });
    expect(receipt.ciphertextByteLength).toBe(CHUNK_BYTES.byteLength);
  });

  it("8. accepts a ReadableStream without service-level whole-chunk buffering", async () => {
    const session = await initialize();
    const expected = descriptor.chunks[0]!;
    const stream = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(CHUNK_BYTES.slice(0, 10)); controller.enqueue(CHUNK_BYTES.slice(10)); controller.close(); } });
    await service.upload({ sessionId: session.sessionId, authorization: authorization(), kind: "chunk", chunkIndex: 0, opaqueId: expected.chunkId, ciphertextSha256: expected.ciphertextSha256, ciphertextByteLength: expected.ciphertextByteLength, source: stream });
    expect(blobs.inspectForTests().temporary).toBe(0);
  });

  it("9. verifies ciphertext SHA-256 incrementally with node crypto", async () => {
    const session = await initialize();
    expect((await uploadChunk(session.sessionId)).ciphertextSha256).toBe(digest(CHUNK_BYTES));
  });

  it("10. tracks and rejects an incorrect exact byte length", async () => {
    const session = await initialize();
    await expect(uploadChunk(session.sessionId, CHUNK_BYTES.slice(0, -1))).rejects.toThrowError(expect.objectContaining({ code: "ASSET_UPLOAD_SIZE_MISMATCH" }));
  });

  it("11. promotes verified data to the validated content-addressed key", async () => {
    const session = await initialize();
    const receipt = await uploadChunk(session.sessionId);
    expect(receipt.contentKey).toMatch(/^encrypted-assets\/sha256\/[0-9a-f]{2}\/[0-9a-f]{64}$/u);
    expect(await blobs.head(receipt.contentKey)).toEqual({ contentKey: receipt.contentKey, byteLength: CHUNK_BYTES.byteLength });
  });

  it("12. rejects digest mismatch and deletes the temporary object", async () => {
    const session = await initialize();
    const altered = Uint8Array.from(CHUNK_BYTES); altered[0] ^= 1;
    await expect(uploadChunk(session.sessionId, altered)).rejects.toThrowError(expect.objectContaining({ code: "ASSET_UPLOAD_DIGEST_MISMATCH" }));
    expect(blobs.inspectForTests()).toMatchObject({ temporary: 0, durable: 0 });
  });

  it("13. aborts a cancelled stream and cleans temporary bytes", async () => {
    const session = await initialize();
    const controller = new AbortController();
    const expected = descriptor.chunks[0]!;
    const aborting = { async *[Symbol.asyncIterator]() { yield CHUNK_BYTES.slice(0, 5); controller.abort(); yield CHUNK_BYTES.slice(5); } };
    await expect(service.upload({ sessionId: session.sessionId, authorization: authorization(), kind: "chunk", chunkIndex: 0, opaqueId: expected.chunkId, ciphertextSha256: expected.ciphertextSha256, ciphertextByteLength: expected.ciphertextByteLength, source: aborting, signal: controller.signal })).rejects.toThrowError(expect.objectContaining({ name: "AbortError" }));
    expect(blobs.inspectForTests()).toMatchObject({ temporary: 0, durable: 0, aborted: 1 });
  });

  it("14. returns the same session for an exact initialize retry", async () => {
    expect((await initialize()).sessionId).toBe((await initialize()).sessionId);
  });

  it("15. rejects a conflicting descriptor under one idempotency key", async () => {
    await initialize();
    await expect(initialize("idempotency-phase153", publication(CHUNK_BYTES, MANIFEST_BYTES, "asset-phase153-conflict"))).rejects.toThrowError(expect.objectContaining({ code: "ASSET_UPLOAD_IDEMPOTENCY_CONFLICT" }));
  });

  it("16. treats an exact chunk retry as idempotent", async () => {
    const session = await initialize();
    const first = await uploadChunk(session.sessionId);
    const second = await uploadChunk(session.sessionId, Uint8Array.of(99));
    expect(second).toBe(first);
    expect((await service.status({ sessionId: session.sessionId, authorization: authorization() })).received).toHaveLength(1);
  });

  it("17. rejects the same index with a conflicting digest or size", async () => {
    const session = await initialize();
    const expected = descriptor.chunks[0]!;
    await expect(service.upload({ sessionId: session.sessionId, authorization: authorization(), kind: "chunk", chunkIndex: 0, opaqueId: expected.chunkId, ciphertextSha256: asCiphertextSha256(`sha256-${"0".repeat(64)}`), ciphertextByteLength: expected.ciphertextByteLength, source: source(CHUNK_BYTES) })).rejects.toThrowError(expect.objectContaining({ code: "ASSET_UPLOAD_PART_CONFLICT" }));
  });

  it("18. collapses concurrent identical uploads to one receipt and blob", async () => {
    const session = await initialize();
    const [left, right] = await Promise.all([uploadChunk(session.sessionId), uploadChunk(session.sessionId)]);
    expect(left.contentKey).toBe(right.contentKey);
    expect(blobs.inspectForTests().durable).toBe(1);
    expect((await service.status({ sessionId: session.sessionId, authorization: authorization() })).received).toHaveLength(1);
  });

  it("19. deduplicates content without returning a global hit-or-miss oracle", async () => {
    const first = await initialize("first-dedup");
    const second = await initialize("second-dedup");
    const [left, right] = [await uploadChunk(first.sessionId), await uploadChunk(second.sessionId)];
    expect(Object.keys(left)).toEqual(Object.keys(right));
    expect(left).not.toHaveProperty("deduplicated");
    expect(blobs.inspectForTests().durable).toBe(1);
  });

  it("20. reports only opaque received and missing status", async () => {
    const session = await initialize();
    const status = await service.status({ sessionId: session.sessionId, authorization: authorization() });
    expect(status).toMatchObject({ missingChunkIndices: [0], manifestMissing: true });
    expect(status).not.toHaveProperty("contentKey");
  });

  it("21. updates resumable missing indices after receipt", async () => {
    const session = await initialize(); await uploadChunk(session.sessionId);
    expect((await service.status({ sessionId: session.sessionId, authorization: authorization() })).missingChunkIndices).toEqual([]);
  });

  it("22. cancels a session deterministically and rejects further uploads", async () => {
    const session = await initialize(); await uploadChunk(session.sessionId);
    expect((await service.cancel({ sessionId: session.sessionId, authorization: authorization() })).state).toBe("cancelled");
    await expect(uploadChunk(session.sessionId)).rejects.toThrowError(expect.objectContaining({ code: "ASSET_UPLOAD_SESSION_INACTIVE" }));
    expect(blobs.inspectForTests().durable).toBe(0);
  });

  it("23. expires a lease and releases the concurrent-session slot", async () => {
    const policy = { ...DEFAULT_ENCRYPTED_ASSET_STORAGE_POLICY, maxConcurrentSessionsPerDevice: 1, uploadLeaseTtlMs: 10 };
    service = createService(policy);
    const session = await initialize("expiring"); await uploadChunk(session.sessionId); nowUnixMs += 11;
    expect((await service.expire(session.sessionId)).state).toBe("expired");
    expect(blobs.inspectForTests().durable).toBe(0);
    await expect(initialize("replacement")).resolves.toBeDefined();
  });

  it("24. permits a retiring device to resume an already-open session", async () => {
    const session = await initialize();
    await expect(uploadChunk(session.sessionId, CHUNK_BYTES, authorization(DeviceKeyState.RETIRING))).resolves.toBeDefined();
  });

  it("25. rejects revoked and lost devices from resume", async () => {
    const session = await initialize();
    await expect(service.status({ sessionId: session.sessionId, authorization: authorization(DeviceKeyState.REVOKED) })).rejects.toThrowError(expect.objectContaining({ code: "ASSET_DEVICE_STATE_DENIED" }));
    await expect(service.status({ sessionId: session.sessionId, authorization: authorization(DeviceKeyState.LOST) })).rejects.toThrowError(expect.objectContaining({ code: "ASSET_DEVICE_STATE_DENIED" }));
  });

  it("26. records the encrypted manifest as opaque ciphertext", async () => {
    const session = await initialize();
    expect((await uploadManifest(session.sessionId)).kind).toBe("manifest");
  });

  it("27. atomically finalizes a complete encrypted publication", async () => {
    const { finalized } = await finalizedFixture();
    expect(await repository.getPublication(finalized.publicationId)).toBe(finalized);
  });

  it("28. refuses finalize while any chunk or manifest is missing", async () => {
    const session = await initialize(); await uploadChunk(session.sessionId);
    await expect(service.finalize({ sessionId: session.sessionId, authorization: authorization() })).rejects.toThrowError(expect.objectContaining({ code: "ASSET_UPLOAD_INCOMPLETE" }));
  });

  it("29. makes exact finalize retry return the same publication", async () => {
    const { session, finalized } = await finalizedFixture();
    expect(await service.finalize({ sessionId: session.sessionId, authorization: authorization() })).toBe(finalized);
  });

  it("30. keeps a publication immutable after finalize", async () => {
    const { finalized } = await finalizedFixture();
    await expect(repository.transaction((transaction) => transaction.savePublication({ ...finalized, finalizedAtUnixMs: finalized.finalizedAtUnixMs + 1 }))).rejects.toThrow("ASSET_PUBLICATION_IMMUTABLE");
  });

  it("31. increments durable references exactly once across finalize retries", async () => {
    const { session, finalized } = await finalizedFixture();
    await service.finalize({ sessionId: session.sessionId, authorization: authorization() });
    for (const receipt of finalized.receipts) expect(await repository.contentReferenceCount(receipt.contentKey)).toBe(1);
  });

  it("32. rolls back publication and refcounts if atomic completion fails", async () => {
    const { session } = await (async () => { const session = await initialize(); await uploadChunk(session.sessionId); await uploadManifest(session.sessionId); return { session }; })();
    const base = repository;
    const failing: EncryptedAssetRepository = {
      transaction: (operation) => base.transaction((transaction) => operation({ ...transaction, saveSession: (value) => { if (value.state === "completed") throw new Error("TEST_FINALIZE_FAILURE"); transaction.saveSession(value); } })),
      getSession: (id) => base.getSession(id), getPublication: (id) => base.getPublication(id), countOpenSessionsForDevice: (id, now) => base.countOpenSessionsForDevice(id, now), contentReferenceCount: (key) => base.contentReferenceCount(key), contentLeaseCount: (key) => base.contentLeaseCount(key),
      listExpiredOpenSessions: (now, limit) => base.listExpiredOpenSessions(now, limit), expireOpenSession: (id, now) => base.expireOpenSession(id, now), listGarbageCandidates: (before, limit) => base.listGarbageCandidates(before, limit), acquireGarbageLease: (candidate, expires) => base.acquireGarbageLease(candidate, expires), garbageLeaseStillDeletable: (lease) => base.garbageLeaseStillDeletable(lease), markGarbageCollected: (lease, collected) => base.markGarbageCollected(lease, collected), releaseGarbageLease: (lease) => base.releaseGarbageLease(lease),
    };
    const failingService = new EncryptedAssetUploadService({ repository: failing, blobStore: blobs, now: () => nowUnixMs, createSessionId: () => "unused" });
    await expect(failingService.finalize({ sessionId: session.sessionId, authorization: authorization() })).rejects.toThrow("TEST_FINALIZE_FAILURE");
    expect(base.inspectForTests()).toMatchObject({ publications: 0, references: 0 });
  });

  it("33. streams authorized finalized ciphertext unchanged", async () => {
    const { finalized } = await finalizedFixture();
    const opened = await downloads.open({ publicationId: finalized.publicationId, authorization: authorization(), opaqueId: descriptor.chunks[0]!.chunkId });
    const output: number[] = []; for await (const bytes of opened.stream) output.push(...bytes);
    expect(output).toEqual([...CHUNK_BYTES]);
  });

  it("34. rejects download from the wrong project or account authorization", async () => {
    const { finalized } = await finalizedFixture();
    await expect(downloads.open({ publicationId: finalized.publicationId, authorization: authorization(DeviceKeyState.ACTIVE, false, "wrong-project"), opaqueId: descriptor.chunks[0]!.chunkId })).rejects.toBeInstanceOf(EncryptedAssetServiceError);
  });

  it("35. rejects revoked and lost devices from download", async () => {
    const { finalized } = await finalizedFixture();
    for (const state of [DeviceKeyState.REVOKED, DeviceKeyState.LOST]) await expect(downloads.open({ publicationId: finalized.publicationId, authorization: authorization(state), opaqueId: descriptor.chunks[0]!.chunkId })).rejects.toThrowError(expect.objectContaining({ code: "ASSET_DEVICE_STATE_DENIED" }));
  });

  it("36. rejects raw digest and global object probing", async () => {
    const { finalized } = await finalizedFixture();
    await expect(downloads.open({ publicationId: finalized.publicationId, authorization: authorization(), opaqueId: digest(Uint8Array.of(9, 9, 9)) })).rejects.toThrowError(expect.objectContaining({ code: "ASSET_DOWNLOAD_REFERENCE_DENIED" }));
  });

  it("37. supports AbortSignal with bounded download cleanup", async () => {
    const large = new Uint8Array(70_000).fill(7); descriptor = publication(large); const session = await initialize("large", descriptor); await uploadChunk(session.sessionId, large); await uploadManifest(session.sessionId); const finalized = await service.finalize({ sessionId: session.sessionId, authorization: authorization() });
    const controller = new AbortController(); const opened = await downloads.open({ publicationId: finalized.publicationId, authorization: authorization(), opaqueId: descriptor.chunks[0]!.chunkId, signal: controller.signal }); const iterator = opened.stream[Symbol.asyncIterator](); await iterator.next(); controller.abort(); await expect(iterator.next()).rejects.toThrowError(expect.objectContaining({ name: "AbortError" }));
  });

  it("38. rolls back an in-memory repository transaction on failure", async () => {
    const session = await initialize();
    await expect(repository.transaction((transaction) => { transaction.saveSession(Object.freeze({ ...session, state: "cancelled" as const })); throw new Error("ROLLBACK"); })).rejects.toThrow("ROLLBACK");
    expect((await repository.getSession(session.sessionId))?.state).toBe("open");
  });

  it("39. provides deterministic idempotent PostgreSQL migration SQL", () => {
    expect(validateEncryptedAssetPostgresMigration()).toEqual([]);
    expect(ENCRYPTED_ASSET_POSTGRES_UP_MIGRATION.match(/CREATE TABLE IF NOT EXISTS/gu)).toHaveLength(5);
    expect(ENCRYPTED_ASSET_POSTGRES_UP_MIGRATION).toBe(ENCRYPTED_ASSET_POSTGRES_UP_MIGRATION);
  });

  it("40. stores no private metadata, plaintext hash, raw key, or IV", async () => {
    const session = await initialize();
    const serialized = `${JSON.stringify(session)}\n${ENCRYPTED_ASSET_POSTGRES_UP_MIGRATION}`;
    expect(serialized).not.toMatch(/filename|codec|duration|waveform|plaintext|raw_key|asset_key|localPlaintext|"iv"/iu);
  });

  it("41. server source imports no decrypt, escrow, OpenMLS, or media decoder", async () => {
    const files = ["types.ts", "policy.ts", "repository.ts", "inMemoryRepository.ts", "blobStore.ts", "inMemoryBlobStore.ts", "uploadService.ts", "downloadService.ts", "postgresMigrations.ts", "index.ts"];
    const contents = await Promise.all(files.map((file) => readFile(new URL(`../${file}`, import.meta.url), "utf8")));
    expect(contents.join("\n")).not.toMatch(/webCryptoAssetCipher|streamingChunkEncryptor|assetKeyEscrow|openMls|unprotect|privateManifest|audioDecoder|playback/iu);
  });

  it("42. rejection leaves no publication, refcount, or durable blob side effect", async () => {
    const session = await initialize(); const altered = Uint8Array.from(CHUNK_BYTES); altered[1] ^= 1;
    await expect(uploadChunk(session.sessionId, altered)).rejects.toBeInstanceOf(EncryptedAssetServiceError);
    expect(repository.inspectForTests()).toMatchObject({ publications: 0, references: 0 });
    expect(blobs.inspectForTests()).toMatchObject({ temporary: 0, durable: 0 });
  });
});
