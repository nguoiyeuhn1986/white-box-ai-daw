import type {
  DerivedScorePosition,
  LegacyTimelineConflict,
} from "@/types/legacyTimelineMigration";
import type { NoteId } from "@/types/orchestralScore";
import type { CanonicalScorePosition } from "@/types/canonicalPosition";
import { isScoreEndPosition } from "@/types/canonicalPosition";
import type { ScorePosition } from "@/types/scorePosition";
import type { ScoreTimeline } from "@/types/scoreTimeline";
import type { RationalizationResult } from "@/types/rationalization";
import {
  EffectiveMeterMap,
  findMeasureById,
  validatePositionWithinMeasure,
} from "@/lib/orchestralScore/position/measureDuration";
import { compareRational } from "@/lib/orchestralScore/position/rational";
import type { LegacyGlobalGrid } from "@/types/legacyTimelineMigration";
import { meterAwareMapping } from "@/lib/orchestralScore/migration/meterAwareMapping";
import { legacyGridMapping } from "@/lib/orchestralScore/migration/legacyGridMapping";
import { rationalizeLegacyBeat } from "@/lib/orchestralScore/position/rationalizeLegacyBeat";

export function positionsDiverge(
  legacyPosition: ScorePosition,
  meterAwarePosition: CanonicalScorePosition,
  timeline: ScoreTimeline
): boolean {
  if (isScoreEndPosition(meterAwarePosition)) {
    const legacyMeasure = findMeasureById(timeline, legacyPosition.measureId);
    const last = timeline.measures[timeline.measures.length - 1];
    return legacyMeasure?.order !== last?.order;
  }

  const legacyOrder = findMeasureById(timeline, legacyPosition.measureId)?.order;
  const meterOrder = findMeasureById(
    timeline,
    meterAwarePosition.measureId
  )?.order;
  if (legacyOrder !== meterOrder) return true;
  return compareRational(legacyPosition.offset, meterAwarePosition.offset) !== 0;
}

export function detectTimelineConflict(
  noteId: NoteId,
  legacyPosition: ScorePosition,
  meterAwarePosition: CanonicalScorePosition,
  timeline: ScoreTimeline,
  meterMap: EffectiveMeterMap,
  grid: LegacyGlobalGrid,
  rhythmResults: RationalizationResult[]
): LegacyTimelineConflict | null {
  const ambiguous = rhythmResults.some(
    (r) => !r.exact && r.warning === "AMBIGUOUS_RHYTHM"
  );
  if (ambiguous) {
    return {
      noteId,
      legacyPosition,
      meterAwarePosition,
      reason: "AMBIGUOUS_LEGACY_POSITION",
      severity: "warning",
    };
  }

  const gridValidation = validatePositionWithinMeasure(
    legacyPosition,
    timeline,
    buildGridMeterMap(timeline, grid)
  );
  if (!gridValidation.valid) {
    return {
      noteId,
      legacyPosition,
      meterAwarePosition,
      reason: "POSITION_OUTSIDE_EFFECTIVE_MEASURE",
      severity: "error",
    };
  }

  if (
    positionsDiverge(legacyPosition, meterAwarePosition, timeline)
  ) {
    return {
      noteId,
      legacyPosition,
      meterAwarePosition,
      reason: "METER_CHANGE_GRID_DIVERGENCE",
      severity: "warning",
    };
  }

  return null;
}

function buildGridMeterMap(
  timeline: ScoreTimeline,
  grid: LegacyGlobalGrid
): EffectiveMeterMap {
  const ts = parseGridTimeSignature(grid.timeSignature);
  const map: EffectiveMeterMap = new Map();
  for (const m of timeline.measures) {
    map.set(m.id, ts);
  }
  return map;
}

function parseGridTimeSignature(sig: string) {
  const [rawNum, rawDen] = sig.split("/");
  return {
    numerator: Number(rawNum) || 4,
    denominator: Number(rawDen) || 4,
  };
}

export function buildDerivedScorePosition(
  legacyPosition: ScorePosition,
  conflict: LegacyTimelineConflict | null
): DerivedScorePosition {
  return {
    position: legacyPosition,
    source: "legacyGrid",
    confidence: conflict
      ? conflict.severity === "error"
        ? "low"
        : "warning"
      : "high",
  };
}

export function migrateNoteTimelineEntry(input: {
  noteId: NoteId;
  legacyTime: number;
  legacyDuration: number;
  grid: LegacyGlobalGrid;
  timeline: ScoreTimeline;
  meterMap: EffectiveMeterMap;
}): {
  derived: DerivedScorePosition;
  rhythmRationalization: RationalizationResult[];
  conflict: LegacyTimelineConflict | null;
} {
  const gridResult = legacyGridMapping(
    input.legacyTime,
    input.grid,
    input.timeline
  );
  const meterResult = meterAwareMapping(
    input.legacyTime,
    input.timeline,
    input.meterMap
  );

  const durationRat = rationalizeLegacyBeat(input.legacyDuration);

  const rhythmRationalization = [gridResult.rationalization, durationRat];
  const conflict = detectTimelineConflict(
    input.noteId,
    gridResult.position,
    meterResult.position,
    input.timeline,
    input.meterMap,
    input.grid,
    rhythmRationalization
  );

  return {
    derived: buildDerivedScorePosition(gridResult.position, conflict),
    rhythmRationalization,
    conflict,
  };
}
