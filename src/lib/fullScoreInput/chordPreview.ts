/**
 * Phase 3C.6 — Ephemeral chord pitch preview (pure).
 *
 * Preview never mutates canonical score / tracks. Commit builds one chord command.
 */

import { fullScorePitchToString } from "./durationPitch";
import type { FullScorePitchInput } from "./types";

export type FullScoreChordPreviewState = {
  pitches: readonly FullScorePitchInput[];
  revision: number;
};

export function createEmptyFullScoreChordPreview(): FullScoreChordPreviewState {
  return Object.freeze({
    pitches: Object.freeze([] as FullScorePitchInput[]),
    revision: 0,
  });
}

function pitchKey(pitch: FullScorePitchInput): string | null {
  return fullScorePitchToString(pitch);
}

/**
 * Accumulate a pitch at the chord anchor. Duplicate pitch spellings are ignored.
 */
export function accumulateFullScoreChordPreviewPitch(
  preview: Readonly<FullScoreChordPreviewState>,
  pitch: FullScorePitchInput
): FullScoreChordPreviewState {
  const key = pitchKey(pitch);
  if (!key) return preview as FullScoreChordPreviewState;
  const existing = new Set(
    preview.pitches.map((p) => pitchKey(p)).filter(Boolean)
  );
  if (existing.has(key)) return preview as FullScoreChordPreviewState;
  return Object.freeze({
    pitches: Object.freeze([...preview.pitches, Object.freeze({ ...pitch })]),
    revision: preview.revision + 1,
  });
}

export function cancelFullScoreChordPreview(
  preview: Readonly<FullScoreChordPreviewState>
): FullScoreChordPreviewState {
  if (preview.pitches.length === 0) {
    return preview as FullScoreChordPreviewState;
  }
  return Object.freeze({
    pitches: Object.freeze([] as FullScorePitchInput[]),
    revision: preview.revision + 1,
  });
}

export function canCommitFullScoreChordPreview(
  preview: Readonly<FullScoreChordPreviewState>
): boolean {
  return preview.pitches.length >= 2;
}
