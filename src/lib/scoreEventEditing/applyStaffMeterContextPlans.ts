/**
 * Phase 3I.8 — Apply staff meter context plans.
 * Never remaps notes. Never creates staff-local MeasureId collections.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import { computeEngravingMetaFingerprint } from "@/lib/editing/commandBus/historyState";
import { compareScorePositions } from "@/lib/scoreEvents";
import type { StaffMeterContextEvent } from "@/types/scoreEvents";
import type {
  RemoveStaffMeterContextPlanDetails,
  StaffMeterContextPlanDetails,
} from "./planStaffMeterContext";

function withFingerprint(
  state: CommandBusHistoryState
): CommandBusHistoryState {
  state.engravingMetaFingerprint = computeEngravingMetaFingerprint(state);
  return state;
}

function sortContexts(
  events: StaffMeterContextEvent[]
): StaffMeterContextEvent[] {
  return [...events].sort((a, b) =>
    compareScorePositions(a.position, b.position)
  );
}

export function applyStaffMeterContextPlan(
  state: CommandBusHistoryState,
  details: StaffMeterContextPlanDetails
): CommandBusHistoryState {
  let events: StaffMeterContextEvent[] = (
    state.scoreEvents.staffMeterContextEvents ?? []
  ).map((e) => ({
    ...e,
    position: { ...e.position },
    displayedMeter: { ...e.displayedMeter },
    ...(e.beatGrouping ? { beatGrouping: [...e.beatGrouping] } : {}),
  }));

  for (const mutation of details.mutations) {
    const next: StaffMeterContextEvent = {
      id: String(mutation.eventId),
      position: {
        measureId: mutation.legacyMeasureId,
        beat: mutation.beat,
      },
      instrumentId: String(mutation.instrumentId),
      staffId: String(mutation.staffId),
      displayedMeter: { ...mutation.displayedMeter },
      ...(mutation.beatGrouping
        ? { beatGrouping: [...mutation.beatGrouping] }
        : {}),
      durationCompatibility: mutation.durationCompatibility,
    };
    if (mutation.kind === "update") {
      events = events.map((e) =>
        e.id === String(mutation.eventId) ? next : e
      );
    } else {
      events = [...events, next];
    }
  }

  return withFingerprint({
    ...state,
    scoreEvents: {
      ...state.scoreEvents,
      staffMeterContextEvents: sortContexts(events),
    },
  });
}

export function applyRemoveStaffMeterContextPlan(
  state: CommandBusHistoryState,
  details: RemoveStaffMeterContextPlanDetails
): CommandBusHistoryState {
  const remove = new Set(details.removedEventIds.map(String));
  const events = (state.scoreEvents.staffMeterContextEvents ?? []).filter(
    (e) => !remove.has(e.id)
  );
  return withFingerprint({
    ...state,
    scoreEvents: {
      ...state.scoreEvents,
      staffMeterContextEvents: events,
    },
  });
}
