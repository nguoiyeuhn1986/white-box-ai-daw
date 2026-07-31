import { describe, expect, it } from "vitest";

import type { CollaborationProjectId } from "../types";
import { asMlsEpoch, asMlsGroupId, asMlsMessageRef } from "../e2ee";
import {
  DEFAULT_ENCRYPTED_ASSET_CHUNK_SIZE,
  ENCRYPTED_ASSET_ALGORITHM,
  ENCRYPTED_ASSET_AUTH_TAG_BITS,
  ENCRYPTED_ASSET_CIPHERTEXT_HASH,
  MAX_ENCRYPTED_ASSET_CHUNK_COUNT,
  MAX_ENCRYPTED_ASSET_CHUNK_SIZE,
  MIN_ENCRYPTED_ASSET_CHUNK_SIZE,
  EncryptedAssetModelError,
  asAssetChunkIndex,
  asAssetKeyHandle,
  asCiphertextSha256,
  asEncryptedAssetChunkId,
  asEncryptedAssetId,
  asEncryptedAssetKeyId,
  asEncryptedAssetManifestId,
  asEncryptedAssetRevision,
  assertEncryptedAssetModelPolicy,
  canReceiveAssetKeyForNewRevision,
  canonicalEncryptedAssetChunkAad,
  createAssetNoncePrefix,
  createBlindEncryptedAssetPublication,
  createEncryptedAssetPrivateManifest,
  createSealedAssetKeyAnnouncement,
  deriveAssetChunkNonce,
  planEncryptedAssetChunks,
  reuseEncryptedChunkForExactRetry,
  validateBlindAssetPublicationPrivacy,
  type EncryptedAssetCiphertextChunk,
  type EncryptedAssetPrivateChunk,
  type LocalPlaintextAssetMetadata,
} from ".";

const PROJECT_ID = "phase151-project" as CollaborationProjectId;
const ASSET_ID = asEncryptedAssetId("asset-phase151");
const REVISION = asEncryptedAssetRevision(3);
const KEY_ID = asEncryptedAssetKeyId("asset-key-phase151");
const MANIFEST_ID = asEncryptedAssetManifestId("manifest-phase151");
const HASH_A = asCiphertextSha256(`sha256-${"a".repeat(64)}`);
const HASH_B = asCiphertextSha256(`sha256-${"b".repeat(64)}`);
const decoder = new TextDecoder();

function localMetadata(): LocalPlaintextAssetMetadata {
  return {
    filename: "private-take.wav",
    mediaType: "audio/wav",
    codec: "pcm-s24le",
    durationMs: 2_500,
    sampleRateHz: 48_000,
    channelCount: 2,
    plaintextByteLength: 100,
    localPlaintextSha256: `sha256-${"c".repeat(64)}`,
  };
}

function privateChunks(): EncryptedAssetPrivateChunk[] {
  return [
    {
      chunkId: asEncryptedAssetChunkId("chunk-phase151-0000"),
      chunkIndex: asAssetChunkIndex(0),
      iv: [1, 2, 3, 4, 5, 6, 7, 8, 0, 0, 0, 0],
      plaintextChunkLength: 64,
    },
    {
      chunkId: asEncryptedAssetChunkId("chunk-phase151-0001"),
      chunkIndex: asAssetChunkIndex(1),
      iv: [1, 2, 3, 4, 5, 6, 7, 8, 0, 0, 0, 1],
      plaintextChunkLength: 36,
    },
  ];
}

function ciphertextChunks(): EncryptedAssetCiphertextChunk[] {
  return [
    {
      chunkId: asEncryptedAssetChunkId("chunk-phase151-0000"),
      chunkIndex: asAssetChunkIndex(0),
      ciphertextSha256: HASH_A,
      ciphertextByteLength: 80,
    },
    {
      chunkId: asEncryptedAssetChunkId("chunk-phase151-0001"),
      chunkIndex: asAssetChunkIndex(1),
      ciphertextSha256: HASH_B,
      ciphertextByteLength: 52,
    },
  ];
}

function publication() {
  return createBlindEncryptedAssetPublication({
    projectId: PROJECT_ID,
    assetId: ASSET_ID,
    revision: REVISION,
    encryptedManifest: {
      manifestId: MANIFEST_ID,
      ciphertextSha256: HASH_A,
      ciphertextByteLength: 96,
    },
    chunks: ciphertextChunks(),
  });
}

function aad(overrides: Readonly<Record<string, unknown>> = {}) {
  return canonicalEncryptedAssetChunkAad({
    protocolVersion: 1,
    projectId: PROJECT_ID,
    assetId: ASSET_ID,
    revision: REVISION,
    keyId: KEY_ID,
    chunkIndex: asAssetChunkIndex(0),
    totalChunkCount: 2,
    plaintextChunkLength: 64,
    ...overrides,
  } as never);
}

describe("Phase 15.1 — encrypted media asset model", () => {
  it("1. validates opaque encrypted asset identifiers", () => {
    expect(asEncryptedAssetId("asset-valid-01")).toBe("asset-valid-01");
    expect(() => asEncryptedAssetId("bad id")).toThrowError(
      expect.objectContaining({ code: "ASSET_IDENTIFIER_INVALID" })
    );
  });

  it("2. requires a positive safe asset revision", () => {
    expect(asEncryptedAssetRevision(1)).toBe(1);
    expect(() => asEncryptedAssetRevision(0)).toThrowError(
      expect.objectContaining({ code: "ASSET_REVISION_INVALID" })
    );
  });

  it("3. validates opaque key and manifest identifiers", () => {
    expect(asEncryptedAssetKeyId("key-valid-01")).toBe("key-valid-01");
    expect(asEncryptedAssetManifestId("manifest-valid-01")).toBe(
      "manifest-valid-01"
    );
  });

  it("4. validates chunk identifiers and uint32 chunk indexes", () => {
    expect(asEncryptedAssetChunkId("chunk-valid-01")).toBe("chunk-valid-01");
    expect(asAssetChunkIndex(0xffff_ffff)).toBe(0xffff_ffff);
  });

  it("5. validates ciphertext SHA-256 and opaque key handles", () => {
    expect(asAssetKeyHandle("asset-key-handle-01")).toBe(
      "asset-key-handle-01"
    );
    expect(HASH_A).toHaveLength(71);
    expect(() => asCiphertextSha256("fnv-deadbeef")).toThrowError(
      expect.objectContaining({ code: "ASSET_CIPHERTEXT_SHA256_INVALID" })
    );
  });

  it("6. plans one-MiB chunks by default", () => {
    const plan = planEncryptedAssetChunks(BigInt(2 * 1024 * 1024));
    expect(plan.chunkSize).toBe(DEFAULT_ENCRYPTED_ASSET_CHUNK_SIZE);
    expect(plan.totalChunkCount).toBe(2);
  });

  it("7. accepts the 64-KiB minimum chunk size", () => {
    expect(
      planEncryptedAssetChunks(BigInt(65_537), MIN_ENCRYPTED_ASSET_CHUNK_SIZE)
        .totalChunkCount
    ).toBe(2);
  });

  it("8. accepts the 8-MiB maximum and rejects out-of-range sizes", () => {
    expect(
      planEncryptedAssetChunks(BigInt(1), MAX_ENCRYPTED_ASSET_CHUNK_SIZE).chunkSize
    ).toBe(MAX_ENCRYPTED_ASSET_CHUNK_SIZE);
    expect(() =>
      planEncryptedAssetChunks(BigInt(1), MIN_ENCRYPTED_ASSET_CHUNK_SIZE - 1)
    ).toThrowError(expect.objectContaining({ code: "ASSET_CHUNK_SIZE_INVALID" }));
  });

  it("9. records the exact final plaintext chunk length", () => {
    const plan = planEncryptedAssetChunks(
      BigInt(DEFAULT_ENCRYPTED_ASSET_CHUNK_SIZE + 17)
    );
    expect(plan.chunks[1]?.plaintextChunkLength).toBe(17);
  });

  it("10. rejects an empty asset", () => {
    expect(() => planEncryptedAssetChunks(BigInt(0))).toThrowError(
      expect.objectContaining({ code: "ASSET_EMPTY" })
    );
  });

  it("11. rejects plans exceeding 2^32 chunks before allocation", () => {
    const bytes =
      BigInt(MAX_ENCRYPTED_ASSET_CHUNK_COUNT + 1) *
      BigInt(MIN_ENCRYPTED_ASSET_CHUNK_SIZE);
    expect(() =>
      planEncryptedAssetChunks(bytes, MIN_ENCRYPTED_ASSET_CHUNK_SIZE)
    ).toThrowError(expect.objectContaining({ code: "ASSET_CHUNK_COUNT_OVERFLOW" }));
  });

  it("12. lays out a 96-bit nonce as 64-bit prefix plus big-endian index", () => {
    const nonce = deriveAssetChunkNonce(
      createAssetNoncePrefix(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8])),
      asAssetChunkIndex(0x0102_0304)
    );
    expect(nonce).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 1, 2, 3, 4]);
  });

  it("13. deep-copies and freezes the per-asset nonce prefix", () => {
    const source = new Uint8Array(8).fill(7);
    const prefix = createAssetNoncePrefix(source);
    source[0] = 9;
    expect(prefix[0]).toBe(7);
    expect(Object.isFrozen(prefix)).toBe(true);
  });

  it("14. creates a unique nonce for every chunk index", () => {
    const prefix = createAssetNoncePrefix(new Uint8Array(8));
    expect(deriveAssetChunkNonce(prefix, asAssetChunkIndex(1))).not.toEqual(
      deriveAssetChunkNonce(prefix, asAssetChunkIndex(2))
    );
  });

  it("15. encodes the maximum uint32 index without wrapping", () => {
    const nonce = deriveAssetChunkNonce(
      createAssetNoncePrefix(new Uint8Array(8)),
      asAssetChunkIndex(0xffff_ffff)
    );
    expect(nonce.slice(8)).toEqual([255, 255, 255, 255]);
  });

  it("16. rejects negative, fractional, and wrapped chunk indexes", () => {
    for (const value of [-1, 1.5, 0x1_0000_0000]) {
      expect(() => asAssetChunkIndex(value)).toThrowError(
        expect.objectContaining({ code: "ASSET_CHUNK_INDEX_INVALID" })
      );
    }
  });

  it("17. produces deterministic canonical chunk AAD", () => {
    expect(aad()).toEqual(aad());
    expect(decoder.decode(aad())).toBe(
      `{"assetId":"asset-phase151","chunkIndex":0,"keyId":"asset-key-phase151","plaintextChunkLength":64,"projectId":"phase151-project","protocolVersion":1,"revision":3,"totalChunkCount":2}`
    );
  });

  it("18. binds project identity into chunk AAD", () => {
    expect(aad({ projectId: "different-project" })).not.toEqual(aad());
  });

  it("19. binds asset identity into chunk AAD", () => {
    expect(aad({ assetId: asEncryptedAssetId("different-asset") })).not.toEqual(
      aad()
    );
  });

  it("20. binds revision and key identity into chunk AAD", () => {
    expect(aad({ revision: asEncryptedAssetRevision(4) })).not.toEqual(aad());
    expect(aad({ keyId: asEncryptedAssetKeyId("different-key-id") })).not.toEqual(
      aad()
    );
  });

  it("21. binds index, total count, and plaintext chunk length into AAD", () => {
    expect(aad({ chunkIndex: asAssetChunkIndex(1) })).not.toEqual(aad());
    expect(aad({ totalChunkCount: 3 })).not.toEqual(aad());
    expect(aad({ plaintextChunkLength: 63 })).not.toEqual(aad());
  });

  it("22. keeps plaintext metadata only inside the private manifest", () => {
    const manifest = createEncryptedAssetPrivateManifest({
      projectId: PROJECT_ID,
      assetId: ASSET_ID,
      revision: REVISION,
      keyId: KEY_ID,
      manifestId: MANIFEST_ID,
      localMetadata: localMetadata(),
      chunks: privateChunks(),
    });
    expect(manifest.localMetadata.filename).toBe("private-take.wav");
    expect(manifest.chunks.map((chunk) => chunk.chunkIndex)).toEqual([0, 1]);
  });

  it("23. exposes only opaque identifiers and ciphertext descriptors", () => {
    expect(publication()).toMatchObject({
      protocolVersion: 1,
      algorithmVersion: 1,
      projectId: PROJECT_ID,
      assetId: ASSET_ID,
      revision: REVISION,
    });
    expect(validateBlindAssetPublicationPrivacy(publication())).toEqual([]);
  });

  it("24. leaks no filename, codec, media type, or duration", () => {
    const serialized = JSON.stringify(publication());
    for (const token of ["filename", "codec", "mediaType", "duration", ".wav"]) {
      expect(serialized).not.toContain(token);
    }
  });

  it("25. leaks no plaintext hash/size, raw key, key handle, or IV", () => {
    const serialized = JSON.stringify(publication());
    for (const token of [
      "plaintext",
      "localPlaintextSha256",
      "rawAssetKey",
      "keyHandle",
      '"iv"',
    ]) {
      expect(serialized).not.toContain(token);
    }
  });

  it("26. addresses ordered chunks by ciphertext SHA-256 and size", () => {
    const blind = publication();
    expect(blind.chunks.map((chunk) => chunk.ciphertextSha256)).toEqual([
      HASH_A,
      HASH_B,
    ]);
    expect(blind.totalCiphertextByteLength).toBe(132);
    expect(ENCRYPTED_ASSET_CIPHERTEXT_HASH).toBe("SHA-256");
  });

  it("27. announces only an opaque MLS PrivateMessage reference", () => {
    const announcement = createSealedAssetKeyAnnouncement({
      projectId: PROJECT_ID,
      assetId: ASSET_ID,
      revision: REVISION,
      keyId: KEY_ID,
      groupId: asMlsGroupId("phase151-mls-group"),
      epoch: asMlsEpoch(9),
      privateMessageRef: asMlsMessageRef("phase151-private-message"),
    });
    expect(announcement.privateMessageRef).toBe("phase151-private-message");
    expect(JSON.stringify(announcement)).not.toMatch(/rawAssetKey|keyBytes/u);
  });

  it("28. binds the sealed key announcement to MLS group and epoch", () => {
    const base = {
      projectId: PROJECT_ID,
      assetId: ASSET_ID,
      revision: REVISION,
      keyId: KEY_ID,
      privateMessageRef: asMlsMessageRef("phase151-private-message"),
    };
    const one = createSealedAssetKeyAnnouncement({
      ...base,
      groupId: asMlsGroupId("phase151-mls-group"),
      epoch: asMlsEpoch(9),
    });
    const two = createSealedAssetKeyAnnouncement({
      ...base,
      groupId: asMlsGroupId("phase151-other-group"),
      epoch: asMlsEpoch(10),
    });
    expect(one).not.toEqual(two);
  });

  it("29. withholds new revision keys from removed or revoked members", () => {
    expect(canReceiveAssetKeyForNewRevision("active")).toBe(true);
    expect(canReceiveAssetKeyForNewRevision("revoked")).toBe(false);
    expect(canReceiveAssetKeyForNewRevision("lost")).toBe(false);
    expect(canReceiveAssetKeyForNewRevision("retiring")).toBe(false);
  });

  it("30. exact upload retry reuses the original ciphertext descriptor", () => {
    const chunk = Object.freeze(ciphertextChunks()[0]!);
    expect(reuseEncryptedChunkForExactRetry(chunk, { ...chunk })).toBe(chunk);
    expect(() =>
      reuseEncryptedChunkForExactRetry(chunk, {
        ...chunk,
        ciphertextSha256: HASH_B,
      })
    ).toThrowError(
      expect.objectContaining({ code: "ASSET_RETRY_CIPHERTEXT_MISMATCH" })
    );
  });

  it("31. deep-clones and freezes private manifests and publications", () => {
    const metadata = localMetadata();
    const chunks = privateChunks();
    const manifest = createEncryptedAssetPrivateManifest({
      projectId: PROJECT_ID,
      assetId: ASSET_ID,
      revision: REVISION,
      keyId: KEY_ID,
      manifestId: MANIFEST_ID,
      localMetadata: metadata,
      chunks,
    });
    (metadata as { filename: string }).filename = "mutated.wav";
    (chunks[0]!.iv as number[])[0] = 255;
    expect(manifest.localMetadata.filename).toBe("private-take.wav");
    expect(manifest.chunks[0]?.iv[0]).toBe(1);
    expect(Object.isFrozen(manifest.chunks[0]?.iv)).toBe(true);
    expect(Object.isFrozen(publication().encryptedManifest)).toBe(true);
  });

  it("32. fails closed on downgrade, overflow, invalid input, and key exposure", () => {
    expect(ENCRYPTED_ASSET_ALGORITHM).toBe("AES-256-GCM");
    expect(ENCRYPTED_ASSET_AUTH_TAG_BITS).toBe(128);
    const failures = [
      () =>
        assertEncryptedAssetModelPolicy({
          protocolVersion: 0,
          algorithmVersion: 1,
          totalChunkCount: 1,
        }),
      () =>
        assertEncryptedAssetModelPolicy({
          protocolVersion: 1,
          algorithmVersion: 1,
          totalChunkCount: MAX_ENCRYPTED_ASSET_CHUNK_COUNT + 1,
        }),
      () =>
        assertEncryptedAssetModelPolicy({
          protocolVersion: 1,
          algorithmVersion: 1,
          totalChunkCount: 1,
          candidate: { rawAssetKey: "forbidden" },
        }),
      () => createAssetNoncePrefix(new Uint8Array(7)),
    ];
    for (const failure of failures) {
      expect(failure).toThrow(EncryptedAssetModelError);
    }
  });
});
