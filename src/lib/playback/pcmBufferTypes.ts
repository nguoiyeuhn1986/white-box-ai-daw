/**
 * Phase 6.8 — Deterministic stereo PCM buffer helpers.
 */

export type StereoPcmBuffer = {
  readonly left: Float32Array;
  readonly right: Float32Array;
  readonly frameCount: number;
  readonly sampleRate: number;
};

export type StereoBufferAnalysis = {
  readonly left: number;
  readonly right: number;
  readonly clippingCount: number;
};

export const PCM_CLIP_THRESHOLD = 1;

export function createSilentStereoBuffer(input: {
  frameCount: number;
  sampleRate: number;
}): StereoPcmBuffer {
  return Object.freeze({
    left: new Float32Array(input.frameCount),
    right: new Float32Array(input.frameCount),
    frameCount: input.frameCount,
    sampleRate: input.sampleRate,
  });
}

export function analyzeStereoBuffer(buffer: StereoPcmBuffer): StereoBufferAnalysis {
  let peakLeft = 0;
  let peakRight = 0;
  let clippingCount = 0;
  for (let i = 0; i < buffer.frameCount; i++) {
    const l = buffer.left[i] ?? 0;
    const r = buffer.right[i] ?? 0;
    const absL = Math.abs(l);
    const absR = Math.abs(r);
    if (absL > peakLeft) peakLeft = absL;
    if (absR > peakRight) peakRight = absR;
    if (absL >= PCM_CLIP_THRESHOLD || absR >= PCM_CLIP_THRESHOLD) clippingCount += 1;
  }
  return Object.freeze({ left: peakLeft, right: peakRight, clippingCount });
}

export function measureStereoPeaks(buffer: StereoPcmBuffer): {
  left: number;
  right: number;
} {
  const analysis = analyzeStereoBuffer(buffer);
  return Object.freeze({ left: analysis.left, right: analysis.right });
}

export function mergeStereoPeaks(
  a: { left: number; right: number },
  b: { left: number; right: number }
): { left: number; right: number } {
  return Object.freeze({
    left: Math.max(a.left, b.left),
    right: Math.max(a.right, b.right),
  });
}

export function mergeClippingCounts(a: number, b: number): number {
  return a + b;
}

export function accumulateStereoBuffer(
  target: StereoPcmBuffer,
  source: StereoPcmBuffer,
  gainLeft = 1,
  gainRight = 1
): void {
  const frames = Math.min(target.frameCount, source.frameCount);
  for (let i = 0; i < frames; i++) {
    target.left[i] = (target.left[i] ?? 0) + (source.left[i] ?? 0) * gainLeft;
    target.right[i] =
      (target.right[i] ?? 0) + (source.right[i] ?? 0) * gainRight;
  }
}

export function applyPeakNormalization(buffer: StereoPcmBuffer): number {
  const analysis = analyzeStereoBuffer(buffer);
  const peak = Math.max(analysis.left, analysis.right);
  if (!Number.isFinite(peak) || peak <= 0) return 1;
  const scale = 1 / peak;
  for (let i = 0; i < buffer.frameCount; i++) {
    buffer.left[i] = (buffer.left[i] ?? 0) * scale;
    buffer.right[i] = (buffer.right[i] ?? 0) * scale;
  }
  return scale;
}

export function validateStereoBuffer(buffer: StereoPcmBuffer): boolean {
  if (buffer.left.length !== buffer.frameCount) return false;
  if (buffer.right.length !== buffer.frameCount) return false;
  for (let i = 0; i < buffer.frameCount; i++) {
    const l = buffer.left[i] ?? 0;
    const r = buffer.right[i] ?? 0;
    if (!Number.isFinite(l) || !Number.isFinite(r)) return false;
  }
  return true;
}

export function findSilenceTailFrames(
  buffer: StereoPcmBuffer,
  input: {
    rangeEndFrame: number;
    thresholdLinear: number;
    requiredQuietFrames: number;
    maximumTailFrames: number;
  }
): { tailFrames: number; timedOut: boolean } {
  const start = Math.max(0, input.rangeEndFrame);
  const maxEnd = Math.min(buffer.frameCount, start + input.maximumTailFrames);
  let quietRun = 0;
  let lastAudible = start;

  for (let frame = start; frame < maxEnd; frame++) {
    const l = Math.abs(buffer.left[frame] ?? 0);
    const r = Math.abs(buffer.right[frame] ?? 0);
    const audible = l > input.thresholdLinear || r > input.thresholdLinear;
    if (audible) {
      lastAudible = frame;
      quietRun = 0;
    } else {
      quietRun += 1;
      if (quietRun >= input.requiredQuietFrames) {
        return {
          tailFrames: frame - start - input.requiredQuietFrames + 1,
          timedOut: false,
        };
      }
    }
  }

  return {
    tailFrames: Math.max(0, lastAudible - start + input.requiredQuietFrames),
    timedOut: maxEnd - start >= input.maximumTailFrames,
  };
}
