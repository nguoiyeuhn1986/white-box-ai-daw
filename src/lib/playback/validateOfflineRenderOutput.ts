/**
 * Phase 6.8 — Validate offline render PCM output.
 */

import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  type PlaybackDiagnostic,
} from "./diagnostics";
import { validateStereoBuffer, type StereoPcmBuffer } from "./pcmBufferTypes";

export function validateOfflineRenderBuffer(input: {
  buffer: StereoPcmBuffer;
  expectedFrameCount: number;
  expectedSampleRate: number;
}): readonly PlaybackDiagnostic[] {
  const diagnostics: PlaybackDiagnostic[] = [];

  if (input.buffer.frameCount !== input.expectedFrameCount) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_OUTPUT_INVALID,
        "error",
        `Frame count mismatch: expected ${input.expectedFrameCount}, got ${input.buffer.frameCount}`,
        []
      )
    );
  }

  if (input.buffer.sampleRate !== input.expectedSampleRate) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_OUTPUT_INVALID,
        "error",
        `Sample rate mismatch: expected ${input.expectedSampleRate}, got ${input.buffer.sampleRate}`,
        []
      )
    );
  }

  if (!validateStereoBuffer(input.buffer)) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_OUTPUT_INVALID,
        "error",
        "Offline render buffer contains non-finite samples",
        []
      )
    );
  }

  return Object.freeze(diagnostics);
}
