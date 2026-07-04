import type { LegacyGlobalGrid } from "@/types/legacyTimelineMigration";
import type { ScorePosition } from "@/types/scorePosition";
import type { ScoreTimeline } from "@/types/scoreTimeline";
import { rationalizeLegacyBeat } from "@/lib/orchestralScore/position/rationalizeLegacyBeat";

export function legacyGridMapping(
  legacyBeat: number,
  grid: LegacyGlobalGrid,
  timeline: ScoreTimeline
): { position: ScorePosition; rationalization: ReturnType<typeof rationalizeLegacyBeat> } {
  const measureIndex = Math.floor(legacyBeat / grid.measureBeats);
  const beatInMeasure = legacyBeat - measureIndex * grid.measureBeats;
  const measure =
    timeline.measures.find((m) => m.order === measureIndex) ??
    timeline.measures[timeline.measures.length - 1];

  const rationalization = rationalizeLegacyBeat(beatInMeasure);
  return {
    position: {
      measureId: measure!.id,
      offset: rationalization.value,
    },
    rationalization,
  };
}

export function legacyAbsoluteBeatFromPosition(
  position: ScorePosition,
  grid: LegacyGlobalGrid,
  timeline: ScoreTimeline
): number {
  const measure = timeline.measures.find((m) => m.id === position.measureId);
  const order = measure?.order ?? 0;
  const beatInMeasure = (position.offset.numerator / position.offset.denominator) * 4;
  return order * grid.measureBeats + beatInMeasure;
}
