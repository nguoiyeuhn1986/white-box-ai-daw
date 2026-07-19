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
import { applyOneAnchorRemap } from "./planMeasureAnchorRemaps";
import {
  applyInstrumentChangeAnchorRemaps,
  planInstrumentChangeRemapsOnSplit,
} from "@/lib/instrumentTopology/remapInstrumentChangeAnchors";
import {
  applyDivisiStructureAnchorRemaps,
  planDivisiStructureRemapsOnSplit,
} from "@/lib/instrumentTopology/remapDivisiStructureAnchors";
import {
  applyCueDirectiveAnchorRemaps,
  planCueDirectiveRemapsOnSplit,
} from "@/lib/instrumentTopology/remapCueDirectiveAnchors";
import { cloneScoreTopologySnapshot } from "@/lib/instrumentTopology/scoreTopologySnapshot";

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
    applyOneAnchorRemap({ expressive, performance, remap });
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

  let scoreTopology = state.scoreTopology;
  if (
    scoreTopology?.instrumentChanges?.length ||
    scoreTopology?.divisiStructures?.length ||
    scoreTopology?.cueDirectives?.length
  ) {
    const cloned = cloneScoreTopologySnapshot(scoreTopology);
    if (cloned.instrumentChanges?.length) {
      const remaps = planInstrumentChangeRemapsOnSplit({
        changes: cloned.instrumentChanges,
        measureId: details.preservedMeasureId,
        rightMeasureId: details.createdMeasureId,
        splitPosition: details.splitPosition,
      });
      cloned.instrumentChanges = applyInstrumentChangeAnchorRemaps(
        cloned.instrumentChanges ?? [],
        remaps
      );
    }
    if (cloned.divisiStructures?.length) {
      const remaps = planDivisiStructureRemapsOnSplit({
        structures: cloned.divisiStructures,
        measureId: details.preservedMeasureId,
        rightMeasureId: details.createdMeasureId,
        splitPosition: details.splitPosition,
      });
      cloned.divisiStructures = applyDivisiStructureAnchorRemaps(
        cloned.divisiStructures,
        remaps
      );
    }
    if (cloned.cueDirectives?.length) {
      const remaps = planCueDirectiveRemapsOnSplit({
        cues: cloned.cueDirectives,
        measureId: details.preservedMeasureId,
        rightMeasureId: details.createdMeasureId,
        splitPosition: details.splitPosition,
      });
      cloned.cueDirectives = applyCueDirectiveAnchorRemaps(
        cloned.cueDirectives,
        remaps
      );
    }
    scoreTopology = cloned;
  }

  const next: CommandBusHistoryState = {
    ...state,
    timeline,
    scoreEvents,
    scoreTopology,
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
