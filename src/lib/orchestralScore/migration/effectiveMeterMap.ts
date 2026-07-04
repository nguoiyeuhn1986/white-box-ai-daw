import type { ScoreEventsState } from "@/types/scoreEvents";
import type { ScoreTimeline } from "@/types/scoreTimeline";
import type { ScoreEventMigrationAuditEntry } from "@/types/legacyTimelineMigration";
import type { ScorePosition } from "@/types/scorePosition";
import { asScoreEventId } from "@/types/orchestralScore";
import {
  getEffectiveTimeSignatureAt,
  measureIndexFromId,
} from "@/lib/scoreEvents";
import {
  EffectiveMeterMap,
  legacyGlobalMeasureBeats,
} from "@/lib/orchestralScore/position/measureDuration";
import { rationalizeLegacyBeat } from "@/lib/orchestralScore/position/rationalizeLegacyBeat";

export function buildEffectiveMeterMap(
  timeline: ScoreTimeline,
  scoreEvents: ScoreEventsState,
  fallbackTimeSignature: string
): EffectiveMeterMap {
  const map: EffectiveMeterMap = new Map();
  for (const measure of timeline.measures) {
    const ts = getEffectiveTimeSignatureAt(
      scoreEvents,
      measure.order,
      0,
      fallbackTimeSignature
    );
    map.set(measure.id, {
      numerator: ts.numerator,
      denominator: ts.denominator,
    });
  }
  return map;
}

export function migrateLegacyEventPosition(
  legacyMeasureId: string,
  beat: number,
  timeline: ScoreTimeline
): ScorePosition {
  const measureIndex = measureIndexFromId(legacyMeasureId);
  const measure =
    timeline.measures.find((m) => m.order === measureIndex) ??
    timeline.measures[0];
  const rationalization = rationalizeLegacyBeat(beat);
  return {
    measureId: measure!.id,
    offset: rationalization.value,
  };
}

export function migrateScoreEventTimeline(
  scoreEvents: ScoreEventsState,
  timeline: ScoreTimeline
): ScoreEventMigrationAuditEntry[] {
  const entries: ScoreEventMigrationAuditEntry[] = [];
  const allEvents = [
    ...scoreEvents.tempoEvents,
    ...scoreEvents.keySignatureEvents,
    ...scoreEvents.timeSignatureEvents,
    ...scoreEvents.clefEvents,
    ...scoreEvents.rehearsalMarkEvents,
  ];

  for (const event of allEvents) {
    const migrated = migrateLegacyEventPosition(
      event.position.measureId,
      event.position.beat,
      timeline
    );
    entries.push({
      eventId: asScoreEventId(event.id),
      legacyPosition: {
        measureId: event.position.measureId,
        beat: event.position.beat,
      },
      migratedPosition: migrated,
      rhythmRationalization: rationalizeLegacyBeat(event.position.beat),
    });
  }

  return entries;
}

export function maxEventMeasureIndex(scoreEvents: ScoreEventsState): number {
  let max = 0;
  const all = [
    ...scoreEvents.tempoEvents,
    ...scoreEvents.keySignatureEvents,
    ...scoreEvents.timeSignatureEvents,
    ...scoreEvents.clefEvents,
    ...scoreEvents.rehearsalMarkEvents,
  ];
  for (const e of all) {
    max = Math.max(max, measureIndexFromId(e.position.measureId));
  }
  return max;
}

export function frozenLegacyGrid(timeSignature: string) {
  return {
    timeSignature,
    measureBeats: legacyGlobalMeasureBeats(timeSignature),
  };
}
