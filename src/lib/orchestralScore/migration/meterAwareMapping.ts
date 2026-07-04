import type { CanonicalScorePosition } from "@/types/canonicalPosition";
import type { ScorePosition } from "@/types/scorePosition";
import type { ScoreTimeline } from "@/types/scoreTimeline";
import {
  EffectiveMeterMap,
  legacyMeasureBeats,
} from "@/lib/orchestralScore/position/measureDuration";
import { rationalizeLegacyBeat } from "@/lib/orchestralScore/position/rationalizeLegacyBeat";
import { normalizeScorePosition } from "@/lib/orchestralScore/position/normalizeScorePosition";

export function meterAwareMapping(
  legacyBeat: number,
  timeline: ScoreTimeline,
  meterMap: EffectiveMeterMap
): { position: CanonicalScorePosition; rationalization: ReturnType<typeof rationalizeLegacyBeat> } {
  let cumulative = 0;
  const sorted = [...timeline.measures].sort((a, b) => a.order - b.order);

  for (const measure of sorted) {
    const ts = meterMap.get(measure.id) ?? { numerator: 4, denominator: 4 };
    const mb = legacyMeasureBeats(ts);
    if (legacyBeat < cumulative + mb - 1e-9) {
      const beatInMeasure = legacyBeat - cumulative;
      const rationalization = rationalizeLegacyBeat(beatInMeasure);
      const raw: ScorePosition = {
        measureId: measure.id,
        offset: rationalization.value,
      };
      return {
        position: normalizeScorePosition(raw, timeline, meterMap),
        rationalization,
      };
    }
    cumulative += mb;
  }

  const last = sorted[sorted.length - 1];
  if (!last) {
    return {
      position: { kind: "scoreEnd" },
      rationalization: rationalizeLegacyBeat(0),
    };
  }

  const beatInMeasure = legacyBeat - cumulative;
  const rationalization = rationalizeLegacyBeat(Math.max(0, beatInMeasure));
  const raw: ScorePosition = {
    measureId: last.id,
    offset: rationalization.value,
  };
  return {
    position: normalizeScorePosition(raw, timeline, meterMap),
    rationalization,
  };
}
