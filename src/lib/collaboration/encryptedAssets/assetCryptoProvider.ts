export interface AssetCryptoProvider {
  randomBytes(length: number): Uint8Array;
  importAesGcmKey(
    rawKey: Uint8Array,
    usages: readonly KeyUsage[]
  ): Promise<CryptoKey>;
  generateAesGcmKey(usages: readonly KeyUsage[]): Promise<CryptoKey>;
  encryptAesGcm(input: {
    key: CryptoKey;
    iv: Uint8Array;
    additionalData: Uint8Array;
    plaintext: Uint8Array;
  }): Promise<Uint8Array>;
  decryptAesGcm(input: {
    key: CryptoKey;
    iv: Uint8Array;
    additionalData: Uint8Array;
    ciphertext: Uint8Array;
  }): Promise<Uint8Array>;
  sha256(bytes: Uint8Array): Promise<Uint8Array>;
}

export function zeroize(bytes: Uint8Array): void {
  bytes.fill(0);
}
