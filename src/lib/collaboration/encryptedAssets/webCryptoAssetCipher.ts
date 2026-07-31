import type { AssetCryptoProvider } from "./assetCryptoProvider";
import { zeroize } from "./assetCryptoProvider";

function cryptoRuntime(): Crypto {
  const runtime = globalThis.crypto;
  if (!runtime?.subtle || typeof runtime.getRandomValues !== "function") {
    throw new Error("ASSET_WEBCRYPTO_UNAVAILABLE");
  }
  return runtime;
}

function aesGcmParams(
  iv: Uint8Array,
  additionalData: Uint8Array
): AesGcmParams {
  return {
    name: "AES-GCM",
    iv: Uint8Array.from(iv),
    additionalData: Uint8Array.from(additionalData),
    tagLength: 128,
  };
}

export class WebCryptoAssetCipher implements AssetCryptoProvider {
  randomBytes(length: number): Uint8Array {
    if (!Number.isSafeInteger(length) || length < 1 || length > 65_536) {
      throw new Error("ASSET_RANDOM_LENGTH_INVALID");
    }
    return cryptoRuntime().getRandomValues(new Uint8Array(length));
  }

  async importAesGcmKey(
    rawKey: Uint8Array,
    usages: readonly KeyUsage[]
  ): Promise<CryptoKey> {
    if (rawKey.byteLength !== 32) throw new Error("ASSET_KEY_LENGTH_INVALID");
    const copy = Uint8Array.from(rawKey);
    try {
      return await cryptoRuntime().subtle.importKey(
        "raw",
        copy,
        { name: "AES-GCM", length: 256 },
        false,
        [...usages]
      );
    } finally {
      zeroize(copy);
    }
  }

  async generateAesGcmKey(usages: readonly KeyUsage[]): Promise<CryptoKey> {
    return cryptoRuntime().subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      false,
      [...usages]
    );
  }

  async encryptAesGcm(input: {
    key: CryptoKey;
    iv: Uint8Array;
    additionalData: Uint8Array;
    plaintext: Uint8Array;
  }): Promise<Uint8Array> {
    const copy = Uint8Array.from(input.plaintext);
    try {
      return new Uint8Array(
        await cryptoRuntime().subtle.encrypt(
          aesGcmParams(input.iv, input.additionalData),
          input.key,
          copy
        )
      );
    } finally {
      zeroize(copy);
    }
  }

  async decryptAesGcm(input: {
    key: CryptoKey;
    iv: Uint8Array;
    additionalData: Uint8Array;
    ciphertext: Uint8Array;
  }): Promise<Uint8Array> {
    return new Uint8Array(
      await cryptoRuntime().subtle.decrypt(
        aesGcmParams(input.iv, input.additionalData),
        input.key,
        Uint8Array.from(input.ciphertext)
      )
    );
  }

  async sha256(bytes: Uint8Array): Promise<Uint8Array> {
    return new Uint8Array(
      await cryptoRuntime().subtle.digest("SHA-256", Uint8Array.from(bytes))
    );
  }
}
