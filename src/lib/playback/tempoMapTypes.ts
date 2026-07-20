/**
 * Phase 6.2 — Playback tempo map (score offset ↔ wall-clock seconds).
 */

import type { ScoreEventId } from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";

export type PlaybackTempoCurve = "step" | "linear";

export type PlaybackTempoSegment = {
  start: GlobalRationalPosition;
  end?: GlobalRationalPosition;
  startScoreOffset: Rational;
  /** Exclusive end offset when `end` is set. */
  endScoreOffset?: Rational;
  startSeconds: number;
  beatsPerMinute: number;
  /** Whole-note duration of one metronome beat. */
  beatUnit: Rational;
  curve: PlaybackTempoCurve;
  /** Required for linear ramps — BPM at segment end. */
  endBeatsPerMinute?: number;
  sourceEventId?: ScoreEventId;
};

export type PlaybackTempoMap = {
  segments: readonly PlaybackTempoSegment[];
  sourceEventIds: readonly ScoreEventId[];
};

export function emptyPlaybackTempoMap(): PlaybackTempoMap {
  return Object.freeze({
    segments: Object.freeze([]),
    sourceEventIds: Object.freeze([]),
  });
}
