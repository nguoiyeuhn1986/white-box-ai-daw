import type { LocalPlaintextAssetMetadata } from "./types";
import type { StereoPcmBuffer } from "@/lib/playback/pcmBufferTypes";

export type MediaDecodeSafetyPolicy = Readonly<{
  allowedMediaTypes: readonly string[];
  allowedCodecs: readonly string[];
  maxDurationMs: number;
  maxChannelCount: number;
  maxSampleRateHz: number;
  maxDecodedFrames: number;
  maxDecodedBytes: number;
  wholeFileCompatibilityCapBytes: number;
  durationToleranceFrames: number;
}>;

export const DEFAULT_MEDIA_DECODE_SAFETY_POLICY: MediaDecodeSafetyPolicy = Object.freeze({
  allowedMediaTypes: Object.freeze(["audio/wav", "audio/flac", "audio/ogg", "audio/mpeg"]),
  allowedCodecs: Object.freeze(["pcm", "flac", "vorbis", "mp3"]),
  maxDurationMs: 6 * 60 * 60 * 1000,
  maxChannelCount: 8,
  maxSampleRateHz: 192_000,
  maxDecodedFrames: 192_000 * 6 * 60 * 60,
  maxDecodedBytes: 16 * 1024 * 1024 * 1024,
  wholeFileCompatibilityCapBytes: 256 * 1024 * 1024,
  durationToleranceFrames: 2,
});

export function sanitizeEncryptedAssetFilename(filename: string): string {
  const leaf = filename.replace(/\\/gu, "/").split("/").pop() ?? "asset";
  return leaf.replace(/[\u0000-\u001f<>:"|?*]/gu, "_").slice(0, 255) || "asset";
}

export function validateEncryptedAssetMediaMetadata(
  metadata: LocalPlaintextAssetMetadata,
  policy: MediaDecodeSafetyPolicy = DEFAULT_MEDIA_DECODE_SAFETY_POLICY
): LocalPlaintextAssetMetadata {
  const estimatedFrames = Math.ceil((metadata.durationMs / 1000) * metadata.sampleRateHz);
  if (
    !policy.allowedMediaTypes.includes(metadata.mediaType) ||
    !policy.allowedCodecs.includes(metadata.codec) ||
    !Number.isFinite(metadata.durationMs) ||
    metadata.durationMs <= 0 ||
    metadata.durationMs > policy.maxDurationMs ||
    !Number.isSafeInteger(metadata.channelCount) ||
    metadata.channelCount < 1 ||
    metadata.channelCount > policy.maxChannelCount ||
    !Number.isSafeInteger(metadata.sampleRateHz) ||
    metadata.sampleRateHz < 1 ||
    metadata.sampleRateHz > policy.maxSampleRateHz ||
    !Number.isSafeInteger(estimatedFrames) ||
    estimatedFrames > policy.maxDecodedFrames ||
    estimatedFrames * metadata.channelCount * Float32Array.BYTES_PER_ELEMENT >
      policy.maxDecodedBytes
  ) {
    throw new Error("ASSET_MEDIA_METADATA_UNSAFE");
  }
  return Object.freeze({ ...metadata, filename: sanitizeEncryptedAssetFilename(metadata.filename) });
}

export function validateDecodedEncryptedAsset(
  decoded: StereoPcmBuffer,
  metadata: LocalPlaintextAssetMetadata,
  policy: MediaDecodeSafetyPolicy = DEFAULT_MEDIA_DECODE_SAFETY_POLICY
): void {
  const expectedFrames = Math.round((metadata.durationMs / 1000) * metadata.sampleRateHz);
  if (
    decoded.sampleRate !== metadata.sampleRateHz ||
    metadata.channelCount > 2 ||
    decoded.left.length !== decoded.frameCount ||
    decoded.right.length !== decoded.frameCount ||
    decoded.frameCount > policy.maxDecodedFrames ||
    decoded.frameCount * 2 * Float32Array.BYTES_PER_ELEMENT > policy.maxDecodedBytes ||
    Math.abs(decoded.frameCount - expectedFrames) > policy.durationToleranceFrames ||
    decoded.left.some((sample) => !Number.isFinite(sample)) ||
    decoded.right.some((sample) => !Number.isFinite(sample))
  ) {
    throw new Error("ASSET_DECODED_MEDIA_MISMATCH");
  }
}
