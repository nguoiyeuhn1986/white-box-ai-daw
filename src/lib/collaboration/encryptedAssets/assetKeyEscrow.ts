import type { AssetCryptoProvider } from "./assetCryptoProvider";
import { zeroize } from "./assetCryptoProvider";
import type { AssetKeyBinding } from "./assetKeyStore";

export const ASSET_KEY_ESCROW_AAD_DOMAIN = "encrypted-asset-key-escrow-v1";

export type SealedAssetKeyEscrow = Readonly<{
  schemaVersion: 1;
  binding: AssetKeyBinding;
  iv: readonly number[];
  ciphertext: readonly number[];
}>;

function escrowAad(binding: AssetKeyBinding): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify({
      domain: ASSET_KEY_ESCROW_AAD_DOMAIN,
      accountId: binding.accountId,
      deviceKeyId: binding.deviceKeyId,
      projectId: binding.projectId,
      assetId: binding.assetId,
      revision: binding.revision,
      keyId: binding.keyId,
    })
  );
}

function sameBinding(left: AssetKeyBinding, right: AssetKeyBinding): boolean {
  return (
    left.accountId === right.accountId &&
    left.deviceKeyId === right.deviceKeyId &&
    left.projectId === right.projectId &&
    left.assetId === right.assetId &&
    left.revision === right.revision &&
    left.keyId === right.keyId
  );
}

export class AssetKeyEscrow {
  readonly #provider: AssetCryptoProvider;
  readonly #wrappingKey: CryptoKey;

  private constructor(provider: AssetCryptoProvider, wrappingKey: CryptoKey) {
    this.#provider = provider;
    this.#wrappingKey = wrappingKey;
  }

  static async create(provider: AssetCryptoProvider): Promise<AssetKeyEscrow> {
    return new AssetKeyEscrow(
      provider,
      await provider.generateAesGcmKey(["encrypt", "decrypt"])
    );
  }

  static fromWrappingKey(
    provider: AssetCryptoProvider,
    wrappingKey: CryptoKey
  ): AssetKeyEscrow {
    if (wrappingKey.extractable || wrappingKey.algorithm.name !== "AES-GCM") {
      throw new Error("ASSET_ESCROW_WRAPPING_KEY_INVALID");
    }
    return new AssetKeyEscrow(provider, wrappingKey);
  }

  async seal(
    rawKey: Uint8Array,
    binding: AssetKeyBinding
  ): Promise<SealedAssetKeyEscrow> {
    if (rawKey.byteLength !== 32) throw new Error("ASSET_KEY_LENGTH_INVALID");
    const iv = this.#provider.randomBytes(12);
    const ciphertext = await this.#provider.encryptAesGcm({
      key: this.#wrappingKey,
      iv,
      additionalData: escrowAad(binding),
      plaintext: rawKey,
    });
    return Object.freeze({
      schemaVersion: 1 as const,
      binding: Object.freeze({ ...binding }),
      iv: Object.freeze(Array.from(iv)),
      ciphertext: Object.freeze(Array.from(ciphertext)),
    });
  }

  async unseal(
    envelope: SealedAssetKeyEscrow,
    expected: AssetKeyBinding
  ): Promise<Uint8Array> {
    if (envelope.schemaVersion !== 1 || !sameBinding(envelope.binding, expected)) {
      throw new Error("ASSET_ESCROW_BINDING_MISMATCH");
    }
    const plaintext = await this.#provider.decryptAesGcm({
      key: this.#wrappingKey,
      iv: Uint8Array.from(envelope.iv),
      additionalData: escrowAad(expected),
      ciphertext: Uint8Array.from(envelope.ciphertext),
    });
    if (plaintext.byteLength !== 32) {
      zeroize(plaintext);
      throw new Error("ASSET_ESCROW_KEY_INVALID");
    }
    return plaintext;
  }

  async rotate(
    envelope: SealedAssetKeyEscrow,
    expected: AssetKeyBinding
  ): Promise<Readonly<{ escrow: AssetKeyEscrow; envelope: SealedAssetKeyEscrow }>> {
    const rawKey = await this.unseal(envelope, expected);
    try {
      const escrow = await AssetKeyEscrow.create(this.#provider);
      return Object.freeze({
        escrow,
        envelope: await escrow.seal(rawKey, expected),
      });
    } finally {
      zeroize(rawKey);
    }
  }
}
