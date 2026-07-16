/**
 * Phase 3F.5 — Apply SPLIT_MEASURE_V1 plan (pure).
 * Absolute Note.time is preserved; opaque measure topology changes.
 */

import {
  measureIdFromIndex,
  measureIndexFromId,
} from "@/lib/scoreEvents";
import {
  computeEngravingMetaFingerprint,
  toNotationHistorySnapshot,
  type CommandBusHistoryState,
} from "@/lib/editing/commandBus";
import { emptyExpressiveMarkState } from "@/types/expressiveMarks";
import { emptyPerformanceMarkState } from "@/types/performanceMarks";
import type { MeasureDefinition, ScoreTimeline } from "@/types/scoreTimeline";
import type { ScoreEventsState } from "@/types/scoreEvents";
import type { SplitMeasurePlanDetails } from "./planSplitMeasure";

function shiftScoreEventsForSplit(
  events: ScoreEventsState,
  splitOrder: number
): ScoreEventsState {
  const shiftList = <T extends { position: { measureId: string; beat: number } }>(
    list: T[]
  ): T[] =>
    list.map((event) => {
      const index = measureIndexFromId(event.position.measureId);
      if (index <= splitOrder) {
        return { ...event, position: { ...event.position } };
      }
      return {
        ...event,
        position: {
          ...event.position,
          measureId: measureIdFromIndex(index + 1),
        },
      };
    });

  return {
    tempoEvents: shiftList(events.tempoEvents),
    keySignatureEvents: shiftList(events.keySignatureEvents),
    timeSignatureEvents: shiftList(events.timeSignatureEvents),
    clefEvents: shiftList(events.clefEvents),
    rehearsalMarkEvents: shiftList(events.rehearsalMarkEvents),
  };
}

function buildTimeline(
  previous: ScoreTimeline | undefined,
  details: SplitMeasurePlanDetails
): ScoreTimeline {
  const prior = previous?.measures ?? [];
  const next: MeasureDefinition[] = [];
  for (const m of prior) {
    if (String(m.id) === String(details.preservedMeasureId)) {
      next.push({ ...details.leftMeasure });
      next.push({ ...details.rightMeasure });
      continue;
    }
    next.push({
      ...m,
      order: details.nextOrdersByMeasureId[String(m.id)] ?? m.order,
    });
  }
  next.sort((a, b) => a.order - b.order);
  return {
    measures: next.map((m, index) => ({ ...m, order: index })),
  };
}

function applyAnchorRemaps(
  state: CommandBusHistoryState,
  details: SplitMeasurePlanDetails
): Pick<CommandBusHistoryState, "expressiveMarks" | "performanceMarks"> {
  const expressive = {
    ...(state.expressiveMarks ?? emptyExpressiveMarkState()),
    dynamics: { ...(state.expressiveMarks?.dynamics ?? {}) },
    hairpins: { ...(state.expressiveMarks?.hairpins ?? {}) },
    expressionTexts: { ...(state.expressiveMarks?.expressionTexts ?? {}) },
    articulations: { ...(state.expressiveMarks?.articulations ?? {}) },
  };
  const performance = {
    ...(state.performanceMarks ?? emptyPerformanceMarkState()),
    pedals: { ...(state.performanceMarks?.pedals ?? {}) },
    ottavas: { ...(state.performanceMarks?.ottavas ?? {}) },
  };

  for (const remap of details.anchorRemaps) {
    if (remap.entityType === "dynamic" && expressive.dynamics[remap.entityId]) {
      const mark = expressive.dynamics[remap.entityId]!;
      expressive.dynamics[remap.entityId] = {
        ...mark,
        anchor: {
          ...mark.anchor,
          measureId: remap.destinationMeasureId,
          position: { ...remap.destinationPosition },
        },
      };
    }
    if (
      remap.entityType === "expressionText" &&
      expressive.expressionTexts[remap.entityId]
    ) {
      const mark = expressive.expressionTexts[remap.entityId]!;
      expressive.expressionTexts[remap.entityId] = {
        ...mark,
        anchor: {
          ...mark.anchor,
          measureId: remap.destinationMeasureId,
          position: { ...remap.destinationPosition },
        },
      };
    }
    if (
      remap.entityType === "hairpin-start" &&
      expressive.hairpins[remap.entityId]
    ) {
      const span = expressive.hairpins[remap.entityId]!;
      expressive.hairpins[remap.entityId] = {
        ...span,
        start: {
          ...span.start,
          measureId: remap.destinationMeasureId,
          position: { ...remap.destinationPosition },
        },
      };
    }
    if (
      remap.entityType === "hairpin-end" &&
      expressive.hairpins[remap.entityId]
    ) {
      const span = expressive.hairpins[remap.entityId]!;
      expressive.hairpins[remap.entityId] = {
        ...span,
        end: {
          ...span.end,
          measureId: remap.destinationMeasureId,
          position: { ...remap.destinationPosition },
        },
      };
    }
    if (
      remap.entityType === "pedal-start" &&
      performance.pedals[remap.entityId]
    ) {
      const span = performance.pedals[remap.entityId]!;
      performance.pedals[remap.entityId] = {
        ...span,
        start: {
          ...span.start,
          measureId: remap.destinationMeasureId,
          position: { ...remap.destinationPosition },
        },
      };
    }
    if (
      remap.entityType === "pedal-end" &&
      performance.pedals[remap.entityId]
    ) {
      const span = performance.pedals[remap.entityId]!;
      performance.pedals[remap.entityId] = {
        ...span,
        end: {
          ...span.end,
          measureId: remap.destinationMeasureId,
          position: { ...remap.destinationPosition },
        },
      };
    }
    if (
      remap.entityType === "ottava-start" &&
      performance.ottavas[remap.entityId]
    ) {
      const span = performance.ottavas[remap.entityId]!;
      performance.ottavas[remap.entityId] = {
        ...span,
        start: {
          ...span.start,
          measureId: remap.destinationMeasureId,
          position: { ...remap.destinationPosition },
        },
      };
    }
    if (
      remap.entityType === "ottava-end" &&
      performance.ottavas[remap.entityId]
    ) {
      const span = performance.ottavas[remap.entityId]!;
      performance.ottavas[remap.entityId] = {
        ...span,
        end: {
          ...span.end,
          measureId: remap.destinationMeasureId,
          position: { ...remap.destinationPosition },
        },
      };
    }
  }

  return { expressiveMarks: expressive, performanceMarks: performance };
}

export function applySplitMeasurePlan(
  state: Readonly<CommandBusHistoryState>,
  details: SplitMeasurePlanDetails
): CommandBusHistoryState {
  const timeline = buildTimeline(state.timeline, details);
  const scoreEvents = shiftScoreEventsForSplit(
    state.scoreEvents,
    details.splitOrder
  );
  const marks = applyAnchorRemaps(state, details);

  const next: CommandBusHistoryState = {
    ...state,
    timeline,
    scoreEvents,
    tracks: {
      strings: state.tracks.strings.map((n) => ({ ...n })),
      woodwinds: state.tracks.woodwinds.map((n) => ({ ...n })),
      brass: state.tracks.brass.map((n) => ({ ...n })),
      percussion: state.tracks.percussion.map((n) => ({ ...n })),
    },
    ...marks,
  };

  return {
    ...next,
    engravingMetaFingerprint: computeEngravingMetaFingerprint(
      toNotationHistorySnapshot(next)
    ),
  };
}
