import type { StereoPcmBuffer } from "@/lib/playback/pcmBufferTypes";
import { zeroize } from "./assetCryptoProvider";
import type {
  EncryptedAssetResolutionContext,
  EncryptedAssetResolver,
  ResolvedEncryptedAsset,
} from "./encryptedAssetResolver";
import type { EncryptedAssetReference } from "./encryptedAssetReference";
import {
  validateDecodedEncryptedAsset,
  type MediaDecodeSafetyPolicy,
} from "./mediaDecodeSafetyPolicy";

export type EncryptedAssetMediaDecoder = Readonly<{
  mode: "streaming";
  decode(input: {
    bytes: AsyncIterable<Uint8Array>;
    mediaType: string;
    codec: string;
    signal?: AbortSignal;
  }): Promise<StereoPcmBuffer>;
}> | Readonly<{
  mode: "whole-file-compatibility";
  decode(input: {
    bytes: Uint8Array;
    mediaType: string;
    codec: string;
    signal?: AbortSignal;
  }): Promise<StereoPcmBuffer>;
}>;

export interface EncryptedAssetPlaybackTarget {
  attachValidatedAsset(input: {
    voiceKey: string;
    reference: EncryptedAssetReference;
    decoded: StereoPcmBuffer;
  }): Promise<void> | void;
  stopAsset(voiceKey: string): Promise<void> | void;
  markAssetUnavailable(input: {
    voiceKey: string;
    reference: EncryptedAssetReference;
    code: string;
  }): Promise<void> | void;
}

type ActiveAsset = Readonly<{
  resolved: ResolvedEncryptedAsset;
  decoded: StereoPcmBuffer;
}>;

function disposeDecoded(decoded: StereoPcmBuffer): void {
  new Uint8Array(decoded.left.buffer, decoded.left.byteOffset, decoded.left.byteLength).fill(0);
  new Uint8Array(decoded.right.buffer, decoded.right.byteOffset, decoded.right.byteLength).fill(0);
}

async function collectCompatibilityBytes(
  stream: AsyncIterable<Uint8Array>,
  capBytes: number,
  signal?: AbortSignal
): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  let total = 0;
  try {
    for await (const part of stream) {
      if (signal?.aborted) throw new DOMException("Asset decode aborted", "AbortError");
      total += part.byteLength;
      if (total > capBytes) throw new Error("ASSET_WHOLE_FILE_COMPATIBILITY_CAP_EXCEEDED");
      parts.push(Uint8Array.from(part));
    }
    const output = new Uint8Array(total);
    let offset = 0;
    for (const part of parts) { output.set(part, offset); offset += part.byteLength; }
    return output;
  } finally {
    for (const part of parts) zeroize(part);
  }
}

export class EncryptedAssetPlaybackBridge {
  readonly #resolver: EncryptedAssetResolver;
  readonly #decoder: EncryptedAssetMediaDecoder;
  readonly #target: EncryptedAssetPlaybackTarget;
  readonly #policy: MediaDecodeSafetyPolicy;
  readonly #active = new Map<string, ActiveAsset>();
  readonly #pending = new Map<string, Promise<void>>();

  constructor(input: {
    resolver: EncryptedAssetResolver;
    decoder: EncryptedAssetMediaDecoder;
    target: EncryptedAssetPlaybackTarget;
    policy: MediaDecodeSafetyPolicy;
  }) {
    this.#resolver = input.resolver;
    this.#decoder = input.decoder;
    this.#target = input.target;
    this.#policy = input.policy;
  }

  play(input: {
    voiceKey: string;
    reference: EncryptedAssetReference;
    context: EncryptedAssetResolutionContext;
    signal?: AbortSignal;
  }): Promise<void> {
    const active = this.#active.get(input.voiceKey);
    if (active) {
      if (
        active.resolved.reference.publicationId === input.reference.publicationId &&
        active.resolved.reference.revision === input.reference.revision
      ) return Promise.resolve();
      return this.stop(input.voiceKey).then(() => this.play(input));
    }
    const existing = this.#pending.get(input.voiceKey);
    if (existing) return existing;
    const pending = this.#play(input).finally(() => this.#pending.delete(input.voiceKey));
    this.#pending.set(input.voiceKey, pending);
    return pending;
  }

  async #play(input: {
    voiceKey: string;
    reference: EncryptedAssetReference;
    context: EncryptedAssetResolutionContext;
    signal?: AbortSignal;
  }): Promise<void> {
    let resolved: ResolvedEncryptedAsset | undefined;
    let decoded: StereoPcmBuffer | undefined;
    try {
      resolved = await this.#resolver.resolve({
        reference: input.reference,
        context: input.context,
        ...(input.signal ? { signal: input.signal } : {}),
      });
      if (this.#decoder.mode === "streaming") {
        decoded = await this.#decoder.decode({
          bytes: resolved.plaintext,
          mediaType: resolved.metadata.mediaType,
          codec: resolved.metadata.codec,
          ...(input.signal ? { signal: input.signal } : {}),
        });
      } else {
        const bytes = await collectCompatibilityBytes(
          resolved.plaintext,
          this.#policy.wholeFileCompatibilityCapBytes,
          input.signal
        );
        try {
          decoded = await this.#decoder.decode({
            bytes,
            mediaType: resolved.metadata.mediaType,
            codec: resolved.metadata.codec,
            ...(input.signal ? { signal: input.signal } : {}),
          });
        } finally {
          zeroize(bytes);
        }
      }
      validateDecodedEncryptedAsset(decoded, resolved.metadata, this.#policy);
      await this.#target.attachValidatedAsset({
        voiceKey: input.voiceKey,
        reference: input.reference,
        decoded,
      });
      this.#active.set(input.voiceKey, Object.freeze({ resolved, decoded }));
    } catch (error) {
      if (decoded) disposeDecoded(decoded);
      resolved?.release();
      await this.#target.markAssetUnavailable({
        voiceKey: input.voiceKey,
        reference: input.reference,
        code: error instanceof Error ? error.message : "ASSET_UNAVAILABLE",
      });
      throw error;
    }
  }

  async stop(voiceKey: string): Promise<void> {
    const active = this.#active.get(voiceKey);
    if (!active) return;
    this.#active.delete(voiceKey);
    await this.#target.stopAsset(voiceKey);
    disposeDecoded(active.decoded);
    active.resolved.release();
  }

  async dispose(): Promise<void> {
    for (const voiceKey of [...this.#active.keys()]) await this.stop(voiceKey);
  }

  activeVoiceCount(): number { return this.#active.size; }
}
