/**
 * Phase 6.1 — Semantic tempo map projection (no clock conversion).
 */

import type { ScoreEventsState } from "@/types/scoreEvents";
import type { TimelineDurationTopology } from "@/lib/structuralEditing/timelineTypes";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import { quarterBeatsToWholes } from "@/lib/scoreEventEditing/noteTimeBridge";
import {
  convertGlobalPositionToAbsoluteRational,
} from "@/lib/structuralEditing/timelineRemap";
import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import type { MeasureId } from "@/types/orchestralScore";
import { measureIndexFromId } from "@/lib/scoreEvents";
import type { PlaybackProjectionTempoIndex, PlaybackProjectionTempoIndexEntry } from "./types";

function scorePositionToGlobal(
  measureId: string,
  beat: number,
  topology: TimelineDurationTopology,
  measureOrder: readonly MeasureId[]
): GlobalRationalPosition | null {
  const idx = measureIndexFromId(measureId);
  const measures = [...topology.measures].sort((a, b) => a.order - b.order);
  const entry = measures[idx];
  if (!entry) return null;
  if (measureOrder.indexOf(entry.measureId) < 0) return null;
  return {
    measureId: entry.measureId,
    position: quarterBeatsToWholes(beat),
  };
}

export function projectPlaybackTempoMap(input: {
  scoreEvents: ScoreEventsState;
  topology: TimelineDurationTopology;
  measureOrder: readonly MeasureId[];
  fallbackTempo?: number;
}): PlaybackProjectionTempoIndex {
  const entries: PlaybackProjectionTempoIndexEntry[] = [];
  const sorted = [...input.scoreEvents.tempoEvents].sort((a, b) => {
    const ma = measureIndexFromId(a.position.measureId);
    const mb = measureIndexFromId(b.position.measureId);
    if (ma !== mb) return ma - mb;
    return a.position.beat - b.position.beat;
  });

  for (const event of sorted) {
    const global = scorePositionToGlobal(
      event.position.measureId,
      event.position.beat,
      input.topology,
      input.measureOrder
    );
    if (!global) continue;
    const abs = convertGlobalPositionToAbsoluteRational(global, input.topology);
    if (!abs.ok) continue;
    entries.push(
      Object.freeze({
        position: Object.freeze({
          measureId: global.measureId,
          position: normalizeRational(global.position),
        }),
        offset: normalizeRational(abs.absolute.absolute),
        bpm: event.bpm,
        text: event.text,
        beatUnit: event.beatUnit,
      })
    );
  }

  if (entries.length === 0 && input.fallbackTempo !== undefined) {
    const measures = [...input.topology.measures].sort((a, b) => a.order - b.order);
    const first = measures[0];
    if (first) {
      const global: GlobalRationalPosition = {
        measureId: first.measureId,
        position: normalizeRational({ numerator: 0, denominator: 1 }),
      };
      entries.push(
        Object.freeze({
          position: global,
          offset: normalizeRational({ numerator: 0, denominator: 1 }),
          bpm: input.fallbackTempo,
        })
      );
    }
  }

  return Object.freeze(
    [...entries].sort((a, b) => {
      const cmp =
        a.offset.numerator * b.offset.denominator -
        b.offset.numerator * a.offset.denominator;
      if (cmp !== 0) return cmp < 0 ? -1 : 1;
      return String(a.position.measureId).localeCompare(String(b.position.measureId));
    })
  );
}
