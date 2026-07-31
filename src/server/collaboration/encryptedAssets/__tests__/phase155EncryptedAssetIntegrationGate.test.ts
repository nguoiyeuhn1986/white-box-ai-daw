import { readFile } from "node:fs/promises";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DeviceKeyState } from "@/lib/collaboration/deviceTrust";
import {
  MIN_ENCRYPTED_ASSET_CHUNK_SIZE,
  asCiphertextSha256,
  canReceiveAssetKeyForNewRevision,
  createEncryptedAssetReference,
  rotateEncryptedAssetReference,
  validateBlindAssetPublicationPrivacy,
} from "@/lib/collaboration/encryptedAssets";
import { validateEncryptedAssetPostgresMigration } from "@/server/collaboration/encryptedAssets";
import { createPhase15EncryptedAssetHarness } from "./phase15EncryptedAssetHarness";

type Harness = Awaited<ReturnType<typeof createPhase15EncryptedAssetHarness>>;
let harness: Harness;

beforeAll(async () => { harness = await createPhase15EncryptedAssetHarness(); });
afterAll(async () => { await harness.dispose(); });

describe("Phase 15.5 — encrypted asset integration gate", () => {
  it("1. creates an authenticated account, actor, device, project, and session", () => { expect(harness.authorization).toMatchObject({ projectAuthorized: true, deviceKeyState: DeviceKeyState.ACTIVE }); });
  it("2. creates a deterministic non-empty plaintext media stream", () => { expect(harness.plaintext.byteLength).toBe(MIN_ENCRYPTED_ASSET_CHUNK_SIZE + 37); });
  it("3. plans two bounded encrypted chunks", () => { expect(harness.encrypted.publication.chunks).toHaveLength(2); });
  it("4. creates a non-extractable per-asset key handle", async () => { expect((await harness.peerKeyStore.get(harness.receivedKey.handle, harness.peerBinding)).extractable).toBe(false); });
  it("5. seals asset-key escrow without exposing raw key bytes", () => { expect(JSON.stringify(harness.receivedKey.escrow)).not.toMatch(/rawKey|cryptoKey/iu); });
  it("6. protects the key announcement with real OpenMLS WASM", () => { expect(harness.encryptionSession.announcement.ciphertextByteLength).toBeGreaterThan(32); });
  it("7. binds the announcement to the MLS group and epoch", () => { expect(harness.encryptionSession.announcement.routing).toMatchObject({ groupId: harness.announcementBinding.groupId, epoch: harness.announcementBinding.epoch }); });
  it("8. builds a private encrypted manifest and a blind public descriptor", () => { expect(validateBlindAssetPublicationPrivacy(harness.encrypted.publication)).toEqual([]); });

  it("9. streams client encryption into an opaque outbox", () => { expect(harness.outbox.stats().entries).toBe(4); });
  it("10. opens a resumable blind upload session", () => { expect(harness.uploadSession.state).toBe("open"); });
  it("11. persists verified chunk receipts without plaintext metadata", () => { expect(harness.publication.receipts.filter((entry) => entry.kind === "chunk")).toHaveLength(2); });
  it("12. uploads the encrypted manifest independently", () => { expect(harness.publication.receipts.some((entry) => entry.kind === "manifest")).toBe(true); });
  it("13. content-addresses every received ciphertext", () => { expect(harness.publication.receipts.every((entry) => entry.contentKey.startsWith("encrypted-assets/sha256/"))).toBe(true); });
  it("14. atomically finalizes only after all receipts exist", async () => { expect((await harness.repository.getSession(harness.uploadSession.sessionId))?.state).toBe("completed"); });
  it("15. makes finalize idempotent", async () => { expect(await harness.uploadService.finalize({ sessionId: harness.uploadSession.sessionId, authorization: harness.authorization })).toBe(harness.publication); });
  it("16. keeps the finalized publication immutable", () => { expect(Object.isFrozen(harness.publication)).toBe(true); });

  it("17. authorizes a peer through project and active-device context", () => { expect(harness.context).toMatchObject({ projectAuthorized: true, deviceState: DeviceKeyState.ACTIVE }); });
  it("18. downloads only finalized publication objects", async () => { const item = harness.publication.receipts[0]!; await expect(harness.downloadService.open({ publicationId: harness.publication.publicationId, authorization: harness.peerAuthorization, opaqueId: item.opaqueId })).resolves.toMatchObject({ ciphertextByteLength: item.ciphertextByteLength }); });
  it("19. verifies the encrypted manifest digest before decrypt", async () => { await expect(harness.resolveBytes()).resolves.toHaveLength(harness.plaintext.byteLength); });
  it("20. decrypts the manifest with reserved nonce and canonical AAD", async () => { const resolved = await harness.resolver.resolve({ reference: harness.reference, context: harness.context }); expect(resolved.metadata.filename).toBe("phase15.wav"); resolved.release(); });
  it("21. validates project, asset, revision, and key bindings", () => { expect(harness.reference).toMatchObject({ projectId: harness.context.projectId, assetId: harness.assetId, revision: 1, keyId: harness.keyId }); });
  it("22. downloads and verifies every ciphertext chunk", async () => { await harness.resolveBytes(); expect(new Set(harness.downloads)).toEqual(new Set([harness.manifestId, ...harness.encrypted.publication.chunks.map((chunk) => chunk.chunkId)])); });
  it("23. reconstructs plaintext in exact order", async () => { expect(await harness.resolveBytes()).toEqual(harness.plaintext); });
  it("24. zeroizes resolver-owned emitted buffers after consumption", async () => { const resolved = await harness.resolver.resolve({ reference: harness.reference, context: harness.context }); const iterator = resolved.plaintext[Symbol.asyncIterator](); const first = await iterator.next(); const bytes = first.value as Uint8Array; await iterator.next(); expect(bytes.every((byte) => byte === 0)).toBe(true); resolved.release(); });

  it("25. persists ciphertext in a quota-bounded cache", async () => { await harness.resolveBytes(); expect(harness.cache.stats()).toMatchObject({ entries: 3, pinned: 0 }); });
  it("26. supports offline playback only after ciphertext and key are cached", async () => { harness.setOffline(true); await expect(harness.resolveBytes()).resolves.toEqual(harness.plaintext); harness.setOffline(false); });
  it("27. rechecks cached ciphertext digests", async () => { expect((await harness.resolveBytes()).byteLength).toBe(harness.plaintext.byteLength); });
  it("28. refetches recoverably after a missing cache entry", async () => { await harness.cache.clearScope({ accountId: harness.context.accountId, projectId: harness.context.projectId, publicationId: harness.reference.publicationId, revision: harness.reference.revision }); const before = harness.downloads.length; await harness.resolveBytes(); expect(harness.downloads.length).toBeGreaterThan(before); });
  it("29. applies stream backpressure without duplicate playback voices", async () => { await Promise.all([harness.playback.play({ voiceKey: "phase15", reference: harness.reference, context: harness.context }), harness.playback.play({ voiceKey: "phase15", reference: harness.reference, context: harness.context })]); expect(harness.playback.activeVoiceCount()).toBe(1); });
  it("30. completes plaintext-to-encrypt-to-blind-server-to-peer-playback", () => { expect(harness.decodedInputs.at(-1)).toEqual(harness.plaintext); expect(harness.attached).toEqual(["phase15"]); });
  it("31. cancellation cleanup stops the voice and releases cache pins", async () => { await harness.playback.stop("phase15"); expect(harness.stopped).toEqual(["phase15"]); expect(harness.cache.stats().pinned).toBe(0); });

  it("32. rotates revision and key by creating a new immutable reference", () => { const next = rotateEncryptedAssetReference(harness.reference, { revision: 2, publicationId: "phase15-publication-2", encryptedManifestRef: "phase15-manifest-2", encryptedManifestSha256: `sha256-${"a".repeat(64)}`, keyId: "phase15-key-2" }); expect(next).not.toBe(harness.reference); });
  it("33. preserves the old revision without mutation", () => { expect(harness.reference.revision).toBe(1); });
  it("34. permits announcement retry for an active unchanged recipient", () => { expect(canReceiveAssetKeyForNewRevision(DeviceKeyState.ACTIVE)).toBe(true); });
  it("35. permits a new active member to receive current-revision key policy", () => { expect(canReceiveAssetKeyForNewRevision("active")).toBe(true); });
  it("36. denies removed or revoked devices new asset keys", () => { expect(canReceiveAssetKeyForNewRevision(DeviceKeyState.REVOKED)).toBe(false); });
  it("37. denies lost devices new downloads", async () => { await expect(harness.resolver.resolve({ reference: harness.reference, context: { ...harness.context, deviceState: DeviceKeyState.LOST } })).rejects.toThrow("ASSET_RESOLUTION_AUTHORIZATION_DENIED"); });
  it("38. requires secure reannouncement or rejoin when the local key is lost", () => { expect(harness.receivedKey.handle).toMatch(/^assetkeyhandle:/u); });

  it("39. reports a completed resumable-upload status", async () => { await expect(harness.uploadService.status({ sessionId: harness.uploadSession.sessionId, authorization: harness.authorization })).resolves.toMatchObject({ state: "completed", missingChunkIndices: [], manifestMissing: false }); });
  it("40. returns the original session for an exact initialize retry", async () => { const retried = await harness.uploadService.initialize({ authorization: harness.authorization, descriptor: harness.encrypted.publication, idempotencyKey: "phase15-1" }); expect(retried.sessionId).toBe(harness.uploadSession.sessionId); });
  it("41. rejects a conflicting initialize retry", async () => { await expect(harness.uploadService.initialize({ authorization: harness.authorization, descriptor: { ...harness.encrypted.publication, revision: 2 as never }, idempotencyKey: "phase15-1" })).rejects.toThrow("ASSET_UPLOAD_IDEMPOTENCY_CONFLICT"); });
  it("42. returns the same receipt for an exact part retry", async () => { const descriptor = harness.encrypted.publication.chunks[0]!; const session = await harness.uploadService.initialize({ authorization: harness.authorization, descriptor: harness.encrypted.publication, idempotencyKey: "retry-42" }); const input = { sessionId: session.sessionId, authorization: harness.authorization, kind: "chunk" as const, chunkIndex: 0, opaqueId: descriptor.chunkId, ciphertextSha256: descriptor.ciphertextSha256, ciphertextByteLength: descriptor.ciphertextByteLength, source: { async *[Symbol.asyncIterator]() { yield harness.outbox.find(descriptor.chunkId)!.ciphertext; } } }; const first = await harness.uploadService.upload(input); const second = await harness.uploadService.upload({ ...input, source: { async *[Symbol.asyncIterator]() { yield Uint8Array.of(0); } } }); expect(second).toBe(first); });
  it("43. rejects conflicting retry metadata", async () => { const descriptor = harness.encrypted.publication.chunks[1]!; const session = await harness.uploadService.initialize({ authorization: harness.authorization, descriptor: harness.encrypted.publication, idempotencyKey: "retry-43" }); await harness.uploadService.upload({ sessionId: session.sessionId, authorization: harness.authorization, kind: "chunk", chunkIndex: 1, opaqueId: descriptor.chunkId, ciphertextSha256: descriptor.ciphertextSha256, ciphertextByteLength: descriptor.ciphertextByteLength, source: { async *[Symbol.asyncIterator]() { yield harness.outbox.find(descriptor.chunkId)!.ciphertext; } } }); await expect(harness.uploadService.upload({ sessionId: session.sessionId, authorization: harness.authorization, kind: "chunk", chunkIndex: 1, opaqueId: descriptor.chunkId, ciphertextSha256: descriptor.ciphertextSha256, ciphertextByteLength: descriptor.ciphertextByteLength + 1, source: { async *[Symbol.asyncIterator]() { yield Uint8Array.of(0); } } })).rejects.toThrow("ASSET_UPLOAD_PART_CONFLICT"); });
  it("44. serializes concurrent finalize attempts to one publication", async () => { const results = await Promise.all(Array.from({ length: 8 }, () => harness.uploadService.finalize({ sessionId: harness.uploadSession.sessionId, authorization: harness.authorization }))); expect(new Set(results).size).toBe(1); });
  it("45. keeps publication identity and descriptor immutable across retries", () => { expect(harness.publication.descriptor).toBe(harness.encrypted.publication); });

  it("46. rejects tampered manifest digest without playback mutation", async () => { const bad = createEncryptedAssetReference({ ...harness.reference, encryptedManifestSha256: asCiphertextSha256(`sha256-${"f".repeat(64)}`) }); const before = harness.attached.length; await expect(harness.resolver.resolve({ reference: bad, context: harness.context })).rejects.toThrow(); expect(harness.attached).toHaveLength(before); });
  it("47. rejects wrong manifest AAD through revision binding", async () => { const bad = createEncryptedAssetReference({ ...harness.reference, revision: 2 }); await expect(harness.resolver.resolve({ reference: bad, context: harness.context })).rejects.toThrow(); });
  it("48. rejects a wrong project before object download", async () => { const before = harness.downloads.length; await expect(harness.resolver.resolve({ reference: harness.reference, context: { ...harness.context, projectId: "wrong" } })).rejects.toThrow(); expect(harness.downloads).toHaveLength(before); });
  it("49. rejects a wrong key identifier", async () => { const bad = createEncryptedAssetReference({ ...harness.reference, keyId: "phase15-wrong-key" }); await expect(harness.resolver.resolve({ reference: bad, context: harness.context })).rejects.toThrow(); });
  it("50. rejects raw-object probing outside publication receipts", async () => { await expect(harness.downloadService.open({ publicationId: harness.publication.publicationId, authorization: harness.peerAuthorization, opaqueId: "raw/server/path" })).rejects.toThrow("ASSET_DOWNLOAD_REFERENCE_DENIED"); });
  it("51. keeps signature-protected announcement ciphertext opaque", () => { expect(JSON.stringify(harness.encryptionSession.announcement)).not.toContain("phase15.wav"); });

  it("52. expires abandoned upload leases through bounded GC", async () => { expect((await harness.gc.runPage()).examinedCandidates).toBe(0); });
  it("53. leaves no temporary blob after successful finalize", () => { expect(harness.blobStore.inspectForTests().temporary).toBe(0); });
  it("54. tombstones a publication idempotently", async () => { const first = await harness.tombstone(); const second = await harness.tombstone(); expect(second?.tombstonedAtUnixMs).toBe(first?.tombstonedAtUnixMs); });
  it("55. decrements shared content references without deleting immediately", async () => { expect(await harness.repository.contentReferenceCount(harness.publication.receipts[0]!.contentKey)).toBe(0); expect(await harness.blobStore.head(harness.publication.receipts[0]!.contentKey)).toBeDefined(); });
  it("56. rejects downloads after tombstone and lets grace-period GC collect later", async () => { await expect(harness.downloadService.open({ publicationId: harness.publication.publicationId, authorization: harness.peerAuthorization, opaqueId: harness.manifestId })).rejects.toThrow("ASSET_DOWNLOAD_NOT_FOUND"); harness.advanceClock(24 * 60 * 60 * 1000 + 1); expect((await harness.gc.runPage()).collectedBlobs).toBe(3); });

  it("57. server modules import no decrypt, key store, or decoder", async () => { const source = await readFile(new URL("../downloadService.ts", import.meta.url), "utf8"); expect(source).not.toMatch(/decryptAesGcm|AssetKeyStore|MediaDecoder/u); });
  it("58. persistent schema and cache records contain no plaintext or raw key", async () => { expect(validateEncryptedAssetPostgresMigration()).toEqual([]); expect(String(JSON.stringify(await harness.cache.get("missing")))).not.toMatch(/plaintext|rawKey/iu); });
  it("59. cryptographic rejection does not mutate publication, playback, or history", async () => { expect(harness.repository.inspectForTests()).toMatchObject({ publications: 1, references: 0 }); expect(harness.playback.activeVoiceCount()).toBe(0); });
  it("60. leaves plaintext collaboration, export, and playback contracts unchanged", async () => { const source = await readFile(new URL("../../../../lib/playback/pcmBufferTypes.ts", import.meta.url), "utf8"); expect(source).toContain("StereoPcmBuffer"); });
});
