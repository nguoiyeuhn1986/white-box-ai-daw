/**
 * Phase 6.2 — Loop range validation and wrap semantics (Rational musical boundaries).
 */

import type { MeasureId } from "@/types/orchestralScore";
import type { TimelineDurationTopology } from "@/lib/structuralEditing/timelineTypes";
import { comparePositionsCanonical } from "@/lib/fullScoreGeneration/fingerprint";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  type PlaybackDiagnostic,
} from "./diagnostics";
import type { PlaybackLoopRange } from "./types";
import type { PlaybackTempoMap } from "./tempoMapTypes";
import {
  offsetFromGlobalPosition,
  scorePositionToSeconds,
} from "./timeConversion";

export function validatePlaybackLoopRange(input: {
  loop: PlaybackLoopRange;
  topology: TimelineDurationTopology;
  tempoMap: PlaybackTempoMap;
  measureOrder: readonly MeasureId[];
}): { ok: boolean; diagnostics: readonly PlaybackDiagnostic[] } {
  const diagnostics: PlaybackDiagnostic[] = [];
  const order = input.measureOrder.map(String);
  const cmp = comparePositionsCanonical(input.loop.start, input.loop.end, order);
  if (cmp >= 0) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_LOOP_RANGE_INVALID,
        "error",
        "Loop end must be after loop start",
        [String(input.loop.start.measureId), String(input.loop.end.measureId)]
      )
    );
    return { ok: false, diagnostics };
  }

  const startOff = offsetFromGlobalPosition(input.loop.start, input.topology);
  const endOff = offsetFromGlobalPosition(input.loop.end, input.topology);
  if (!startOff || !endOff) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_LOOP_RANGE_INVALID,
        "error",
        "Loop boundaries could not be resolved on timeline",
        []
      )
    );
    return { ok: false, diagnostics };
  }

  const startSec = scorePositionToSeconds(input.tempoMap, startOff);
  const endSec = scorePositionToSeconds(input.tempoMap, endOff);
  if (endSec <= startSec) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_LOOP_RANGE_INVALID,
        "error",
        "Loop span must have positive duration in score time",
        []
      )
    );
    return { ok: false, diagnostics };
  }

  return { ok: true, diagnostics };
}

/** Increments when loop wrap occurs — scheduling uses epoch to suppress duplicate attacks. */
export function nextLoopEpoch(current: number, wrapped: boolean): number {
  return wrapped ? current + 1 : current;
}
