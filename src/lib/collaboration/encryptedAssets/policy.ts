import {
  ENCRYPTED_ASSET_ALGORITHM_VERSION,
  ENCRYPTED_ASSET_PROTOCOL_VERSION,
  EncryptedAssetModelError,
  type BlindEncryptedAssetPublication,
  type EncryptedAssetValidationCode,
} from "./types";

export const BLIND_ASSET_PUBLICATION_FORBIDDEN_FIELDS = Object.freeze([
  "filename",
  "path",
  "codec",
  "mediaType",
  "duration",
  "durationMs",
  "sampleRate",
  "sampleRateHz",
  "channelCount",
  "waveform",
  "peaks",
  "plaintextByteLength",
  "localPlaintextSha256",
  "rawAssetKey",
  "assetKey",
  "keyHandle",
  "iv",
] as const);

function keysOf(value: unknown, output: string[] = []): readonly string[] {
  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      output.push(key);
      keysOf(child, output);
    }
  }
  return output;
}

export function validateBlindAssetPublicationPrivacy(
  publication: BlindEncryptedAssetPublication
): readonly EncryptedAssetValidationCode[] {
  const keys = new Set(keysOf(publication));
  const codes: EncryptedAssetValidationCode[] = [];
  if (
    BLIND_ASSET_PUBLICATION_FORBIDDEN_FIELDS.some((field) => keys.has(field))
  ) {
    codes.push("ASSET_PUBLICATION_PRIVATE_METADATA_FORBIDDEN");
  }
  if (["rawAssetKey", "assetKey", "keyHandle"].some((key) => keys.has(key))) {
    codes.push("ASSET_KEY_EXPOSURE_FORBIDDEN");
  }
  return Object.freeze(codes);
}

export function assertEncryptedAssetModelPolicy(input: {
  protocolVersion: number;
  algorithmVersion: number;
  totalChunkCount: number;
  candidate?: unknown;
}): void {
  if (
    input.protocolVersion !== ENCRYPTED_ASSET_PROTOCOL_VERSION ||
    input.algorithmVersion !== ENCRYPTED_ASSET_ALGORITHM_VERSION
  ) {
    throw new EncryptedAssetModelError("ASSET_PROTOCOL_DOWNGRADE_FORBIDDEN");
  }
  if (
    !Number.isSafeInteger(input.totalChunkCount) ||
    input.totalChunkCount < 1 ||
    input.totalChunkCount > 0x1_0000_0000
  ) {
    throw new EncryptedAssetModelError("ASSET_CHUNK_COUNT_OVERFLOW");
  }
  const candidateKeys = new Set(keysOf(input.candidate));
  if (
    ["rawAssetKey", "assetKey", "keyBytes", "keyMaterial"].some((key) =>
      candidateKeys.has(key)
    )
  ) {
    throw new EncryptedAssetModelError("ASSET_KEY_EXPOSURE_FORBIDDEN");
  }
}

export function canReceiveAssetKeyForNewRevision(
  deviceState: "active" | "retiring" | "revoked" | "lost"
): boolean {
  return deviceState === "active";
}
