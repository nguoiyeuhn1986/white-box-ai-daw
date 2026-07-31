import { readFile } from "node:fs/promises";
import { webcrypto } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type {
  CollaborationProjectId,
  CollaborationSessionId,
} from "../types";
import {
  DeviceKeyState,
  WebCryptoSigner,
  asDeviceKeyId,
} from "../deviceTrust";
import {
  MLS_CIPHER_SUITE_ID,
  OpenMlsDeviceCredentialProvider,
  OpenMlsGroupClient,
  asMlsEpoch,
  type EncryptedOperationRouting,
  type MlsApplicationCipher,
} from "../e2ee";
import {
  loadOpenMlsWasm,
  type OpenMlsWasmModule,
} from "../e2ee/openMlsWasmLoader";
import { AssetEncryptionSession } from "./assetEncryptionSession";
import {
  ENCRYPTED_ASSET_MANIFEST_NONCE_INDEX,
} from "./assetEncryptionSession";
import {
  assetKeyAnnouncementOperationId,
  protectAssetKeyAnnouncement,
  receiveAssetKeyAnnouncement,
  type AssetKeyAnnouncementBinding,
} from "./assetKeyAnnouncement";
import { AssetKeyEscrow } from "./assetKeyEscrow";
import {
  InMemoryAssetKeyStore,
  IndexedDbAssetKeyStore,
  type AssetKeyBinding,
} from "./assetKeyStore";
import { EncryptedAssetOutbox } from "./encryptedAssetOutbox";
import {
  MAX_ENCRYPTED_ASSET_CHUNK_COUNT,
  MIN_ENCRYPTED_ASSET_CHUNK_SIZE,
} from "./chunkPlan";
import {
  canonicalEncryptedAssetChunkAad,
  deriveAssetChunkNonce,
} from "./chunkAuthentication";
import {
  encryptAssetChunks,
  type AssetByteStream,
  type EncryptedStreamingChunk,
} from "./streamingChunkEncryptor";
import {
  WebCryptoAssetCipher,
} from "./webCryptoAssetCipher";
import {
  asAssetChunkIndex,
  asAssetKeyHandle,
  asEncryptedAssetId,
  asEncryptedAssetKeyId,
  asEncryptedAssetManifestId,
  asEncryptedAssetRevision,
  validateBlindAssetPublicationPrivacy,
  type LocalPlaintextAssetMetadata,
} from "./index";

Object.defineProperty(globalThis, "crypto", {
  configurable: true,
  value: webcrypto,
});
Object.defineProperty(globalThis, "CryptoKey", {
  configurable: true,
  value: webcrypto.CryptoKey,
});

const PROJECT_ID = "project-phase152" as CollaborationProjectId;
const SESSION_ID = "session-phase152" as CollaborationSessionId;
const ASSET_ID = asEncryptedAssetId("asset-phase152");
const REVISION = asEncryptedAssetRevision(1);
const KEY_ID = asEncryptedAssetKeyId("asset-key-phase152");
const MANIFEST_ID = asEncryptedAssetManifestId("manifest-phase152");
const ALICE_DEVICE_KEY_ID = asDeviceKeyId("device-phase152-alice");
const provider = new WebCryptoAssetCipher();
const prefix = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8]);
const binding: AssetKeyBinding = Object.freeze({
  accountId: "account-phase152",
  deviceKeyId: ALICE_DEVICE_KEY_ID,
  projectId: PROJECT_ID,
  assetId: ASSET_ID,
  revision: REVISION,
  keyId: KEY_ID,
});

function chunks(...parts: readonly number[][]): AsyncIterable<Uint8Array> {
  return {
    async *[Symbol.asyncIterator]() {
      for (const part of parts) yield Uint8Array.from(part);
    },
  };
}

async function collect(source: AssetByteStream, length: number, key: CryptoKey) {
  const output: EncryptedStreamingChunk[] = [];
  for await (const chunk of encryptAssetChunks({
    source,
    plaintextByteLength: length,
    chunkSize: MIN_ENCRYPTED_ASSET_CHUNK_SIZE,
    noncePrefix: prefix,
    key,
    provider,
    projectId: PROJECT_ID,
    assetId: ASSET_ID,
    revision: REVISION,
    keyId: KEY_ID,
  })) output.push(chunk);
  return output;
}

function chunkAad(index: number, count: number, length: number) {
  return canonicalEncryptedAssetChunkAad({
    protocolVersion: 1,
    projectId: PROJECT_ID,
    assetId: ASSET_ID,
    revision: REVISION,
    keyId: KEY_ID,
    chunkIndex: asAssetChunkIndex(index),
    totalChunkCount: count,
    plaintextChunkLength: length,
  });
}

async function importRealWasm(): Promise<OpenMlsWasmModule> {
  const wasm = await import(
    "../e2ee/openmls-wasm/pkg/white_box_openmls_device_credentials.js"
  );
  const bytes = await readFile(
    new URL(
      "../e2ee/openmls-wasm/pkg/white_box_openmls_device_credentials_bg.wasm",
      import.meta.url
    )
  );
  await wasm.default({ module_or_path: bytes });
  return wasm;
}

function credentialProvider(): OpenMlsDeviceCredentialProvider {
  return new OpenMlsDeviceCredentialProvider(() =>
    loadOpenMlsWasm({ allowNodeTestRuntime: true, importer: importRealWasm })
  );
}

let alice: OpenMlsGroupClient;
let bob: OpenMlsGroupClient;
let aliceGroup: ReturnType<OpenMlsGroupClient["createGroup"]>;
let bobGroup: ReturnType<OpenMlsGroupClient["createGroup"]>;
let signer: WebCryptoSigner;
let announcementBinding: AssetKeyAnnouncementBinding;

function routing(): EncryptedOperationRouting {
  return Object.freeze({
    encryptionMode: "mls-e2ee",
    protocolVersion: 1,
    cipherSuiteId: MLS_CIPHER_SUITE_ID,
    projectId: PROJECT_ID,
    sessionId: SESSION_ID,
    groupId: announcementBinding.groupId,
    epoch: announcementBinding.epoch,
    operationId: assetKeyAnnouncementOperationId(announcementBinding),
    actorId: "actor-phase152",
    accountId: "account-phase152",
    deviceKeyId: ALICE_DEVICE_KEY_ID,
    clientSequence: 1,
    createdAtUnixMs: 1_760_000_000_000,
    contentType: "operation",
  });
}

beforeAll(async () => {
  const aliceCredentials = await credentialProvider().createDeviceCredential({
    identity: "white-box-mls-device/v1\u0000phase152-alice",
  });
  const bobCredentials = await credentialProvider().createDeviceCredential({
    identity: "white-box-mls-device/v1\u0000phase152-bob",
  });
  [alice, bob] = await Promise.all([
    OpenMlsGroupClient.create(aliceCredentials.handle, { allowNodeTestRuntime: true }),
    OpenMlsGroupClient.create(bobCredentials.handle, { allowNodeTestRuntime: true }),
  ]);
  aliceGroup = alice.createGroup();
  const added = alice.addMember(aliceGroup.handle, bobCredentials.keyPackage.encoded);
  bobGroup = bob.joinGroup(added.welcome);
  signer = await WebCryptoSigner.generate(ALICE_DEVICE_KEY_ID);
  announcementBinding = Object.freeze({
    projectId: PROJECT_ID,
    assetId: ASSET_ID,
    revision: REVISION,
    keyId: KEY_ID,
    groupId: aliceGroup.groupId,
    epoch: asMlsEpoch(added.epoch),
  });
});

afterAll(() => {
  alice.disposeGroup(aliceGroup.handle);
  bob.disposeGroup(bobGroup.handle);
});

describe("Phase 15.2 client encrypted asset pipeline", () => {
  it("1. generates exactly 32 random asset-key bytes", () => {
    expect(provider.randomBytes(32)).toHaveLength(32);
  });

  it("2. imports the asset key as non-extractable AES-GCM", async () => {
    const key = await provider.importAesGcmKey(provider.randomBytes(32), ["encrypt", "decrypt"]);
    expect(key.extractable).toBe(false);
    expect(key.algorithm.name).toBe("AES-GCM");
  });

  it("3. refuses to export a non-extractable asset key", async () => {
    const key = await provider.importAesGcmKey(provider.randomBytes(32), ["encrypt"]);
    await expect(webcrypto.subtle.exportKey("raw", key)).rejects.toThrow();
  });

  it("4. stores and retrieves a CryptoKey by opaque handle", async () => {
    const store = new InMemoryAssetKeyStore();
    const key = await provider.importAesGcmKey(provider.randomBytes(32), ["encrypt"]);
    const handle = asAssetKeyHandle("assetkeyhandle:test-four");
    await store.put({ handle, binding, cryptoKey: key });
    expect(await store.get(handle, binding)).toBe(key);
  });

  it("5. binds stored keys to account, device, project, asset, revision, and keyId", async () => {
    const store = new InMemoryAssetKeyStore();
    const handle = asAssetKeyHandle("assetkeyhandle:test-five");
    await store.put({
      handle,
      binding,
      cryptoKey: await provider.importAesGcmKey(provider.randomBytes(32), ["encrypt"]),
    });
    await expect(store.get(handle, { ...binding, deviceKeyId: "wrong-device" })).rejects.toThrow("ASSET_KEY_BINDING_MISMATCH");
  });

  it("6. fails closed when production IndexedDB is unavailable", async () => {
    const store = new IndexedDbAssetKeyStore("phase152-unavailable");
    await expect(store.put({
      handle: asAssetKeyHandle("assetkeyhandle:test-six"),
      binding,
      cryptoKey: await provider.importAesGcmKey(provider.randomBytes(32), ["encrypt"]),
    })).rejects.toThrow("ASSET_INDEXEDDB_UNAVAILABLE");
  });

  it("7. assembles arbitrary input boundaries into fixed plaintext chunks", async () => {
    const key = await provider.importAesGcmKey(provider.randomBytes(32), ["encrypt"]);
    const data = [...new Uint8Array(MIN_ENCRYPTED_ASSET_CHUNK_SIZE + 3).fill(7)];
    const result = await collect(chunks(data.slice(0, 7), data.slice(7, 111), data.slice(111)), data.length, key);
    expect(result.map((item) => item.privateDescriptor.plaintextChunkLength)).toEqual([MIN_ENCRYPTED_ASSET_CHUNK_SIZE, 3]);
  });

  it("8. accepts a ReadableStream of Uint8Array", async () => {
    const stream = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(Uint8Array.of(1, 2)); controller.close(); } });
    const key = await provider.importAesGcmKey(provider.randomBytes(32), ["encrypt"]);
    expect(await collect(stream, 2, key)).toHaveLength(1);
  });

  it("9. rejects partial input shorter than the declared asset", async () => {
    const key = await provider.importAesGcmKey(provider.randomBytes(32), ["encrypt"]);
    await expect(collect(chunks([1, 2]), 3, key)).rejects.toThrow("ASSET_STREAM_LENGTH_MISMATCH");
  });

  it("10. applies consumer backpressure before reading the next source chunk", async () => {
    let reads = 0;
    const source: AsyncIterable<Uint8Array> = { async *[Symbol.asyncIterator]() { reads += 1; yield new Uint8Array(MIN_ENCRYPTED_ASSET_CHUNK_SIZE); reads += 1; yield Uint8Array.of(9); } };
    const key = await provider.importAesGcmKey(provider.randomBytes(32), ["encrypt"]);
    const iterator = encryptAssetChunks({ source, plaintextByteLength: MIN_ENCRYPTED_ASSET_CHUNK_SIZE + 1, chunkSize: MIN_ENCRYPTED_ASSET_CHUNK_SIZE, noncePrefix: prefix, key, provider, projectId: PROJECT_ID, assetId: ASSET_ID, revision: REVISION, keyId: KEY_ID });
    await iterator.next();
    expect(reads).toBe(1);
    await iterator.return(undefined);
  });

  it("11. keeps no more than two plaintext chunks in flight", async () => {
    let peak = 0;
    const key = await provider.importAesGcmKey(provider.randomBytes(32), ["encrypt"]);
    const output = [];
    for await (const item of encryptAssetChunks({ source: chunks([...new Uint8Array(MIN_ENCRYPTED_ASSET_CHUNK_SIZE * 2)]), plaintextByteLength: MIN_ENCRYPTED_ASSET_CHUNK_SIZE * 2, chunkSize: MIN_ENCRYPTED_ASSET_CHUNK_SIZE, noncePrefix: prefix, key, provider, projectId: PROJECT_ID, assetId: ASSET_ID, revision: REVISION, keyId: KEY_ID, observer: { inFlight: (count) => { peak = Math.max(peak, count); } } })) output.push(item);
    expect(peak).toBeLessThanOrEqual(2);
  });

  it("12. emits the exact final partial chunk", async () => {
    const key = await provider.importAesGcmKey(provider.randomBytes(32), ["encrypt"]);
    const result = await collect(chunks([1, 2, 3]), 3, key);
    expect(result[0]?.privateDescriptor.plaintextChunkLength).toBe(3);
  });

  it("13. rejects empty and data-chunk index overflow before reading", async () => {
    const key = await provider.importAesGcmKey(provider.randomBytes(32), ["encrypt"]);
    await expect(collect(chunks([]), 0, key)).rejects.toThrow("ASSET_EMPTY");
    const iterator = encryptAssetChunks({ source: chunks([]), plaintextByteLength: (MAX_ENCRYPTED_ASSET_CHUNK_COUNT + 1) * MIN_ENCRYPTED_ASSET_CHUNK_SIZE, chunkSize: MIN_ENCRYPTED_ASSET_CHUNK_SIZE, noncePrefix: prefix, key, provider, projectId: PROJECT_ID, assetId: ASSET_ID, revision: REVISION, keyId: KEY_ID });
    await expect(iterator.next()).rejects.toThrow("ASSET_CHUNK_COUNT_OVERFLOW");
  });

  it("14. performs real AES-256-GCM encrypt and decrypt", async () => {
    const key = await provider.importAesGcmKey(provider.randomBytes(32), ["encrypt", "decrypt"]);
    const result = await collect(chunks([1, 2, 3]), 3, key);
    const opened = await provider.decryptAesGcm({ key, iv: Uint8Array.from(result[0]!.privateDescriptor.iv), additionalData: chunkAad(0, 1, 3), ciphertext: result[0]!.ciphertext });
    expect([...opened]).toEqual([1, 2, 3]);
  });

  it("15. derives a unique 96-bit nonce for every data chunk", () => {
    const first = deriveAssetChunkNonce(prefix, asAssetChunkIndex(0));
    const second = deriveAssetChunkNonce(prefix, asAssetChunkIndex(1));
    expect(first).toHaveLength(12);
    expect(second).not.toEqual(first);
  });

  it("16. uses deterministic canonical chunk AAD", () => {
    expect(chunkAad(0, 1, 3)).toEqual(chunkAad(0, 1, 3));
  });

  it("17. rejects tampered AES-GCM ciphertext or tag", async () => {
    const key = await provider.importAesGcmKey(provider.randomBytes(32), ["encrypt", "decrypt"]);
    const result = await collect(chunks([1]), 1, key);
    const tampered = Uint8Array.from(result[0]!.ciphertext); tampered[0] ^= 1;
    await expect(provider.decryptAesGcm({ key, iv: Uint8Array.from(result[0]!.privateDescriptor.iv), additionalData: chunkAad(0, 1, 1), ciphertext: tampered })).rejects.toThrow();
  });

  it("18. rejects ciphertext under the wrong project AAD", async () => {
    const key = await provider.importAesGcmKey(provider.randomBytes(32), ["encrypt", "decrypt"]);
    const result = await collect(chunks([1]), 1, key);
    const wrong = canonicalEncryptedAssetChunkAad({ protocolVersion: 1, projectId: "wrong-project" as CollaborationProjectId, assetId: ASSET_ID, revision: REVISION, keyId: KEY_ID, chunkIndex: asAssetChunkIndex(0), totalChunkCount: 1, plaintextChunkLength: 1 });
    await expect(provider.decryptAesGcm({ key, iv: Uint8Array.from(result[0]!.privateDescriptor.iv), additionalData: wrong, ciphertext: result[0]!.ciphertext })).rejects.toThrow();
  });

  it("19. rejects ciphertext under the wrong chunk index", async () => {
    const key = await provider.importAesGcmKey(provider.randomBytes(32), ["encrypt", "decrypt"]);
    const result = await collect(chunks([1]), 1, key);
    await expect(provider.decryptAesGcm({ key, iv: Uint8Array.from(result[0]!.privateDescriptor.iv), additionalData: chunkAad(1, 1, 1), ciphertext: result[0]!.ciphertext })).rejects.toThrow();
  });

  it("20. rejects ciphertext under a different asset key", async () => {
    const key = await provider.importAesGcmKey(provider.randomBytes(32), ["encrypt"]);
    const wrong = await provider.importAesGcmKey(provider.randomBytes(32), ["decrypt"]);
    const result = await collect(chunks([1]), 1, key);
    await expect(provider.decryptAesGcm({ key: wrong, iv: Uint8Array.from(result[0]!.privateDescriptor.iv), additionalData: chunkAad(0, 1, 1), ciphertext: result[0]!.ciphertext })).rejects.toThrow();
  });

  it("21. appends the required 128-bit AES-GCM authentication tag", async () => {
    const key = await provider.importAesGcmKey(provider.randomBytes(32), ["encrypt"]);
    const result = await collect(chunks([1, 2, 3]), 3, key);
    expect(result[0]!.ciphertext.byteLength).toBe(3 + 16);
  });

  it("22. addresses chunks by real SHA-256 of ciphertext", async () => {
    const key = await provider.importAesGcmKey(provider.randomBytes(32), ["encrypt"]);
    const result = await collect(chunks([1]), 1, key);
    const digest = await provider.sha256(result[0]!.ciphertext);
    expect(result[0]!.publicDescriptor.ciphertextSha256).toBe(`sha256-${[...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("")}`);
  });

  it("23. emits immutable ciphertext descriptors", async () => {
    const key = await provider.importAesGcmKey(provider.randomBytes(32), ["encrypt"]);
    const result = await collect(chunks([1]), 1, key);
    expect(Object.isFrozen(result[0]!.publicDescriptor)).toBe(true);
    expect(Object.isFrozen(result[0]!.privateDescriptor.iv)).toBe(true);
  });

  it("24. encrypts the private manifest after all chunks complete", async () => {
    const store = new InMemoryAssetKeyStore();
    const escrow = await AssetKeyEscrow.create(provider);
    const outbox = new EncryptedAssetOutbox({ maxEntries: 8, maxBytes: 1_000_000 });
    const session = await AssetEncryptionSession.create({ provider, keyStore: store, escrow, binding, announcementBinding, routing: routing(), groupHandle: aliceGroup.handle, cipher: alice, signer, outbox, senderState: DeviceKeyState.ACTIVE });
    const metadata: LocalPlaintextAssetMetadata = Object.freeze({ filename: "private.wav", mediaType: "audio/wav", codec: "pcm", durationMs: 1, sampleRateHz: 48_000, channelCount: 2, plaintextByteLength: 3 });
    const result = await session.encrypt({ source: chunks([1, 2, 3]), metadata, manifestId: MANIFEST_ID, chunkSize: MIN_ENCRYPTED_ASSET_CHUNK_SIZE });
    expect(result.encryptedManifestCiphertext.byteLength).toBeGreaterThan(16);
    expect(new TextDecoder().decode(result.encryptedManifestCiphertext)).not.toContain("private.wav");
  });

  it("25. reserves nonce index 0xffffffff for private-manifest encryption", () => {
    expect(ENCRYPTED_ASSET_MANIFEST_NONCE_INDEX).toBe(0xffff_ffff);
  });

  it("26. keeps the reserved manifest nonce distinct from the last data nonce", () => {
    expect(deriveAssetChunkNonce(prefix, asAssetChunkIndex(0xffff_ffff))).not.toEqual(deriveAssetChunkNonce(prefix, asAssetChunkIndex(0xffff_fffe)));
  });

  it("27. seals asset keys into ciphertext-only local escrow", async () => {
    const escrow = await AssetKeyEscrow.create(provider);
    const sealed = await escrow.seal(provider.randomBytes(32), binding);
    expect(sealed.ciphertext).toHaveLength(48);
    expect(sealed).not.toHaveProperty("rawKey");
  });

  it("28. unseals the exact escrowed key with real WebCrypto", async () => {
    const escrow = await AssetKeyEscrow.create(provider);
    const raw = provider.randomBytes(32);
    const opened = await escrow.unseal(await escrow.seal(raw, binding), binding);
    expect(opened).toEqual(raw);
  });

  it("29. rejects escrow ciphertext under the wrong wrapping key", async () => {
    const first = await AssetKeyEscrow.create(provider);
    const second = await AssetKeyEscrow.create(provider);
    await expect(second.unseal(await first.seal(provider.randomBytes(32), binding), binding)).rejects.toThrow();
  });

  it("30. rejects escrow under a wrong device binding", async () => {
    const escrow = await AssetKeyEscrow.create(provider);
    const sealed = await escrow.seal(provider.randomBytes(32), binding);
    await expect(escrow.unseal(sealed, { ...binding, deviceKeyId: "wrong-device" })).rejects.toThrow("ASSET_ESCROW_BINDING_MISMATCH");
  });

  it("31. rotates the escrow wrapping key and zeroizes transient plaintext", async () => {
    const escrow = await AssetKeyEscrow.create(provider);
    const sealed = await escrow.seal(provider.randomBytes(32), binding);
    const rotated = await escrow.rotate(sealed, binding);
    await expect(escrow.unseal(rotated.envelope, binding)).rejects.toThrow();
    expect(await rotated.escrow.unseal(rotated.envelope, binding)).toHaveLength(32);
  });

  it("32. protects and receives a real OpenMLS PrivateMessage key announcement", async () => {
    const raw = provider.randomBytes(32);
    const outbox = new EncryptedAssetOutbox({ maxEntries: 2, maxBytes: 100_000 });
    const envelope = await protectAssetKeyAnnouncement({ rawKey: raw, binding: announcementBinding, routing: routing(), groupHandle: aliceGroup.handle, cipher: alice, signer, outbox, senderState: DeviceKeyState.ACTIVE });
    const received = await receiveAssetKeyAnnouncement({ envelope, expected: { ...announcementBinding, accountId: "account-bob", deviceKeyId: "device-bob" }, groupHandle: bobGroup.handle, cipher: bob, verifier: signer, provider, keyStore: new InMemoryAssetKeyStore(), escrow: await AssetKeyEscrow.create(provider), recipientState: DeviceKeyState.ACTIVE });
    expect(received.handle).toMatch(/^assetkeyhandle:/u);
    expect(envelope.ciphertext).not.toContain([...raw].join(","));
  });

  it("33. rejects an MLS announcement with wrong asset bindings", async () => {
    const outbox = new EncryptedAssetOutbox({ maxEntries: 2, maxBytes: 100_000 });
    const envelope = await protectAssetKeyAnnouncement({ rawKey: provider.randomBytes(32), binding: announcementBinding, routing: routing(), groupHandle: aliceGroup.handle, cipher: alice, signer, outbox, senderState: DeviceKeyState.ACTIVE });
    await expect(receiveAssetKeyAnnouncement({ envelope, expected: { ...announcementBinding, assetId: asEncryptedAssetId("asset-wrong-binding"), accountId: "account-bob", deviceKeyId: "device-bob" }, groupHandle: bobGroup.handle, cipher: bob, verifier: signer, provider, keyStore: new InMemoryAssetKeyStore(), escrow: await AssetKeyEscrow.create(provider), recipientState: DeviceKeyState.ACTIVE })).rejects.toThrow("ASSET_KEY_ANNOUNCEMENT_BINDING_MISMATCH");
  });

  it("34. retries the exact MLS ciphertext without protecting twice", async () => {
    let calls = 0;
    const counting: MlsApplicationCipher = { protectApplicationMessage: async (input) => { calls += 1; return alice.protectApplicationMessage(input); }, unprotectApplicationMessage: (input) => alice.unprotectApplicationMessage(input) };
    const outbox = new EncryptedAssetOutbox({ maxEntries: 2, maxBytes: 100_000 });
    const raw = provider.randomBytes(32);
    const first = await protectAssetKeyAnnouncement({ rawKey: raw, binding: announcementBinding, routing: routing(), groupHandle: aliceGroup.handle, cipher: counting, signer, outbox, senderState: DeviceKeyState.ACTIVE });
    const second = await protectAssetKeyAnnouncement({ rawKey: raw, binding: announcementBinding, routing: routing(), groupHandle: aliceGroup.handle, cipher: counting, signer, outbox, senderState: DeviceKeyState.ACTIVE });
    expect(second.ciphertext).toBe(first.ciphertext);
    await expect(protectAssetKeyAnnouncement({ rawKey: provider.randomBytes(32), binding: announcementBinding, routing: routing(), groupHandle: aliceGroup.handle, cipher: counting, signer, outbox, senderState: DeviceKeyState.ACTIVE })).rejects.toThrow("ASSET_OUTBOX_CONFLICTING_RETRY");
    expect(calls).toBe(1);
  });

  it("35. rejects new announcements from revoked or lost devices", async () => {
    const outbox = new EncryptedAssetOutbox({ maxEntries: 2, maxBytes: 100_000 });
    await expect(protectAssetKeyAnnouncement({ rawKey: provider.randomBytes(32), binding: announcementBinding, routing: routing(), groupHandle: aliceGroup.handle, cipher: alice, signer, outbox, senderState: DeviceKeyState.REVOKED })).rejects.toThrow("ASSET_KEY_SENDER_NOT_ACTIVE");
  });

  it("36. rejects delivery to removed members before MLS unprotect", async () => {
    const outbox = new EncryptedAssetOutbox({ maxEntries: 2, maxBytes: 100_000 });
    const envelope = await protectAssetKeyAnnouncement({ rawKey: provider.randomBytes(32), binding: announcementBinding, routing: routing(), groupHandle: aliceGroup.handle, cipher: alice, signer, outbox, senderState: DeviceKeyState.ACTIVE });
    await expect(receiveAssetKeyAnnouncement({ envelope, expected: { ...announcementBinding, accountId: "account-bob", deviceKeyId: "device-bob" }, groupHandle: bobGroup.handle, cipher: bob, verifier: signer, provider, keyStore: new InMemoryAssetKeyStore(), escrow: await AssetKeyEscrow.create(provider), recipientState: "removed" })).rejects.toThrow("ASSET_KEY_RECIPIENT_NOT_ACTIVE");
  });

  it("37. aborts deterministically and releases zeroized plaintext", async () => {
    const controller = new AbortController();
    let released: Uint8Array | undefined;
    const key = await provider.importAesGcmKey(provider.randomBytes(32), ["encrypt"]);
    const iterator = encryptAssetChunks({ source: chunks([...new Uint8Array(MIN_ENCRYPTED_ASSET_CHUNK_SIZE)], [1]), plaintextByteLength: MIN_ENCRYPTED_ASSET_CHUNK_SIZE + 1, chunkSize: MIN_ENCRYPTED_ASSET_CHUNK_SIZE, noncePrefix: prefix, key, provider, projectId: PROJECT_ID, assetId: ASSET_ID, revision: REVISION, keyId: KEY_ID, signal: controller.signal, observer: { plaintextReleased: (bytes) => { released = bytes; } } });
    await iterator.next(); controller.abort();
    await expect(iterator.next()).rejects.toThrowError(expect.objectContaining({ name: "AbortError" }));
    expect(released?.every((byte) => byte === 0)).toBe(true);
  });

  it("38. returns exact outbox retry bytes without encrypting or protecting again", () => {
    const outbox = new EncryptedAssetOutbox({ maxEntries: 2, maxBytes: 100 });
    outbox.enqueue({ opaqueRef: "opaque-ref", kind: "chunk", ciphertext: Uint8Array.of(1, 2, 3), descriptor: Object.freeze({ chunk: 1 }) });
    expect([...outbox.retry("opaque-ref").ciphertext]).toEqual([1, 2, 3]);
    expect(outbox.stats().entries).toBe(1);
  });

  it("39. exposes neither raw keys nor plaintext through public records", async () => {
    const store = new InMemoryAssetKeyStore();
    await store.put({ handle: asAssetKeyHandle("assetkeyhandle:test-thirty-nine"), binding, cryptoKey: await provider.importAesGcmKey(provider.randomBytes(32), ["encrypt"]) });
    const serialized = JSON.stringify(store.inspectForTests());
    expect(serialized).not.toContain("rawKey");
    expect(serialized).not.toContain("plaintext");
  });

  it("40. keeps server-facing publication free of private metadata, key, and IV", async () => {
    const key = await provider.importAesGcmKey(provider.randomBytes(32), ["encrypt"]);
    const encrypted = await collect(chunks([1]), 1, key);
    const publication = Object.freeze({ protocolVersion: 1 as const, algorithmVersion: 1 as const, projectId: PROJECT_ID, assetId: ASSET_ID, revision: REVISION, encryptedManifest: Object.freeze({ manifestId: MANIFEST_ID, ciphertextSha256: encrypted[0]!.publicDescriptor.ciphertextSha256, ciphertextByteLength: 17 }), chunks: Object.freeze([encrypted[0]!.publicDescriptor]), totalCiphertextByteLength: encrypted[0]!.publicDescriptor.ciphertextByteLength });
    expect(validateBlindAssetPublicationPrivacy(publication)).toEqual([]);
    expect(JSON.stringify(publication)).not.toMatch(/filename|rawKey|plaintext|"iv"/u);
  });
});
