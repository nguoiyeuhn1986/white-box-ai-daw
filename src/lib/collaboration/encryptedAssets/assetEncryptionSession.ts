import type { CollaborationProjectId } from "../types";
import type { DeviceKeyState } from "../deviceTrust";
import type {
  CanonicalPayloadSigner,
  EncryptedOperationRouting,
  MlsApplicationCipher,
} from "../e2ee";
import type { AssetCryptoProvider } from "./assetCryptoProvider";
import { zeroize } from "./assetCryptoProvider";
import {
  protectAssetKeyAnnouncement,
  type AssetKeyAnnouncementBinding,
  type ProtectedAssetKeyAnnouncement,
} from "./assetKeyAnnouncement";
import type { AssetKeyEscrow, SealedAssetKeyEscrow } from "./assetKeyEscrow";
import type { AssetKeyBinding, AssetKeyStore } from "./assetKeyStore";
import type { EncryptedAssetOutbox } from "./encryptedAssetOutbox";
import {
  createBlindEncryptedAssetPublication,
  createEncryptedAssetPrivateManifest,
} from "./manifest";
import { deriveAssetChunkNonce } from "./chunkAuthentication";
import {
  encryptAssetChunks,
  type AssetByteStream,
  type StreamingChunkObserver,
} from "./streamingChunkEncryptor";
import {
  ENCRYPTED_ASSET_PROTOCOL_VERSION,
  asAssetChunkIndex,
  asAssetKeyHandle,
  asCiphertextSha256,
  type AssetKeyHandle,
  type BlindEncryptedAssetPublication,
  type EncryptedAssetCiphertextChunk,
  type EncryptedAssetManifestId,
  type EncryptedAssetPrivateChunk,
  type LocalPlaintextAssetMetadata,
} from "./types";

export const ENCRYPTED_ASSET_MANIFEST_AAD_DOMAIN = "encrypted-asset-manifest-v1";
export const ENCRYPTED_ASSET_MANIFEST_NONCE_INDEX = 0xffff_ffff;

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function canonicalEncryptedAssetManifestAad(input: {
  binding: AssetKeyBinding;
  manifestId: EncryptedAssetManifestId;
}): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify({
      domain: ENCRYPTED_ASSET_MANIFEST_AAD_DOMAIN,
      protocolVersion: ENCRYPTED_ASSET_PROTOCOL_VERSION,
      projectId: input.binding.projectId,
      assetId: input.binding.assetId,
      revision: input.binding.revision,
      keyId: input.binding.keyId,
      manifestId: input.manifestId,
    })
  );
}

export type AssetEncryptionResult = Readonly<{
  keyHandle: AssetKeyHandle;
  publication: BlindEncryptedAssetPublication;
  encryptedManifestCiphertext: Uint8Array;
  announcement: ProtectedAssetKeyAnnouncement;
  sealedEscrow: SealedAssetKeyEscrow;
}>;

export class AssetEncryptionSession {
  readonly keyHandle: AssetKeyHandle;
  readonly announcement: ProtectedAssetKeyAnnouncement;
  readonly sealedEscrow: SealedAssetKeyEscrow;
  readonly #provider: AssetCryptoProvider;
  readonly #keyStore: AssetKeyStore;
  readonly #key: CryptoKey;
  readonly #binding: AssetKeyBinding;
  readonly #noncePrefix: Uint8Array;
  readonly #outbox: EncryptedAssetOutbox;
  #closed = false;

  private constructor(input: {
    keyHandle: AssetKeyHandle;
    announcement: ProtectedAssetKeyAnnouncement;
    sealedEscrow: SealedAssetKeyEscrow;
    provider: AssetCryptoProvider;
    keyStore: AssetKeyStore;
    key: CryptoKey;
    binding: AssetKeyBinding;
    noncePrefix: Uint8Array;
    outbox: EncryptedAssetOutbox;
  }) {
    this.keyHandle = input.keyHandle;
    this.announcement = input.announcement;
    this.sealedEscrow = input.sealedEscrow;
    this.#provider = input.provider;
    this.#keyStore = input.keyStore;
    this.#key = input.key;
    this.#binding = input.binding;
    this.#noncePrefix = input.noncePrefix;
    this.#outbox = input.outbox;
  }

  static async create(input: {
    provider: AssetCryptoProvider;
    keyStore: AssetKeyStore;
    escrow: AssetKeyEscrow;
    binding: AssetKeyBinding;
    announcementBinding: AssetKeyAnnouncementBinding;
    routing: EncryptedOperationRouting;
    groupHandle: string;
    cipher: MlsApplicationCipher;
    signer: CanonicalPayloadSigner;
    outbox: EncryptedAssetOutbox;
    senderState: DeviceKeyState;
  }): Promise<AssetEncryptionSession> {
    const rawKey = input.provider.randomBytes(32);
    let handle: AssetKeyHandle | undefined;
    try {
      const key = await input.provider.importAesGcmKey(rawKey, ["encrypt", "decrypt"]);
      handle = asAssetKeyHandle(`assetkeyhandle:${input.binding.keyId}`);
      const sealedEscrow = await input.escrow.seal(rawKey, input.binding);
      const announcement = await protectAssetKeyAnnouncement({
        rawKey,
        binding: input.announcementBinding,
        routing: input.routing,
        groupHandle: input.groupHandle,
        cipher: input.cipher,
        signer: input.signer,
        outbox: input.outbox,
        senderState: input.senderState,
      });
      await input.keyStore.put({
        handle,
        binding: input.binding,
        cryptoKey: key,
      });
      return new AssetEncryptionSession({
        keyHandle: handle,
        announcement,
        sealedEscrow,
        provider: input.provider,
        keyStore: input.keyStore,
        key,
        binding: input.binding,
        noncePrefix: input.provider.randomBytes(8),
        outbox: input.outbox,
      });
    } catch (error) {
      if (handle) await input.keyStore.delete(handle).catch(() => false);
      input.outbox.cancel();
      throw error;
    } finally {
      zeroize(rawKey);
    }
  }

  async encrypt(input: {
    source: AssetByteStream;
    metadata: LocalPlaintextAssetMetadata;
    manifestId: EncryptedAssetManifestId;
    chunkSize?: number;
    signal?: AbortSignal;
    observer?: StreamingChunkObserver;
  }): Promise<AssetEncryptionResult> {
    if (this.#closed) throw new Error("ASSET_ENCRYPTION_SESSION_CLOSED");
    const privateChunks: EncryptedAssetPrivateChunk[] = [];
    const publicChunks: EncryptedAssetCiphertextChunk[] = [];
    try {
      for await (const chunk of encryptAssetChunks({
        source: input.source,
        plaintextByteLength: input.metadata.plaintextByteLength,
        ...(input.chunkSize === undefined ? {} : { chunkSize: input.chunkSize }),
        noncePrefix: Array.from(this.#noncePrefix),
        key: this.#key,
        provider: this.#provider,
        projectId: this.#binding.projectId as CollaborationProjectId,
        assetId: this.#binding.assetId,
        revision: this.#binding.revision,
        keyId: this.#binding.keyId,
        ...(input.signal ? { signal: input.signal } : {}),
        ...(input.observer ? { observer: input.observer } : {}),
      })) {
        privateChunks.push(chunk.privateDescriptor);
        publicChunks.push(chunk.publicDescriptor);
        this.#outbox.enqueue({
          opaqueRef: chunk.publicDescriptor.chunkId,
          kind: "chunk",
          ciphertext: chunk.ciphertext,
          descriptor: chunk.publicDescriptor,
        });
      }
      const privateManifest = createEncryptedAssetPrivateManifest({
        projectId: this.#binding.projectId as CollaborationProjectId,
        assetId: this.#binding.assetId,
        revision: this.#binding.revision,
        keyId: this.#binding.keyId,
        manifestId: input.manifestId,
        localMetadata: input.metadata,
        chunks: privateChunks,
      });
      const serialized = new TextEncoder().encode(JSON.stringify(privateManifest));
      let encryptedManifestCiphertext: Uint8Array;
      try {
        const ciphertext = await this.#provider.encryptAesGcm({
          key: this.#key,
          iv: Uint8Array.from(
            deriveAssetChunkNonce(
              Array.from(this.#noncePrefix),
              asAssetChunkIndex(ENCRYPTED_ASSET_MANIFEST_NONCE_INDEX)
            )
          ),
          additionalData: canonicalEncryptedAssetManifestAad({ binding: this.#binding, manifestId: input.manifestId }),
          plaintext: serialized,
        });
        encryptedManifestCiphertext = new Uint8Array(
          this.#noncePrefix.byteLength + ciphertext.byteLength
        );
        encryptedManifestCiphertext.set(this.#noncePrefix, 0);
        encryptedManifestCiphertext.set(ciphertext, this.#noncePrefix.byteLength);
      } finally {
        zeroize(serialized);
      }
      const digest = await this.#provider.sha256(encryptedManifestCiphertext);
      const hash = asCiphertextSha256(`sha256-${hex(digest)}`);
      this.#outbox.enqueue({
        opaqueRef: input.manifestId,
        kind: "manifest",
        ciphertext: encryptedManifestCiphertext,
        descriptor: Object.freeze({
          manifestId: input.manifestId,
          ciphertextSha256: hash,
          ciphertextByteLength: encryptedManifestCiphertext.byteLength,
        }),
      });
      const publication = createBlindEncryptedAssetPublication({
        projectId: this.#binding.projectId as CollaborationProjectId,
        assetId: this.#binding.assetId,
        revision: this.#binding.revision,
        encryptedManifest: {
          manifestId: input.manifestId,
          ciphertextSha256: hash,
          ciphertextByteLength: encryptedManifestCiphertext.byteLength,
        },
        chunks: publicChunks,
      });
      this.#outbox.complete(publication);
      return Object.freeze({
        keyHandle: this.keyHandle,
        publication,
        encryptedManifestCiphertext,
        announcement: this.announcement,
        sealedEscrow: this.sealedEscrow,
      });
    } catch (error) {
      this.#outbox.cancel();
      await this.dispose();
      throw error;
    }
  }

  async dispose(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    zeroize(this.#noncePrefix);
    await this.#keyStore.delete(this.keyHandle);
  }
}
