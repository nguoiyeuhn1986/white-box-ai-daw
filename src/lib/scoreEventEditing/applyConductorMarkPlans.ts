/**
 * Phase 3I.6 — Apply rehearsal / navigation / bar-number plans.
 * Never schedules playback jumps. Never persists DOM text bounds.
 * Never creates one canonical event per displayed bar number.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import { computeEngravingMetaFingerprint } from "@/lib/editing/commandBus/historyState";
import { compareScorePositions } from "@/lib/scoreEvents";
import type {
  NavigationMarkEvent,
  RehearsalMarkEvent,
} from "@/types/scoreEvents";
import type {
  RehearsalMarkPlanDetails,
  RemoveRehearsalMarkPlanDetails,
} from "./planRehearsalMark";
import type {
  NavigationMarkPlanDetails,
  RemoveNavigationMarkPlanDetails,
} from "./planNavigationMark";
import type { BarNumberPolicyPlanDetails } from "./planBarNumberPolicy";
import { deriveRehearsalDisplayLabels } from "./conductorMarkValidation";

function withFingerprint(
  state: CommandBusHistoryState
): CommandBusHistoryState {
  state.engravingMetaFingerprint = computeEngravingMetaFingerprint(state);
  return state;
}

function sortRehearsal(events: RehearsalMarkEvent[]): RehearsalMarkEvent[] {
  return [...events].sort((a, b) =>
    compareScorePositions(a.position, b.position)
  );
}

function sortNav(events: NavigationMarkEvent[]): NavigationMarkEvent[] {
  return [...events].sort((a, b) =>
    compareScorePositions(a.position, b.position)
  );
}

/**
 * After mutation, refresh derived display labels for automatic policies
 * without changing event IDs.
 */
function withDerivedLabels(
  events: RehearsalMarkEvent[]
): RehearsalMarkEvent[] {
  const derived = deriveRehearsalDisplayLabels(events);
  return events.map((e) => {
    const display = derived.get(e.id);
    if (display === undefined) return e;
    if ((e.labelPolicy ?? "explicit") === "explicit") return e;
    return { ...e, label: display };
  });
}

export function applyRehearsalMarkPlan(
  state: CommandBusHistoryState,
  details: RehearsalMarkPlanDetails
): CommandBusHistoryState {
  const mutation = details.mutation;
  let events = state.scoreEvents.rehearsalMarkEvents.map((e) => ({
    ...e,
    position: { ...e.position },
  }));

  const next: RehearsalMarkEvent = {
    id: String(mutation.eventId),
    position: {
      measureId: mutation.legacyMeasureId,
      beat: mutation.beat,
    },
    label: mutation.label,
    labelPolicy: mutation.labelPolicy,
    enclosure: mutation.enclosure,
    placement: mutation.placement,
  };

  if (mutation.kind === "update") {
    events = events.map((e) => (e.id === String(mutation.eventId) ? next : e));
  } else {
    events = [...events, next];
  }

  const nextState: CommandBusHistoryState = {
    ...state,
    scoreEvents: {
      ...state.scoreEvents,
      rehearsalMarkEvents: withDerivedLabels(sortRehearsal(events)),
    },
  };
  return withFingerprint(nextState);
}

export function applyRemoveRehearsalMarkPlan(
  state: CommandBusHistoryState,
  details: RemoveRehearsalMarkPlanDetails
): CommandBusHistoryState {
  const events = state.scoreEvents.rehearsalMarkEvents.filter(
    (e) => e.id !== String(details.removedEventId)
  );
  const nextState: CommandBusHistoryState = {
    ...state,
    scoreEvents: {
      ...state.scoreEvents,
      rehearsalMarkEvents: withDerivedLabels(sortRehearsal(events)),
    },
  };
  return withFingerprint(nextState);
}

export function applyNavigationMarkPlan(
  state: CommandBusHistoryState,
  details: NavigationMarkPlanDetails
): CommandBusHistoryState {
  const mutation = details.mutation;
  let events = (state.scoreEvents.navigationMarkEvents ?? []).map((e) => ({
    ...e,
    position: { ...e.position },
  }));

  const next: NavigationMarkEvent = {
    id: String(mutation.eventId),
    position: {
      measureId: mutation.legacyMeasureId,
      beat: mutation.beat,
    },
    kind: mutation.navigationKind,
    ...(mutation.label !== undefined ? { label: mutation.label } : {}),
    ...(mutation.targetEventId
      ? { targetEventId: String(mutation.targetEventId) }
      : {}),
    ...(mutation.allowUnresolvedTarget
      ? { allowUnresolvedTarget: true }
      : {}),
  };

  if (mutation.kind === "update") {
    events = events.map((e) => (e.id === String(mutation.eventId) ? next : e));
  } else {
    events = [...events, next];
  }

  const nextState: CommandBusHistoryState = {
    ...state,
    scoreEvents: {
      ...state.scoreEvents,
      navigationMarkEvents: sortNav(events),
    },
  };
  return withFingerprint(nextState);
}

export function applyRemoveNavigationMarkPlan(
  state: CommandBusHistoryState,
  details: RemoveNavigationMarkPlanDetails
): CommandBusHistoryState {
  const events = (state.scoreEvents.navigationMarkEvents ?? []).filter(
    (e) => e.id !== String(details.removedEventId)
  );
  const nextState: CommandBusHistoryState = {
    ...state,
    scoreEvents: {
      ...state.scoreEvents,
      navigationMarkEvents: events,
    },
  };
  return withFingerprint(nextState);
}

export function applyBarNumberPolicyPlan(
  state: CommandBusHistoryState,
  details: BarNumberPolicyPlanDetails
): CommandBusHistoryState {
  const nextState: CommandBusHistoryState = {
    ...state,
    barNumberPolicy: { ...details.policy },
    // Explicit: do not create per-bar-number events on scoreEvents.
    scoreEvents: state.scoreEvents,
  };
  return withFingerprint(nextState);
}
