/**
 * Phase 6.2 — Rational score time ↔ runtime seconds conversion.
 */

import type { MeasureId } from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import type { TimelineDurationTopology } from "@/lib/structuralEditing/timelineTypes";
import {
  addRational,
  compareRational,
  normalizeRational,
} from "@/lib/orchestralScore/position/rational";
import {
  convertAbsoluteRationalToGlobalPosition,
  convertGlobalPositionToAbsoluteRational,
} from "@/lib/structuralEditing/timelineRemap";
import { comparePositionsCanonical } from "@/lib/fullScoreGeneration/fingerprint";
import type { ResolvedPlaybackRange } from "./types";
import type { PlaybackTempoMap, PlaybackTempoSegment } from "./tempoMapTypes";
import { defaultTempoBeatUnitRational } from "./tempoBeatUnit";

function compareOffsets(a: Rational, b: Rational): number {
  const cmp =
    a.numerator * b.denominator - b.numerator * a.denominator;
  if (cmp < 0) return -1;
  if (cmp > 0) return 1;
  return 0;
}

function rationalToNumber(r: Rational): number {
  const n = normalizeRational(r);
  return n.numerator / n.denominator;
}

function subtractOffsets(a: Rational, b: Rational): Rational {
  return normalizeRational({
    numerator: a.numerator * b.denominator - b.numerator * a.denominator,
    denominator: a.denominator * b.denominator,
  });
}

/** Seconds to traverse one whole note at constant BPM + beat unit. */
export function secondsPerWholeAtTempo(
  beatsPerMinute: number,
  beatUnit: Rational = defaultTempoBeatUnitRational()
): number {
  if (beatsPerMinute <= 0) return 0;
  const beatUnitWholes = rationalToNumber(beatUnit);
  if (beatUnitWholes <= 0) return 0;
  return 60 / (beatsPerMinute * beatUnitWholes);
}

export function stepSegmentDurationToSeconds(
  segment: Pick<
    PlaybackTempoSegment,
    "beatsPerMinute" | "beatUnit" | "curve"
  >,
  durationWholes: Rational
): number {
  const wholes = rationalToNumber(durationWholes);
  if (wholes <= 0) return 0;
  return wholes * secondsPerWholeAtTempo(segment.beatsPerMinute, segment.beatUnit);
}

export function linearSegmentDurationToSeconds(
  segment: Pick<
    PlaybackTempoSegment,
    "beatsPerMinute" | "endBeatsPerMinute" | "beatUnit"
  >,
  durationWholes: Rational
): number {
  const wholes = rationalToNumber(durationWholes);
  if (wholes <= 0) return 0;
  const bpm0 = segment.beatsPerMinute;
  const bpm1 = segment.endBeatsPerMinute ?? bpm0;
  const beatUnitWholes = rationalToNumber(segment.beatUnit);
  if (beatUnitWholes <= 0) return 0;
  if (Math.abs(bpm1 - bpm0) < 1e-12) {
    return wholes * secondsPerWholeAtTempo(bpm0, segment.beatUnit);
  }
  const k = (bpm1 - bpm0) / wholes;
  if (Math.abs(k) < 1e-12) {
    return wholes * secondsPerWholeAtTempo(bpm0, segment.beatUnit);
  }
  return (60 / (beatUnitWholes * k)) * Math.log(bpm1 / bpm0);
}

export function segmentDurationToSeconds(
  segment: PlaybackTempoSegment,
  durationWholes: Rational
): number {
  if (segment.curve === "linear" && segment.endBeatsPerMinute !== undefined) {
    return linearSegmentDurationToSeconds(segment, durationWholes);
  }
  return stepSegmentDurationToSeconds(segment, durationWholes);
}

export function findSegmentForOffset(
  tempoMap: PlaybackTempoMap,
  offset: Rational
): PlaybackTempoSegment | null {
  const target = normalizeRational(offset);
  let found: PlaybackTempoSegment | null = null;
  for (const segment of tempoMap.segments) {
    const start = normalizeRational(segment.startScoreOffset);
    if (compareOffsets(target, start) >= 0) {
      found = segment;
    } else {
      break;
    }
  }
  return found;
}

export function resolveTempoAtPosition(
  tempoMap: PlaybackTempoMap,
  offset: Rational
): {
  beatsPerMinute: number;
  beatUnit: Rational;
  curve: PlaybackTempoSegment["curve"];
  segment: PlaybackTempoSegment | null;
} {
  const segment = findSegmentForOffset(tempoMap, offset);
  if (!segment) {
    return {
      beatsPerMinute: 120,
      beatUnit: defaultTempoBeatUnitRational(),
      curve: "step",
      segment: null,
    };
  }

  if (
    segment.curve === "linear" &&
    segment.endBeatsPerMinute !== undefined &&
    segment.endScoreOffset
  ) {
    const start = normalizeRational(segment.startScoreOffset);
    const end = normalizeRational(segment.endScoreOffset);
    const span = subtractOffsets(end, start);
    const spanN = rationalToNumber(span);
    if (spanN > 0) {
      const t = rationalToNumber(subtractOffsets(normalizeRational(offset), start)) / spanN;
      const clamped = Math.min(1, Math.max(0, t));
      const bpm =
        segment.beatsPerMinute +
        (segment.endBeatsPerMinute - segment.beatsPerMinute) * clamped;
      return {
        beatsPerMinute: bpm,
        beatUnit: segment.beatUnit,
        curve: "linear",
        segment,
      };
    }
  }

  return {
    beatsPerMinute: segment.beatsPerMinute,
    beatUnit: segment.beatUnit,
    curve: segment.curve,
    segment,
  };
}

export function scoreDurationToSeconds(
  tempoMap: PlaybackTempoMap,
  durationWholes: Rational,
  startOffset?: Rational
): number {
  const duration = normalizeRational(durationWholes);
  if (compareRational(duration, normalizeRational({ numerator: 0, denominator: 1 })) <= 0) {
    return 0;
  }

  const start =
    startOffset !== undefined
      ? normalizeRational(startOffset)
      : tempoMap.segments[0]?.startScoreOffset ??
        normalizeRational({ numerator: 0, denominator: 1 });

  const end = addRational(start, duration);
  return scorePositionToSeconds(tempoMap, end) - scorePositionToSeconds(tempoMap, start);
}

export function scorePositionToSeconds(
  tempoMap: PlaybackTempoMap,
  offset: Rational
): number {
  const target = normalizeRational(offset);
  if (tempoMap.segments.length === 0) return 0;

  let seconds = 0;
  for (const segment of tempoMap.segments) {
    const segStart = normalizeRational(segment.startScoreOffset);
    if (compareOffsets(target, segStart) <= 0) {
      break;
    }

    const segEnd = segment.endScoreOffset
      ? normalizeRational(segment.endScoreOffset)
      : target;

    const spanEnd = compareOffsets(target, segEnd) < 0 ? target : segEnd;
    const duration = subtractOffsets(spanEnd, segStart);
    if (compareOffsets(duration, normalizeRational({ numerator: 0, denominator: 1 })) > 0) {
      seconds += segmentDurationToSeconds(segment, duration);
    }

    if (compareOffsets(target, segEnd) <= 0) {
      break;
    }
  }

  return seconds;
}

export function secondsToScorePosition(
  tempoMap: PlaybackTempoMap,
  seconds: number,
  topology: TimelineDurationTopology
): GlobalRationalPosition | null {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return tempoMap.segments[0]?.start ?? null;
  }

  let remaining = seconds;
  for (const segment of tempoMap.segments) {
    const segStart = normalizeRational(segment.startScoreOffset);
    const segEnd = segment.endScoreOffset
      ? normalizeRational(segment.endScoreOffset)
      : null;
    const spanWholes = segEnd ? subtractOffsets(segEnd, segStart) : null;
    const spanSeconds =
      spanWholes !== null ? segmentDurationToSeconds(segment, spanWholes) : Infinity;

    if (remaining <= spanSeconds || segEnd === null) {
      if (segment.curve === "linear" && segment.endBeatsPerMinute !== undefined && spanWholes) {
        const wholes = invertLinearSegmentOffset(segment, remaining);
        const absolute = normalizeRational({
          numerator:
            segStart.numerator * wholes.denominator +
            wholes.numerator * segStart.denominator,
          denominator: segStart.denominator * wholes.denominator,
        });
        const global = convertAbsoluteRationalToGlobalPosition(absolute, topology);
        return global.ok ? global.position : null;
      }

      const beatUnitWholes = rationalToNumber(segment.beatUnit);
      const wholes =
        (remaining * segment.beatsPerMinute * beatUnitWholes) / 60;
      const absolute = normalizeRational({
        numerator:
          segStart.numerator * 100000 +
          Math.round(wholes * 100000) * segStart.denominator,
        denominator: segStart.denominator * 100000,
      });
      const global = convertAbsoluteRationalToGlobalPosition(absolute, topology);
      return global.ok ? global.position : null;
    }

    remaining -= spanSeconds;
  }

  const last = tempoMap.segments[tempoMap.segments.length - 1];
  if (!last) return null;
  const beatUnitWholes = rationalToNumber(last.beatUnit);
  const wholes = (remaining * last.beatsPerMinute * beatUnitWholes) / 60;
  const segStart = normalizeRational(last.startScoreOffset);
  const absolute = normalizeRational({
    numerator:
      segStart.numerator * 100000 +
      Math.round(wholes * 100000) * segStart.denominator,
    denominator: segStart.denominator * 100000,
  });
  const global = convertAbsoluteRationalToGlobalPosition(absolute, topology);
  return global.ok ? global.position : null;
}

function invertLinearSegmentOffset(
  segment: PlaybackTempoSegment,
  seconds: number
): Rational {
  const bpm0 = segment.beatsPerMinute;
  const bpm1 = segment.endBeatsPerMinute ?? bpm0;
  const beatUnitWholes = rationalToNumber(segment.beatUnit);
  if (beatUnitWholes <= 0) {
    return normalizeRational({ numerator: 0, denominator: 1 });
  }
  const spanWholes = segment.endScoreOffset
    ? rationalToNumber(
        subtractOffsets(
          normalizeRational(segment.endScoreOffset),
          normalizeRational(segment.startScoreOffset)
        )
      )
    : 0;

  if (Math.abs(bpm1 - bpm0) < 1e-12 || spanWholes <= 0) {
    const wholes = (seconds * bpm0 * beatUnitWholes) / 60;
    return normalizeRational({
      numerator: Math.round(wholes * 100000),
      denominator: 100000,
    });
  }

  const k = (bpm1 - bpm0) / spanWholes;
  const ratio = Math.exp((seconds * beatUnitWholes * k) / 60);
  const wholes = (bpm0 * (ratio - 1)) / k;
  return normalizeRational({
    numerator: Math.round(wholes * 100000),
    denominator: 100000,
  });
}

export function resolveMeasureStartOffset(
  measureId: MeasureId,
  topology: TimelineDurationTopology
): Rational | null {
  const global: GlobalRationalPosition = {
    measureId,
    position: normalizeRational({ numerator: 0, denominator: 1 }),
  };
  const abs = convertGlobalPositionToAbsoluteRational(global, topology);
  return abs.ok ? normalizeRational(abs.absolute.absolute) : null;
}

export function clampPositionToPlaybackRange(
  position: GlobalRationalPosition,
  range: ResolvedPlaybackRange,
  topology: TimelineDurationTopology,
  measureOrder: readonly MeasureId[]
): GlobalRationalPosition {
  const order = measureOrder.map(String);
  const startCmp = comparePositionsCanonical(position, range.start, order);
  const endCmp = comparePositionsCanonical(position, range.end, order);
  if (startCmp < 0) {
    return Object.freeze({
      measureId: range.start.measureId,
      position: normalizeRational(range.start.position),
    });
  }
  if (endCmp > 0) {
    return Object.freeze({
      measureId: range.end.measureId,
      position: normalizeRational(range.end.position),
    });
  }
  return Object.freeze({
    measureId: position.measureId,
    position: normalizeRational(position.position),
  });
}

export function offsetFromGlobalPosition(
  position: GlobalRationalPosition,
  topology: TimelineDurationTopology
): Rational | null {
  const abs = convertGlobalPositionToAbsoluteRational(position, topology);
  return abs.ok ? normalizeRational(abs.absolute.absolute) : null;
}

export function globalPositionFromOffset(
  offset: Rational,
  topology: TimelineDurationTopology
): GlobalRationalPosition | null {
  const result = convertAbsoluteRationalToGlobalPosition(offset, topology);
  return result.ok ? result.position : null;
}
