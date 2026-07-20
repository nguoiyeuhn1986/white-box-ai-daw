/**
 * Phase 6.2 — Tempo map validation.
 */

import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  sortPlaybackDiagnostics,
  type PlaybackDiagnostic,
} from "./diagnostics";
import type { PlaybackTempoMap } from "./tempoMapTypes";

function compareOffsets(
  a: { numerator: number; denominator: number },
  b: { numerator: number; denominator: number }
): number {
  const cmp =
    a.numerator * b.denominator - b.numerator * a.denominator;
  if (cmp < 0) return -1;
  if (cmp > 0) return 1;
  return 0;
}

export function validateTempoMap(
  tempoMap: PlaybackTempoMap
): readonly PlaybackDiagnostic[] {
  const diagnostics: PlaybackDiagnostic[] = [];

  if (tempoMap.segments.length === 0) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_TEMPO_MAP_INVALID,
        "error",
        "Tempo map has no segments",
        []
      )
    );
    return sortPlaybackDiagnostics(diagnostics);
  }

  let prevEnd: ReturnType<typeof normalizeRational> | null = null;
  for (const segment of tempoMap.segments) {
    const start = normalizeRational(segment.startScoreOffset);
    if (segment.beatsPerMinute <= 0) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_TEMPO_EVENT_INVALID,
          "error",
          "Segment BPM must be positive",
          [String(segment.sourceEventId ?? "")]
        )
      );
    }
    if (prevEnd) {
      const cmpStart = compareOffsets(start, prevEnd);
      if (cmpStart > 0) {
        diagnostics.push(
          playbackDiagnostic(
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_TEMPO_MAP_GAP,
            "warning",
            "Gap between tempo segments",
            [String(segment.sourceEventId ?? "")]
          )
        );
      } else if (cmpStart < 0) {
        diagnostics.push(
          playbackDiagnostic(
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_TEMPO_MAP_OVERLAP,
            "warning",
            "Overlapping tempo segments",
            [String(segment.sourceEventId ?? "")]
          )
        );
      }
    }
    if (
      segment.curve === "linear" &&
      (segment.endBeatsPerMinute === undefined || !segment.endScoreOffset)
    ) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_TEMPO_EVENT_INVALID,
          "error",
          "Linear segment requires end BPM and end offset",
          [String(segment.sourceEventId ?? "")]
        )
      );
    }
    prevEnd = segment.endScoreOffset
      ? normalizeRational(segment.endScoreOffset)
      : start;
  }

  return sortPlaybackDiagnostics(diagnostics);
}
