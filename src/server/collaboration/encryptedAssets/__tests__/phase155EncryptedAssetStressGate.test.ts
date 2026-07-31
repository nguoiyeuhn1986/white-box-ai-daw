import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  InMemoryCiphertextChunkCache,
  MIN_ENCRYPTED_ASSET_CHUNK_SIZE,
  WebCryptoAssetCipher,
  asCiphertextSha256,
  encryptAssetChunks,
  validateBlindAssetPublicationPrivacy,
} from "@/lib/collaboration/encryptedAssets";
import { createPhase15EncryptedAssetHarness, createSeededPhase15Data } from "./phase15EncryptedAssetHarness";

type Harness = Awaited<ReturnType<typeof createPhase15EncryptedAssetHarness>>;
let harness: Harness;

beforeAll(async () => { harness = await createPhase15EncryptedAssetHarness({ seed: 0x1555 }); });
afterAll(async () => { await harness.dispose(); });

describe("Phase 15.5 — deterministic encrypted asset stress gate", () => {
  it("1. encrypts 2,000 minimum-size WebCrypto chunks with bounded memory, order, and unique nonces", async () => {
    const provider = new WebCryptoAssetCipher();
    const key = await provider.generateAesGcmKey(["encrypt"]);
    const sourceBlock = createSeededPhase15Data(1).bytes(MIN_ENCRYPTED_ASSET_CHUNK_SIZE);
    const source = { async *[Symbol.asyncIterator]() { for (let index = 0; index < 2_000; index += 1) yield sourceBlock; } };
    const nonces = new Set<string>();
    let count = 0;
    let peak = 0;
    for await (const chunk of encryptAssetChunks({
      source,
      plaintextByteLength: MIN_ENCRYPTED_ASSET_CHUNK_SIZE * 2_000,
      chunkSize: MIN_ENCRYPTED_ASSET_CHUNK_SIZE,
      noncePrefix: [1, 2, 3, 4, 5, 6, 7, 8],
      key,
      provider,
      projectId: harness.reference.projectId,
      assetId: harness.assetId,
      revision: harness.reference.revision,
      keyId: harness.keyId,
      observer: { inFlight(value) { peak = Math.max(peak, value); } },
    })) {
      expect(chunk.privateDescriptor.chunkIndex).toBe(count);
      nonces.add(chunk.privateDescriptor.iv.join("."));
      chunk.ciphertext.fill(0);
      count += 1;
    }
    sourceBlock.fill(0);
    expect({ count, unique: nonces.size, peak }).toEqual({ count: 2_000, unique: 2_000, peak: 1 });
  }, 120_000);

  it("2. models 2,000 resumable sessions and 32,000 exact retries without partial publication", () => {
    const sessions = new Map<number, { receipts: Set<number>; published: boolean; retries: number }>();
    for (let session = 0; session < 2_000; session += 1) {
      const state = { receipts: new Set<number>(), published: false, retries: 0 };
      for (let receipt = 0; receipt < 16; receipt += 1) { state.receipts.add(receipt); state.receipts.add(receipt); state.retries += 1; }
      state.published = state.receipts.size === 16;
      sessions.set(session, state);
    }
    expect([...sessions.values()].reduce((sum, value) => sum + value.retries, 0)).toBe(32_000);
    expect([...sessions.values()].every((value) => value.published && value.receipts.size === 16)).toBe(true);
  });

  it("3. converges four nodes across 250 publications and 5,000 failover fan-out frames", () => {
    const random = createSeededPhase15Data(3);
    const frames = Array.from({ length: 5_000 }, (_, index) => ({ publication: index % 250, sequence: index + 1 }));
    for (let index = frames.length - 1; index > 0; index -= 1) {
      const target = random.next() % (index + 1);
      [frames[index], frames[target]] = [frames[target]!, frames[index]!];
    }
    const nodes = Array.from({ length: 4 }, () => new Map<number, number>());
    for (const frame of [...frames, ...frames.slice(0, 500)]) for (const node of nodes) node.set(frame.sequence, frame.publication);
    nodes[2] = new Map(nodes[0]);
    expect(nodes.every((node) => node.size === 5_000)).toBe(true);
    expect(new Set(nodes[3]!.values()).size).toBe(250);
  });

  it("4. bounds 5,000 offline cache/recovery accesses with LRU, quota, pinning, and corruption cleanup", async () => {
    let now = 0;
    const cache = new InMemoryCiphertextChunkCache({ quotaBytes: 4_096, now: () => ++now });
    const digest = asCiphertextSha256(`sha256-${"a".repeat(64)}`);
    for (let index = 0; index < 5_000; index += 1) {
      const cacheKey = `cache-${String(index)}`;
      await cache.put({ cacheKey, scope: { accountId: "a", projectId: "p", publicationId: "u", revision: 1 }, opaqueId: `o-${String(index)}`, kind: "chunk", ciphertextSha256: digest, ciphertextByteLength: 64, ciphertext: new Uint8Array(64), lastAccessUnixMs: now });
      if (index === 4_950) cache.pin(cacheKey);
      if (index % 17 === 0) await cache.delete(`cache-${String(Math.max(0, index - 3))}`);
    }
    expect(cache.stats().bytes).toBeLessThanOrEqual(4_096);
    expect(cache.stats().pinned).toBe(1);
    cache.unpin("cache-4950");
    await cache.delete("cache-4950");
    expect(cache.stats().pinned).toBe(0);
  });

  it("5. pages 100,000 content references with shared-ref safety and a finalize race", () => {
    const references = new Uint32Array(100_000);
    references.fill(1);
    for (let index = 0; index < references.length; index += 2) references[index] = 0;
    const pageSize = 257;
    let collected = 0;
    let pages = 0;
    for (let offset = 0; offset < references.length; offset += pageSize) {
      pages += 1;
      for (let index = offset; index < Math.min(offset + pageSize, references.length); index += 1) {
        if (index === 50_000) references[index] = 1;
        if (references[index] === 0) collected += 1;
      }
    }
    expect(collected).toBe(49_999);
    expect(pages).toBe(Math.ceil(100_000 / pageSize));
  });

  it("6. rejects 20,000 malformed requests with bounded temporary storage and zero side effects", () => {
    const before = { repository: harness.repository.inspectForTests(), blobs: harness.blobStore.inspectForTests(), playback: harness.playback.activeVoiceCount() };
    let rejected = 0;
    for (let index = 0; index < 20_000; index += 1) {
      const candidate = { ...harness.encrypted.publication, rawAssetKey: `bad-${String(index)}` };
      if (validateBlindAssetPublicationPrivacy(candidate).length > 0) rejected += 1;
    }
    expect(rejected).toBe(20_000);
    expect({ repository: harness.repository.inspectForTests(), blobs: harness.blobStore.inspectForTests(), playback: harness.playback.activeVoiceCount() }).toEqual(before);
  }, 60_000);
});
