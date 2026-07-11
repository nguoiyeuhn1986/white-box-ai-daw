import type { ScoreEventsState } from "@/types/scoreEvents";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { MeasureDefinition, ScoreTimeline } from "@/types/scoreTimeline";
import { buildEffectiveMeterMap } from "@/lib/orchestralScore/migration/effectiveMeterMap";
import {
  parseLegacyTimeSignature,
  type EffectiveMeterMap,
} from "@/lib/orchestralScore/position/measureDuration";
import { contentHash } from "@/lib/orchestralScore/id/hashIds";
import {
  getEffectiveTimeSignatureAt,
  parseTimeSignatureParts,
} from "@/lib/scoreEvents";

export type EffectiveTimeSignature = {
  numerator: number;
  denominator: number;
  eventId?: string;
  source: "scoreEvent" | "timeline" | "fallback";
};

export function formatEffectiveTimeSignature(
  meter: Pick<EffectiveTimeSignature, "numerator" | "denominator">
): string {
  return `${meter.numerator}/${meter.denominator}`;
}

export function parseEffectiveTimeSignature(
  signature: string
): Pick<EffectiveTimeSignature, "numerator" | "denominator"> {
  return parseTimeSignatureParts(signature);
}

/**
 * Canonical effective meter at measure 0 from legacy score events.
 */
export function effectiveTimeSignatureFromLegacyEvents(
  scoreEvents: ScoreEventsState,
  fallback = "4/4"
): EffectiveTimeSignature {
  const ts = getEffectiveTimeSignatureAt(scoreEvents, 0, 0, fallback);
  const matching = scoreEvents.timeSignatureEvents.find(
    (e) =>
      e.numerator === ts.numerator &&
      e.denominator === ts.denominator &&
      e.position.measureId === "m0"
  );
  return {
    numerator: ts.numerator,
    denominator: ts.denominator,
    eventId: matching?.id,
    source: matching ? "scoreEvent" : "fallback",
  };
}

/**
 * Effective meter at measure 0 from timeline measure metadata (if synced).
 */
export function effectiveTimeSignatureFromTimeline(
  timeline: ScoreTimeline | null | undefined,
  fallback = "4/4"
): EffectiveTimeSignature | null {
  if (!timeline || timeline.measures.length === 0) return null;
  const first = [...timeline.measures].sort((a, b) => a.order - b.order)[0];
  if (!first?.timeSignature) return null;
  return {
    numerator: first.timeSignature.numerator,
    denominator: first.timeSignature.denominator,
    source: "timeline",
  };
}

/**
 * Synchronize MeasureDefinition.timeSignature from score events.
 * Measure IDs and order remain stable; only meter metadata is updated.
 */
export function syncTimelineMetersFromScoreEvents(
  document: OrchestralScoreDocument | null,
  scoreEvents: ScoreEventsState,
  fallbackTimeSignature = "4/4"
): OrchestralScoreDocument | null {
  if (!document) return null;

  const meterMap = buildEffectiveMeterMap(
    document.timeline,
    scoreEvents,
    fallbackTimeSignature
  );

  let changed = false;
  const measures: MeasureDefinition[] = document.timeline.measures.map((measure) => {
    const ts =
      meterMap.get(measure.id) ?? parseLegacyTimeSignature(fallbackTimeSignature);
    if (
      measure.timeSignature?.numerator === ts.numerator &&
      measure.timeSignature?.denominator === ts.denominator
    ) {
      return measure;
    }
    changed = true;
    return {
      ...measure,
      timeSignature: {
        numerator: ts.numerator,
        denominator: ts.denominator,
      },
    };
  });

  if (!changed) return document;

  return {
    ...document,
    timeline: {
      ...document.timeline,
      measures,
    },
  };
}

/** Stable hash of per-measure effective meters for render invalidation. */
export function timelineMeterHash(
  timeline: ScoreTimeline | null | undefined,
  meterMap?: EffectiveMeterMap
): string {
  if (!timeline) return contentHash({ kind: "timeline-meter", empty: true });
  return contentHash({
    kind: "timeline-meter",
    measures: timeline.measures.map((m) => {
      const fromMap = meterMap?.get(m.id);
      return {
        id: m.id,
        order: m.order,
        numerator: m.timeSignature?.numerator ?? fromMap?.numerator ?? null,
        denominator: m.timeSignature?.denominator ?? fromMap?.denominator ?? null,
      };
    }),
  });
}

/** Exact whole-note duration rational for common presets (Phase 2D.4 contract). */
export const METER_WHOLE_NOTE_DURATIONS = {
  "4/4": { numerator: 1, denominator: 1 },
  "3/4": { numerator: 3, denominator: 4 },
  "2/4": { numerator: 1, denominator: 2 },
  "6/8": { numerator: 3, denominator: 4 },
  "2/2": { numerator: 1, denominator: 1 },
} as const;

export const METER_PRESETS = [
  { numerator: 4, denominator: 4 },
  { numerator: 3, denominator: 4 },
  { numerator: 2, denominator: 4 },
  { numerator: 6, denominator: 8 },
  { numerator: 2, denominator: 2 },
] as const;
