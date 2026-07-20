/**
 * Phase 6.1 — Resolve playback range against timeline topology.
 */

import type { MeasureId } from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import {
  addRational,
  compareRational,
  normalizeRational,
  zeroOffset,
} from "@/lib/orchestralScore/position/rational";
import type { TimelineDurationTopology } from "@/lib/structuralEditing/timelineTypes";
import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import {
  convertGlobalPositionToAbsoluteRational,
} from "@/lib/structuralEditing/timelineRemap";
import { comparePositionsCanonical } from "@/lib/fullScoreGeneration/fingerprint";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  type PlaybackDiagnostic,
} from "./diagnostics";
import type {
  PlaybackRange,
  ResolvedPlaybackRange,
} from "./types";

function sortedMeasures(topology: TimelineDurationTopology) {
  return [...topology.measures].sort((a, b) => a.order - b.order);
}

function measureDownbeat(measureId: MeasureId): GlobalRationalPosition {
  return {
    measureId,
    position: zeroOffset(),
  };
}

function measureEndPosition(
  measureId: MeasureId,
  topology: TimelineDurationTopology
): GlobalRationalPosition | null {
  const entry = topology.measures.find(
    (m) => String(m.measureId) === String(measureId)
  );
  if (!entry) return null;
  return {
    measureId,
    position: normalizeRational(entry.duration),
  };
}

function endOfScore(topology: TimelineDurationTopology): GlobalRationalPosition | null {
  const measures = sortedMeasures(topology);
  const last = measures[measures.length - 1];
  if (!last) return null;
  return measureEndPosition(last.measureId, topology);
}

function toOffset(
  position: GlobalRationalPosition,
  topology: TimelineDurationTopology
): Rational | null {
  const result = convertGlobalPositionToAbsoluteRational(position, topology);
  return result.ok ? normalizeRational(result.absolute.absolute) : null;
}

export function resolvePlaybackRange(input: {
  range: PlaybackRange;
  topology: TimelineDurationTopology;
  measureOrder: readonly MeasureId[];
}): {
  resolved: ResolvedPlaybackRange | null;
  diagnostics: readonly PlaybackDiagnostic[];
} {
  const diagnostics: PlaybackDiagnostic[] = [];
  const { range, topology, measureOrder } = input;

  let start: GlobalRationalPosition | null = null;
  let end: GlobalRationalPosition | null = null;

  if (range.type === "fullScore") {
    const measures = sortedMeasures(topology);
    if (measures.length === 0) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_TIMELINE_INVALID,
          "error",
          "Timeline has no measures",
          []
        )
      );
      return { resolved: null, diagnostics };
    }
    start = measureDownbeat(measures[0]!.measureId);
    end = endOfScore(topology);
  } else if (range.type === "measureRange") {
    start = measureDownbeat(range.startMeasureId);
    end = measureEndPosition(range.endMeasureId, topology);
    if (!end) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_SOURCE_RANGE_INVALID,
          "error",
          `End measure "${String(range.endMeasureId)}" not found`,
          [String(range.endMeasureId)]
        )
      );
      return { resolved: null, diagnostics };
    }
    const startIdx = measureOrder.indexOf(range.startMeasureId);
    const endIdx = measureOrder.indexOf(range.endMeasureId);
    if (startIdx < 0 || endIdx < 0 || startIdx > endIdx) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_SOURCE_RANGE_INVALID,
          "error",
          "Measure range order is invalid",
          [String(range.startMeasureId), String(range.endMeasureId)]
        )
      );
      return { resolved: null, diagnostics };
    }
  } else {
    start = range.start;
    end = range.end;
    if (
      comparePositionsCanonical(start, end, measureOrder.map(String)) >= 0
    ) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_SOURCE_RANGE_INVALID,
          "error",
          "Musical range start must precede end",
          [String(start.measureId), String(end.measureId)]
        )
      );
      return { resolved: null, diagnostics };
    }
  }

  if (!start || !end) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_SOURCE_RANGE_INVALID,
        "error",
        "Could not resolve playback range",
        []
      )
    );
    return { resolved: null, diagnostics };
  }

  const startOffset = toOffset(start, topology);
  const endOffset = toOffset(end, topology);
  if (!startOffset || !endOffset) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_TIMELINE_INVALID,
        "error",
        "Could not convert range boundaries to absolute offsets",
        [String(start.measureId), String(end.measureId)]
      )
    );
    return { resolved: null, diagnostics };
  }

  if (compareRational(startOffset, endOffset) >= 0) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_SOURCE_RANGE_INVALID,
        "error",
        "Resolved range has non-positive span",
        []
      )
    );
    return { resolved: null, diagnostics };
  }

  return {
    resolved: Object.freeze({
      type: range.type,
      start: Object.freeze({ ...start, position: normalizeRational(start.position) }),
      end: Object.freeze({ ...end, position: normalizeRational(end.position) }),
      startOffset,
      endOffset,
    }),
    diagnostics,
  };
}

export function positionWithinResolvedRange(
  offset: Rational,
  range: ResolvedPlaybackRange
): boolean {
  const o = normalizeRational(offset);
  return (
    compareRational(o, range.startOffset) >= 0 &&
    compareRational(o, range.endOffset) <= 0
  );
}

export function eventEndOffset(start: Rational, duration: Rational): Rational {
  return addRational(normalizeRational(start), normalizeRational(duration));
}
