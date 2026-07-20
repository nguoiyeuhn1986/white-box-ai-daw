/**
 * Phase 6.2 — Build playback tempo map from canonical score events.
 *
 * Step tempo from numeric BPM marks; linear ramps only from explicit transitions.
 * Never invents BPM from text-only marks.
 */

import type { MeasureId, ScoreEventId } from "@/types/orchestralScore";
import type { ScoreEventsState, TempoEvent } from "@/types/scoreEvents";
import type { TimelineDurationTopology } from "@/lib/structuralEditing/timelineTypes";
import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import type { Rational } from "@/types/scorePosition";
import { normalizeRational, zeroOffset, addRational } from "@/lib/orchestralScore/position/rational";
import { quarterBeatsToWholes } from "@/lib/scoreEventEditing/noteTimeBridge";
import {
  convertGlobalPositionToAbsoluteRational,
  convertAbsoluteRationalToGlobalPosition,
} from "@/lib/structuralEditing/timelineRemap";
import { measureIndexFromId } from "@/lib/scoreEvents";
import { asScoreEventId } from "@/types/orchestralScore";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  type PlaybackDiagnostic,
} from "./diagnostics";
import {
  defaultTempoBeatUnitRational,
  tempoBeatUnitToRational,
} from "./tempoBeatUnit";
import type { PlaybackTempoMap, PlaybackTempoSegment } from "./tempoMapTypes";
import { segmentDurationToSeconds } from "./timeConversion";

type RegionKind = "step" | "linear";

type TempoRegion = {
  startOffset: Rational;
  endOffset?: Rational;
  start: GlobalRationalPosition;
  end?: GlobalRationalPosition;
  beatsPerMinute: number;
  endBeatsPerMinute?: number;
  beatUnit: Rational;
  kind: RegionKind;
  sourceEventId: ScoreEventId;
};

function scoreEventPositionToGlobal(
  measureId: string,
  beat: number,
  topology: TimelineDurationTopology
): GlobalRationalPosition | null {
  const measures = [...topology.measures].sort((a, b) => a.order - b.order);
  const idx = measureIndexFromId(measureId);
  const entry = measures[idx];
  if (!entry) return null;
  return {
    measureId: entry.measureId,
    position: quarterBeatsToWholes(beat),
  };
}

function offsetOf(
  position: GlobalRationalPosition,
  topology: TimelineDurationTopology
): Rational | null {
  const result = convertGlobalPositionToAbsoluteRational(position, topology);
  return result.ok ? normalizeRational(result.absolute.absolute) : null;
}

function compareOffsets(a: Rational, b: Rational): number {
  const cmp =
    a.numerator * b.denominator - b.numerator * a.denominator;
  if (cmp < 0) return -1;
  if (cmp > 0) return 1;
  return 0;
}

function subtractOffsets(a: Rational, b: Rational): Rational {
  return normalizeRational({
    numerator: a.numerator * b.denominator - b.numerator * a.denominator,
    denominator: a.denominator * b.denominator,
  });
}

function resolveTempoEvent(
  event: TempoEvent,
  fallbackBeatUnit: Rational
): { bpm?: number; beatUnit: Rational; textOnly: boolean } {
  const beatUnit = event.beatUnit
    ? tempoBeatUnitToRational(event.beatUnit, event.dotted)
    : fallbackBeatUnit;
  if (typeof event.bpm === "number" && Number.isFinite(event.bpm)) {
    return { bpm: event.bpm, beatUnit, textOnly: false };
  }
  return { beatUnit, textOnly: Boolean(event.text) };
}

export function buildPlaybackTempoMap(input: {
  scoreEvents: ScoreEventsState;
  topology: TimelineDurationTopology;
  measureOrder: readonly MeasureId[];
  fallbackTempo?: number;
  endScoreOffset?: Rational;
}): {
  tempoMap: PlaybackTempoMap;
  diagnostics: readonly PlaybackDiagnostic[];
} {
  const diagnostics: PlaybackDiagnostic[] = [];
  const fallbackBeatUnit = defaultTempoBeatUnitRational();
  const fallbackBpm = input.fallbackTempo ?? 120;
  const sourceEventIds: ScoreEventId[] = [];
  const measures = [...input.topology.measures].sort((a, b) => a.order - b.order);

  const endOffset =
    input.endScoreOffset ??
    (measures.length > 0
      ? measures.reduce(
          (sum, m) => addRational(sum, normalizeRational(m.duration)),
          normalizeRational({ numerator: 0, denominator: 1 })
        )
      : normalizeRational({ numerator: 0, denominator: 1 }));

  const stepChanges: Array<{
    offset: Rational;
    position: GlobalRationalPosition;
    bpm: number;
    beatUnit: Rational;
    sourceEventId: ScoreEventId;
  }> = [];

  let activeBeatUnit = fallbackBeatUnit;
  let sawNumericTempo = false;

  for (const event of [...input.scoreEvents.tempoEvents].sort((a, b) => {
    const ma = measureIndexFromId(a.position.measureId);
    const mb = measureIndexFromId(b.position.measureId);
    if (ma !== mb) return ma - mb;
    return a.position.beat - b.position.beat;
  })) {
    const global = scoreEventPositionToGlobal(
      event.position.measureId,
      event.position.beat,
      input.topology
    );
    if (!global) continue;
    const off = offsetOf(global, input.topology);
    if (!off) continue;

    const resolved = resolveTempoEvent(event, activeBeatUnit);
    if (resolved.textOnly && resolved.bpm === undefined) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_TEMPO_TEXT_ONLY_UNSUPPORTED,
          "info",
          `Text-only tempo "${event.id}" ignored for clock map`,
          [String(event.id)]
        )
      );
      continue;
    }
    if (resolved.bpm === undefined) continue;

    activeBeatUnit = resolved.beatUnit;
    sawNumericTempo = true;
    const eventId = asScoreEventId(String(event.id));
    sourceEventIds.push(eventId);
    stepChanges.push({
      offset: off,
      position: global,
      bpm: resolved.bpm,
      beatUnit: resolved.beatUnit,
      sourceEventId: eventId,
    });
  }

  if (!sawNumericTempo) {
    const start: GlobalRationalPosition = {
      measureId: measures[0]!.measureId,
      position: zeroOffset(),
    };
    const eventId = asScoreEventId("tempo-fallback");
    sourceEventIds.push(eventId);
    stepChanges.push({
      offset: normalizeRational({ numerator: 0, denominator: 1 }),
      position: start,
      bpm: fallbackBpm,
      beatUnit: fallbackBeatUnit,
      sourceEventId: eventId,
    });
  }

  stepChanges.sort((a, b) => compareOffsets(a.offset, b.offset));

  const linearRegions: TempoRegion[] = [];
  const transitions = input.scoreEvents.tempoTransitionEvents ?? [];
  for (const transition of transitions) {
    const startGlobal = scoreEventPositionToGlobal(
      transition.start.measureId,
      transition.start.beat,
      input.topology
    );
    const endGlobal = scoreEventPositionToGlobal(
      transition.end.measureId,
      transition.end.beat,
      input.topology
    );
    if (!startGlobal || !endGlobal) continue;
    const startOff = offsetOf(startGlobal, input.topology);
    const endOff = offsetOf(endGlobal, input.topology);
    if (!startOff || !endOff || compareOffsets(endOff, startOff) <= 0) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_TEMPO_EVENT_INVALID,
          "warning",
          `Tempo transition "${transition.id}" span invalid`,
          [String(transition.id)]
        )
      );
      continue;
    }

    if (
      transition.kind === "targetBpm" &&
      typeof transition.startBpm === "number" &&
      typeof transition.endBpm === "number"
    ) {
      const eventId = asScoreEventId(String(transition.id));
      sourceEventIds.push(eventId);
      linearRegions.push({
        startOffset: startOff,
        endOffset: endOff,
        start: startGlobal,
        end: endGlobal,
        beatsPerMinute: transition.startBpm,
        endBeatsPerMinute: transition.endBpm,
        beatUnit: activeBeatUnit,
        kind: "linear",
        sourceEventId: eventId,
      });
      stepChanges.push({
        offset: endOff,
        position: endGlobal,
        bpm: transition.endBpm,
        beatUnit: activeBeatUnit,
        sourceEventId: eventId,
      });
    } else {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_TEMPO_TRANSITION_UNSUPPORTED,
          "info",
          `Tempo transition "${transition.id}" (${transition.kind}) not mapped in Phase 6.2`,
          [String(transition.id)]
        )
      );
    }
  }

  stepChanges.sort((a, b) => compareOffsets(a.offset, b.offset));
  const dedupedSteps = stepChanges.filter(
    (entry, idx, arr) =>
      idx === 0 || compareOffsets(entry.offset, arr[idx - 1]!.offset) !== 0
  );

  const regions: TempoRegion[] = [];
  for (let i = 0; i < dedupedSteps.length; i += 1) {
    const current = dedupedSteps[i]!;
    const next = dedupedSteps[i + 1];
    const regionEnd = next?.offset ?? endOffset;
    if (compareOffsets(regionEnd, current.offset) <= 0) continue;

    const linear = linearRegions.find(
      (r) =>
        compareOffsets(r.startOffset, current.offset) === 0 &&
        r.endOffset &&
        compareOffsets(r.endOffset, regionEnd) === 0
    );

    const endGlobal = convertAbsoluteRationalToGlobalPosition(
      regionEnd,
      input.topology
    );

    if (linear) {
      regions.push({
        ...linear,
        endOffset: regionEnd,
        end: endGlobal.ok ? endGlobal.position : linear.end,
      });
    } else {
      regions.push({
        startOffset: current.offset,
        endOffset: next ? regionEnd : undefined,
        start: current.position,
        end: endGlobal.ok ? endGlobal.position : undefined,
        beatsPerMinute: current.bpm,
        beatUnit: current.beatUnit,
        kind: "step",
        sourceEventId: current.sourceEventId,
      });
    }
  }

  const segments: PlaybackTempoSegment[] = [];
  let cumulativeSeconds = 0;

  for (const region of regions) {
    const segment: PlaybackTempoSegment = Object.freeze({
      start: region.start,
      end: region.end,
      startScoreOffset: region.startOffset,
      endScoreOffset: region.endOffset,
      startSeconds: cumulativeSeconds,
      beatsPerMinute: region.beatsPerMinute,
      endBeatsPerMinute: region.endBeatsPerMinute,
      beatUnit: region.beatUnit,
      curve: region.kind,
      sourceEventId: region.sourceEventId,
    });
    segments.push(segment);

    if (region.endOffset) {
      const duration = subtractOffsets(region.endOffset, region.startOffset);
      cumulativeSeconds += segmentDurationToSeconds(segment, duration);
    }
  }

  return {
    tempoMap: Object.freeze({
      segments: Object.freeze(segments),
      sourceEventIds: Object.freeze(
        [...new Set(sourceEventIds.map(String))]
          .sort()
          .map((id) => asScoreEventId(id))
      ),
    }),
    diagnostics,
  };
}
