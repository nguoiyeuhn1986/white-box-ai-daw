/**
 * Phase 3I.7 — Apply score annotation plans.
 * Never mutates Phase 3G expressionTexts. Never stores pixel coordinates.
 * Never interprets text as playback instructions.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import { computeEngravingMetaFingerprint } from "@/lib/editing/commandBus/historyState";
import { compareScorePositions } from "@/lib/scoreEvents";
import type { ScoreAnnotationEvent } from "@/types/scoreEvents";
import type {
  RemoveScoreAnnotationPlanDetails,
  ScoreAnnotationPlanDetails,
} from "./planScoreAnnotation";

function withFingerprint(
  state: CommandBusHistoryState
): CommandBusHistoryState {
  state.engravingMetaFingerprint = computeEngravingMetaFingerprint(state);
  return state;
}

function sortAnnotations(
  events: ScoreAnnotationEvent[]
): ScoreAnnotationEvent[] {
  return [...events].sort((a, b) =>
    compareScorePositions(a.position, b.position)
  );
}

export function applyScoreAnnotationPlan(
  state: CommandBusHistoryState,
  details: ScoreAnnotationPlanDetails
): CommandBusHistoryState {
  const mutation = details.mutation;
  let events = (state.scoreEvents.annotationEvents ?? []).map((e) => ({
    ...e,
    position: { ...e.position },
  }));

  const next: ScoreAnnotationEvent = {
    id: String(mutation.eventId),
    position: {
      measureId: mutation.legacyMeasureId,
      beat: mutation.beat,
    },
    text: mutation.text,
    category: mutation.category,
    scopeType: mutation.scopeType,
    ...(mutation.instrumentId
      ? { instrumentId: String(mutation.instrumentId) }
      : {}),
    ...(mutation.staffId ? { staffId: String(mutation.staffId) } : {}),
    placement: mutation.placement,
    styleToken: mutation.styleToken,
    enclosure: mutation.enclosure,
    visibility: mutation.visibility,
  };

  if (mutation.kind === "update") {
    events = events.map((e) =>
      e.id === String(mutation.eventId) ? next : e
    );
  } else {
    events = [...events, next];
  }

  const nextState: CommandBusHistoryState = {
    ...state,
    // Explicit: leave Phase 3G expressiveMarks untouched.
    expressiveMarks: state.expressiveMarks,
    scoreEvents: {
      ...state.scoreEvents,
      annotationEvents: sortAnnotations(events),
    },
  };
  return withFingerprint(nextState);
}

export function applyRemoveScoreAnnotationPlan(
  state: CommandBusHistoryState,
  details: RemoveScoreAnnotationPlanDetails
): CommandBusHistoryState {
  const events = (state.scoreEvents.annotationEvents ?? []).filter(
    (e) => e.id !== String(details.removedEventId)
  );
  const nextState: CommandBusHistoryState = {
    ...state,
    expressiveMarks: state.expressiveMarks,
    scoreEvents: {
      ...state.scoreEvents,
      annotationEvents: events,
    },
  };
  return withFingerprint(nextState);
}
