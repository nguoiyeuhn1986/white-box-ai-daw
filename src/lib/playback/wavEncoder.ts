/**
 * Phase 6.8 — Pure WAV encoder for offline render output.
 */

import type { OfflineAudioBitDepth } from "./offlineRenderTypes";
import type { StereoPcmBuffer } from "./pcmBufferTypes";

function writeString(view: DataView, offset: number, value: string): void {
  for (let i = 0; i < value.length; i++) {
    view.setUint8(offset + i, value.charCodeAt(i));
  }
}

function clampSample(sample: number): number {
  if (!Number.isFinite(sample)) return 0;
  return Math.max(-1, Math.min(1, sample));
}

function writePcmSample(
  view: DataView,
  offset: number,
  sample: number,
  bitDepth: OfflineAudioBitDepth
): number {
  const clamped = clampSample(sample);
  if (bitDepth === 16) {
    const intSample =
      clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    view.setInt16(offset, intSample, true);
    return 2;
  }
  if (bitDepth === 24) {
    const intSample = Math.round(clamped * 0x7fffff);
    const normalized = intSample < 0 ? intSample + 0x1000000 : intSample;
    view.setUint8(offset, normalized & 0xff);
    view.setUint8(offset + 1, (normalized >> 8) & 0xff);
    view.setUint8(offset + 2, (normalized >> 16) & 0xff);
    return 3;
  }
  view.setFloat32(offset, clamped, true);
  return 4;
}

export function encodeStereoBufferToWav(input: {
  buffer: StereoPcmBuffer;
  bitDepth: OfflineAudioBitDepth;
}): Uint8Array {
  const { buffer, bitDepth } = input;
  const numChannels = 2;
  const sampleRate = buffer.sampleRate;
  const bytesPerSample = bitDepth === 16 ? 2 : bitDepth === 24 ? 3 : 4;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = buffer.frameCount * blockAlign;
  const headerSize = 44;
  const arrayBuffer = new ArrayBuffer(headerSize + dataSize);
  const view = new DataView(arrayBuffer);
  const audioFormat = bitDepth === 32 ? 3 : 1;

  writeString(view, 0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeString(view, 8, "WAVE");
  writeString(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, audioFormat, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth === 32 ? 32 : bitDepth, true);
  writeString(view, 36, "data");
  view.setUint32(40, dataSize, true);

  let offset = headerSize;
  for (let frame = 0; frame < buffer.frameCount; frame++) {
    offset += writePcmSample(view, offset, buffer.left[frame] ?? 0, bitDepth);
    offset += writePcmSample(view, offset, buffer.right[frame] ?? 0, bitDepth);
  }

  return new Uint8Array(arrayBuffer);
}

export function wavFrameCountFromBytes(
  data: Uint8Array,
  bitDepth: OfflineAudioBitDepth
): number {
  const bytesPerSample = bitDepth === 16 ? 2 : bitDepth === 24 ? 3 : 4;
  const dataSize = data.length - 44;
  return Math.floor(dataSize / (2 * bytesPerSample));
}
