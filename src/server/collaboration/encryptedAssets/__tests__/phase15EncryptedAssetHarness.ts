import { webcrypto } from "node:crypto";

import { DeviceKeyState } from "@/lib/collaboration/deviceTrust";
import {
  AssetEncryptionSession,
  AssetKeyEscrow,
  DEFAULT_MEDIA_DECODE_SAFETY_POLICY,
  EncryptedAssetOutbox,
  EncryptedAssetPlaybackBridge,
  EncryptedAssetResolver,
  InMemoryAssetKeyStore,
  InMemoryCiphertextChunkCache,
  MIN_ENCRYPTED_ASSET_CHUNK_SIZE,
  WebCryptoAssetCipher,
  asEncryptedAssetId,
  asEncryptedAssetKeyId,
  asEncryptedAssetManifestId,
  asEncryptedAssetRevision,
  assetKeyAnnouncementOperationId,
  createEncryptedAssetReference,
  receiveAssetKeyAnnouncement,
  type AssetKeyAnnouncementBinding,
  type EncryptedAssetMediaDecoder,
  type EncryptedAssetPlaybackTarget,
  type EncryptedAssetResolutionContext,
  type LocalPlaintextAssetMetadata,
} from "@/lib/collaboration/encryptedAssets";
import {
  EncryptedAssetDownloadService,
  EncryptedAssetGarbageCollectionCoordinator,
  EncryptedAssetUploadService,
  InMemoryEncryptedAssetRepository,
  InMemoryEncryptedChunkBlobStore,
  type DurableEncryptedAssetPublication,
  type EncryptedAssetAuthorization,
} from "@/server/collaboration/encryptedAssets";
import {
  PHASE14_ACCOUNT,
  PHASE14_ACTOR,
  PHASE14_PROJECT,
  PHASE14_SESSION,
  createPhase14MlsE2eeHarness,
  phase14Operation,
} from "../../__tests__/phase14MlsE2eeHarness";

Object.defineProperty(globalThis, "crypto", { configurable: true, value: webcrypto });
Object.defineProperty(globalThis, "CryptoKey", { configurable: true, value: webcrypto.CryptoKey });

export const PHASE15_NOW = 1_860_000_000_000;

export function createSeededPhase15Data(seed: number) {
  let state = seed >>> 0;
  return {
    next() {
      state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
      return state;
    },
    bytes(length: number) {
      const output = new Uint8Array(length);
      for (let index = 0; index < length; index += 1) output[index] = this.next() & 0xff;
      return output;
    },
  };
}

function stream(bytes: Uint8Array, pieceSize = 8_191): AsyncIterable<Uint8Array> {
  return {
    async *[Symbol.asyncIterator]() {
      for (let offset = 0; offset < bytes.byteLength; offset += pieceSize) {
        yield bytes.slice(offset, Math.min(offset + pieceSize, bytes.byteLength));
      }
    },
  };
}

async function collect(bytes: AsyncIterable<Uint8Array>): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let length = 0;
  for await (const part of bytes) { parts.push(Uint8Array.from(part)); length += part.byteLength; }
  const output = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) { output.set(part, offset); part.fill(0); offset += part.byteLength; }
  return output;
}

export async function createPhase15EncryptedAssetHarness(input?: { revision?: number; seed?: number }) {
  let clock = PHASE15_NOW;
  let nextSession = 1;
  const revision = asEncryptedAssetRevision(input?.revision ?? 1);
  const random = createSeededPhase15Data(input?.seed ?? 0x155);
  const plaintext = random.bytes(MIN_ENCRYPTED_ASSET_CHUNK_SIZE + 37);
  const assetId = asEncryptedAssetId("phase15-asset");
  const keyId = asEncryptedAssetKeyId(`phase15-key-${String(revision)}`);
  const manifestId = asEncryptedAssetManifestId(`phase15-manifest-${String(revision)}`);
  const provider = new WebCryptoAssetCipher();
  const mls = await createPhase14MlsE2eeHarness();
  const senderKeyStore = new InMemoryAssetKeyStore();
  const peerKeyStore = new InMemoryAssetKeyStore();
  const senderEscrow = await AssetKeyEscrow.create(provider);
  const peerEscrow = await AssetKeyEscrow.create(provider);
  const outbox = new EncryptedAssetOutbox({ maxEntries: 16, maxBytes: 4 * 1024 * 1024 });
  const announcementBinding: AssetKeyAnnouncementBinding = Object.freeze({
    projectId: PHASE14_PROJECT,
    assetId,
    revision,
    keyId,
    groupId: mls.aliceGroup.groupId,
    epoch: mls.routing(phase14Operation(1)).epoch,
  });
  const senderBinding = Object.freeze({
    accountId: PHASE14_ACCOUNT,
    deviceKeyId: String(mls.alice.device.keyId),
    projectId: PHASE14_PROJECT,
    assetId,
    revision,
    keyId,
  });
  const routing = Object.freeze({
    ...mls.routing(phase14Operation(1)),
    operationId: assetKeyAnnouncementOperationId(announcementBinding),
    deviceKeyId: mls.alice.device.keyId,
    epoch: announcementBinding.epoch,
  });
  const encryptionSession = await AssetEncryptionSession.create({
    provider,
    keyStore: senderKeyStore,
    escrow: senderEscrow,
    binding: senderBinding,
    announcementBinding,
    routing,
    groupHandle: mls.aliceGroup.handle,
    cipher: mls.alice.client,
    signer: mls.alice.device.signer,
    outbox,
    senderState: DeviceKeyState.ACTIVE,
  });
  const peerBinding = Object.freeze({
    ...senderBinding,
    deviceKeyId: String(mls.bob.device.keyId),
  });
  const receivedKey = await receiveAssetKeyAnnouncement({
    envelope: encryptionSession.announcement,
    expected: Object.freeze({
      ...announcementBinding,
      accountId: PHASE14_ACCOUNT,
      deviceKeyId: String(mls.bob.device.keyId),
    }),
    groupHandle: mls.bobGroup.handle,
    cipher: mls.bob.client,
    verifier: mls.alice.device.signer,
    provider,
    keyStore: peerKeyStore,
    escrow: peerEscrow,
    recipientState: DeviceKeyState.ACTIVE,
  });
  const metadata: LocalPlaintextAssetMetadata = Object.freeze({
    filename: "private/phase15.wav",
    mediaType: "audio/wav",
    codec: "pcm",
    durationMs: 1,
    sampleRateHz: 1_000,
    channelCount: 2,
    plaintextByteLength: plaintext.byteLength,
  });
  const encrypted = await encryptionSession.encrypt({
    source: stream(plaintext),
    metadata,
    manifestId,
    chunkSize: MIN_ENCRYPTED_ASSET_CHUNK_SIZE,
  });

  const repository = new InMemoryEncryptedAssetRepository();
  const blobStore = new InMemoryEncryptedChunkBlobStore();
  const uploadService = new EncryptedAssetUploadService({
    repository,
    blobStore,
    now: () => clock,
    createSessionId: () => `phase15-upload-${String(nextSession++)}`,
  });
  const authorization: EncryptedAssetAuthorization = Object.freeze({
    accountId: PHASE14_ACCOUNT,
    actorId: PHASE14_ACTOR,
    deviceKeyId: String(mls.alice.device.keyId),
    projectId: String(PHASE14_PROJECT),
    collaborationSessionId: String(PHASE14_SESSION),
    deviceKeyState: DeviceKeyState.ACTIVE,
    projectAuthorized: true,
  });
  const uploadSession = await uploadService.initialize({
    authorization,
    descriptor: encrypted.publication,
    idempotencyKey: `phase15-${String(revision)}`,
  });
  for (const descriptor of encrypted.publication.chunks) {
    const entry = outbox.find(descriptor.chunkId)!;
    await uploadService.upload({
      sessionId: uploadSession.sessionId,
      authorization,
      kind: "chunk",
      chunkIndex: descriptor.chunkIndex,
      opaqueId: descriptor.chunkId,
      ciphertextSha256: descriptor.ciphertextSha256,
      ciphertextByteLength: descriptor.ciphertextByteLength,
      source: stream(entry.ciphertext),
    });
  }
  await uploadService.upload({
    sessionId: uploadSession.sessionId,
    authorization,
    kind: "manifest",
    opaqueId: manifestId,
    ciphertextSha256: encrypted.publication.encryptedManifest.ciphertextSha256,
    ciphertextByteLength: encrypted.publication.encryptedManifest.ciphertextByteLength,
    source: stream(encrypted.encryptedManifestCiphertext),
  });
  const publication = await uploadService.finalize({ sessionId: uploadSession.sessionId, authorization });
  const downloadService = new EncryptedAssetDownloadService({ repository, blobStore });
  const peerAuthorization: EncryptedAssetAuthorization = Object.freeze({
    ...authorization,
    deviceKeyId: String(mls.bob.device.keyId),
  });
  const cache = new InMemoryCiphertextChunkCache({ quotaBytes: 4 * 1024 * 1024, now: () => clock });
  const downloads: string[] = [];
  let offline = false;
  const downloader = {
    async download(request: { projectId: string; publicationId: string; opaqueId: string; signal?: AbortSignal }) {
      if (offline) throw new Error("OFFLINE");
      downloads.push(request.opaqueId);
      return downloadService.open({
        publicationId: request.publicationId as typeof publication.publicationId,
        authorization: { ...peerAuthorization, projectId: request.projectId },
        opaqueId: request.opaqueId,
        ...(request.signal ? { signal: request.signal } : {}),
      });
    },
  };
  const reannouncements: string[] = [];
  const resolver = new EncryptedAssetResolver({
    provider,
    keyStore: peerKeyStore,
    cache,
    downloader,
    reannouncement: { async request(request) { reannouncements.push(request.reason); } },
    mediaPolicy: DEFAULT_MEDIA_DECODE_SAFETY_POLICY,
    now: () => clock,
  });
  const reference = createEncryptedAssetReference({
    projectId: PHASE14_PROJECT,
    assetId,
    revision,
    publicationId: publication.publicationId,
    encryptedManifestRef: manifestId,
    encryptedManifestSha256: encrypted.publication.encryptedManifest.ciphertextSha256,
    keyId,
  });
  const context: EncryptedAssetResolutionContext = Object.freeze({
    accountId: PHASE14_ACCOUNT,
    deviceKeyId: String(mls.bob.device.keyId),
    projectId: String(PHASE14_PROJECT),
    projectAuthorized: true,
    deviceState: DeviceKeyState.ACTIVE,
  });
  const decodedInputs: Uint8Array[] = [];
  const decoder: EncryptedAssetMediaDecoder = {
    mode: "streaming",
    async decode({ bytes }) {
      decodedInputs.push(await collect(bytes));
      return Object.freeze({ left: new Float32Array(1), right: new Float32Array(1), frameCount: 1, sampleRate: 1_000 });
    },
  };
  const attached: string[] = [];
  const stopped: string[] = [];
  const unavailable: string[] = [];
  const target: EncryptedAssetPlaybackTarget = {
    attachValidatedAsset: ({ voiceKey }) => { attached.push(voiceKey); },
    stopAsset: (voiceKey) => { stopped.push(voiceKey); },
    markAssetUnavailable: ({ code }) => { unavailable.push(code); },
  };
  const playback = new EncryptedAssetPlaybackBridge({ resolver, decoder, target, policy: DEFAULT_MEDIA_DECODE_SAFETY_POLICY });
  const gc = new EncryptedAssetGarbageCollectionCoordinator({ repository, blobStore, now: () => clock });

  return {
    mls, provider, random, plaintext, assetId, keyId, manifestId, metadata,
    senderKeyStore, peerKeyStore, senderEscrow, peerEscrow, peerBinding,
    outbox, announcementBinding, encryptionSession, receivedKey, encrypted,
    repository, blobStore, uploadService, downloadService, authorization,
    peerAuthorization, uploadSession, publication, cache, downloads, resolver,
    reference, context, reannouncements, decodedInputs, attached, stopped,
    unavailable, playback, gc,
    setOffline(value: boolean) { offline = value; },
    advanceClock(delta: number) { clock += delta; return clock; },
    now() { return clock; },
    async resolveBytes() {
      const resolved = await resolver.resolve({ reference, context });
      try { return await collect(resolved.plaintext); } finally { resolved.release(); }
    },
    async tombstone(): Promise<DurableEncryptedAssetPublication | undefined> {
      return uploadService.tombstonePublication({ publicationId: publication.publicationId, authorization });
    },
    async dispose() {
      await playback.dispose();
      await encryptionSession.dispose();
      outbox.cancel();
      plaintext.fill(0);
      for (const bytes of decodedInputs) bytes.fill(0);
      mls.alice.client.disposeGroup(mls.aliceGroup.handle);
      mls.bob.client.disposeGroup(mls.bobGroup.handle);
    },
  };
}
