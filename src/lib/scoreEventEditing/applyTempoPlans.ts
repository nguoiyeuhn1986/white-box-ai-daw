/**
 * Phase 3I.4 — Apply tempo mark / transition plans.
 * Never mutates note timing. Never generates intermediate tempo events.
 * Never schedules playback.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import { computeEngravingMetaFingerprint } from "@/lib/editing/commandBus/historyState";
import {
  compareScorePositions,
  measureIndexFromId,
} from "@/lib/scoreEvents";
import type { TempoEvent, TempoTransitionEvent } from "@/types/scoreEvents";
import type { TempoMarkChangePlanDetails } from "./planTempoMarkChange";
import type { UpdateTempoMarkPlanDetails } from "./planUpdateTempoMark";
import type { RemoveTempoMarkPlanDetails } from "./planRemoveTempoMark";
import type {
  RemoveTempoTransitionPlanDetails,
  TempoTransitionChangePlanDetails,
} from "./planTempoTransition";

function sortTempoEvents(events: TempoEvent[]): TempoEvent[] {
  return [...events].sort((a, b) =>
    compareScorePositions(a.position, b.position)
  );
}

function sortTransitions(
  events: TempoTransitionEvent[]
): TempoTransitionEvent[] {
  return [...events].sort((a, b) => {
    const byStart = compareScorePositions(a.start, b.start);
    if (byStart !== 0) return byStart;
    return compareScorePositions(a.end, b.end);
  });
}

function withFingerprint(
  state: CommandBusHistoryState
): CommandBusHistoryState {
  state.engravingMetaFingerprint = computeEngravingMetaFingerprint(state);
  return state;
}

function toTempoEventFields(
  mutation: TempoMarkChangePlanDetails["mutation"] | UpdateTempoMarkPlanDetails
): Omit<TempoEvent, "id" | "position"> {
  return {
    ...(mutation.bpm !== undefined ? { bpm: mutation.bpm } : {}),
    ...(mutation.text !== undefined ? { text: mutation.text } : {}),
    ...(mutation.beatUnit !== undefined ? { beatUnit: mutation.beatUnit } : {}),
    ...(mutation.dotted ? { dotted: true } : {}),
    ...(mutation.visible === false ? { visible: false } : {}),
    ...(mutation.placement !== undefined
      ? { placement: mutation.placement }
      : {}),
  };
}

export function applyTempoMarkChangePlan(
  state: CommandBusHistoryState,
  details: TempoMarkChangePlanDetails
): CommandBusHistoryState {
  const mutation = details.mutation;
  let tempoEvents = state.scoreEvents.tempoEvents.map((e) => ({
    ...e,
    position: { ...e.position },
  }));

  const fields = toTempoEventFields(mutation);
  const position = {
    measureId: mutation.legacyMeasureId,
    beat: mutation.beat,
  };

  if (mutation.kind === "update") {
    tempoEvents = tempoEvents.map((e) =>
      e.id === String(mutation.eventId)
        ? { id: e.id, position, ...fields }
        : e
    );
  } else {
    tempoEvents = [
      ...tempoEvents,
      { id: String(mutation.eventId), position, ...fields },
    ];
  }

  const nextState: CommandBusHistoryState = {
    ...state,
    tracks: state.tracks,
    scoreEvents: {
      ...state.scoreEvents,
      tempoEvents: sortTempoEvents(tempoEvents),
    },
  };
  return withFingerprint(nextState);
}

export function applyUpdateTempoMarkPlan(
  state: CommandBusHistoryState,
  details: UpdateTempoMarkPlanDetails
): CommandBusHistoryState {
  const fields = toTempoEventFields(details);
  const tempoEvents = sortTempoEvents(
    state.scoreEvents.tempoEvents.map((e) =>
      e.id === String(details.eventId)
        ? {
            id: e.id,
            position: {
              measureId: details.legacyMeasureId,
              beat: details.beat,
            },
            ...fields,
          }
        : { ...e, position: { ...e.position } }
    )
  );

  const nextState: CommandBusHistoryState = {
    ...state,
    tracks: state.tracks,
    scoreEvents: {
      ...state.scoreEvents,
      tempoEvents,
    },
  };
  return withFingerprint(nextState);
}

export function applyRemoveTempoMarkPlan(
  state: CommandBusHistoryState,
  details: RemoveTempoMarkPlanDetails
): CommandBusHistoryState {
  const tempoEvents = state.scoreEvents.tempoEvents.filter(
    (e) => e.id !== String(details.removedEventId)
  );
  const nextState: CommandBusHistoryState = {
    ...state,
    tracks: state.tracks,
    scoreEvents: {
      ...state.scoreEvents,
      tempoEvents,
    },
  };
  return withFingerprint(nextState);
}

export function applyTempoTransitionChangePlan(
  state: CommandBusHistoryState,
  details: TempoTransitionChangePlanDetails
): CommandBusHistoryState {
  const mutation = details.mutation;
  let transitions = (state.scoreEvents.tempoTransitionEvents ?? []).map(
    (e) => ({
      ...e,
      start: { ...e.start },
      end: { ...e.end },
    })
  );

  const nextEvent: TempoTransitionEvent = {
    id: String(mutation.eventId),
    start: {
      measureId: mutation.start.legacyMeasureId,
      beat: mutation.start.beat,
    },
    end: {
      measureId: mutation.end.legacyMeasureId,
      beat: mutation.end.beat,
    },
    kind: mutation.transitionKind,
    ...(mutation.startBpm !== undefined ? { startBpm: mutation.startBpm } : {}),
    ...(mutation.endBpm !== undefined ? { endBpm: mutation.endBpm } : {}),
    ...(mutation.text !== undefined ? { text: mutation.text } : {}),
    ...(mutation.visible === false ? { visible: false } : {}),
  };

  if (mutation.kind === "update") {
    transitions = transitions.map((e) =>
      e.id === String(mutation.eventId) ? nextEvent : e
    );
  } else {
    transitions = [...transitions, nextEvent];
  }

  // Explicit: do not invent intermediate tempo marks from transitions.
  const nextState: CommandBusHistoryState = {
    ...state,
    tracks: state.tracks,
    scoreEvents: {
      ...state.scoreEvents,
      tempoEvents: state.scoreEvents.tempoEvents,
      tempoTransitionEvents: sortTransitions(transitions),
    },
  };
  return withFingerprint(nextState);
}

export function applyRemoveTempoTransitionPlan(
  state: CommandBusHistoryState,
  details: RemoveTempoTransitionPlanDetails
): CommandBusHistoryState {
  const tempoTransitionEvents = (
    state.scoreEvents.tempoTransitionEvents ?? []
  ).filter((e) => e.id !== String(details.removedEventId));
  const nextState: CommandBusHistoryState = {
    ...state,
    tracks: state.tracks,
    scoreEvents: {
      ...state.scoreEvents,
      tempoTransitionEvents,
    },
  };
  return withFingerprint(nextState);
}

/** Deterministic effective BPM after removals/updates (text-only skipped). */
export function effectiveNumericTempoAt(
  events: readonly TempoEvent[],
  measureOrder: number,
  beat = 0,
  fallbackBpm = 120
): number {
  const sorted = sortTempoEvents([...events]);
  let best: number | null = null;
  for (const event of sorted) {
    const order = measureIndexFromId(event.position.measureId);
    if (order > measureOrder) break;
    if (order === measureOrder && event.position.beat > beat + 1e-9) break;
    if (typeof event.bpm === "number" && Number.isFinite(event.bpm)) {
      best = event.bpm;
    }
  }
  return best ?? fallbackBpm;
}
