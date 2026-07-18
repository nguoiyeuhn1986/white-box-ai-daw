/**
 * Phase 3I.5 — Apply clef change plans.
 * Never mutates note IDs, stored pitch, or staff/voice routing.
 * Never persists courtesy / derived clefs.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import { computeEngravingMetaFingerprint } from "@/lib/editing/commandBus/historyState";
import { compareScorePositions, measureIndexFromId } from "@/lib/scoreEvents";
import type { ClefEvent } from "@/types/scoreEvents";
import type { ClefChangePlanDetails } from "./planAddClefChange";
import type { UpdateClefChangePlanDetails } from "./planUpdateClefChange";
import type { RemoveClefChangePlanDetails } from "./planRemoveClefChange";

function sortClefEvents(events: ClefEvent[]): ClefEvent[] {
  return [...events].sort((a, b) => {
    const byPos = compareScorePositions(a.position, b.position);
    if (byPos !== 0) return byPos;
    return String(a.staffId ?? "").localeCompare(String(b.staffId ?? ""));
  });
}

function withFingerprint(
  state: CommandBusHistoryState
): CommandBusHistoryState {
  state.engravingMetaFingerprint = computeEngravingMetaFingerprint(state);
  return state;
}

export function applyAddClefChangePlan(
  state: CommandBusHistoryState,
  details: ClefChangePlanDetails
): CommandBusHistoryState {
  const mutation = details.mutation;
  let clefEvents = state.scoreEvents.clefEvents.map((e) => ({
    ...e,
    position: { ...e.position },
  }));

  const next: ClefEvent = {
    id: String(mutation.eventId),
    position: {
      measureId: mutation.legacyMeasureId,
      beat: mutation.beat,
    },
    clef: mutation.clef,
    staffId: String(mutation.staffId),
    instrumentId: String(mutation.instrumentId),
  };

  if (mutation.kind === "update") {
    clefEvents = clefEvents.map((e) =>
      e.id === String(mutation.eventId) ? next : e
    );
  } else {
    clefEvents = [...clefEvents, next];
  }

  const nextState: CommandBusHistoryState = {
    ...state,
    tracks: state.tracks,
    noteRouting: state.noteRouting,
    voiceRouting: state.voiceRouting,
    scoreEvents: {
      ...state.scoreEvents,
      clefEvents: sortClefEvents(clefEvents),
    },
  };
  return withFingerprint(nextState);
}

export function applyUpdateClefChangePlan(
  state: CommandBusHistoryState,
  details: UpdateClefChangePlanDetails
): CommandBusHistoryState {
  const clefEvents = sortClefEvents(
    state.scoreEvents.clefEvents.map((e) =>
      e.id === String(details.eventId)
        ? {
            id: e.id,
            position: {
              measureId: details.legacyMeasureId,
              beat: details.beat,
            },
            clef: details.clef,
            staffId: String(details.staffId),
            instrumentId: String(details.instrumentId),
          }
        : { ...e, position: { ...e.position } }
    )
  );

  const nextState: CommandBusHistoryState = {
    ...state,
    tracks: state.tracks,
    noteRouting: state.noteRouting,
    voiceRouting: state.voiceRouting,
    scoreEvents: {
      ...state.scoreEvents,
      clefEvents,
    },
  };
  return withFingerprint(nextState);
}

export function applyRemoveClefChangePlan(
  state: CommandBusHistoryState,
  details: RemoveClefChangePlanDetails
): CommandBusHistoryState {
  const clefEvents = state.scoreEvents.clefEvents.filter(
    (e) => e.id !== String(details.removedEventId)
  );
  const nextState: CommandBusHistoryState = {
    ...state,
    tracks: state.tracks,
    noteRouting: state.noteRouting,
    voiceRouting: state.voiceRouting,
    scoreEvents: {
      ...state.scoreEvents,
      clefEvents,
    },
  };
  return withFingerprint(nextState);
}

/** Effective clef on a staff: last explicit event, else staff default. */
export function effectiveClefForStaffAt(
  events: readonly ClefEvent[],
  staffId: string,
  measureOrder: number,
  beat = 0,
  staffDefault = "treble"
): { clef: string; eventId: string | null; fromDefault: boolean } {
  const scoped = events.filter(
    (e) => !e.staffId || String(e.staffId) === String(staffId)
  );
  const sorted = sortClefEvents([...scoped]);
  let best: ClefEvent | null = null;
  for (const event of sorted) {
    const order = measureIndexFromId(event.position.measureId);
    if (order > measureOrder) break;
    if (order === measureOrder && event.position.beat > beat + 1e-9) break;
    best = event;
  }
  if (best) {
    return { clef: best.clef, eventId: best.id, fromDefault: false };
  }
  return { clef: staffDefault, eventId: null, fromDefault: true };
}
