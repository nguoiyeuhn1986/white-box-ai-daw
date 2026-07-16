/**
 * Phase 3F.2 — Apply a planned measure insertion to command-bus state.
 * Pure: returns a new state; never mutates inputs.
 */

import {
  measureIdFromIndex,
  measureIndexFromId,
} from "@/lib/scoreEvents";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type { Note, Tracks } from "@/types/music";
import type { ScoreEventsState } from "@/types/scoreEvents";
import type { MeasureDefinition, ScoreTimeline } from "@/types/scoreTimeline";
import type { InsertMeasurePlanDetails } from "./planInsertMeasure";

function cloneTracks(tracks: Tracks): Tracks {
  return {
    strings: tracks.strings.map((n) => ({ ...n })),
    woodwinds: tracks.woodwinds.map((n) => ({ ...n })),
    brass: tracks.brass.map((n) => ({ ...n })),
    percussion: tracks.percussion.map((n) => ({ ...n })),
  };
}

function shiftScoreEventPositions(
  events: ScoreEventsState,
  insertOrder: number
): ScoreEventsState {
  const shiftList = <T extends { position: { measureId: string; beat: number } }>(
    list: T[]
  ): T[] =>
    list.map((event) => {
      const index = measureIndexFromId(event.position.measureId);
      if (index < insertOrder) return { ...event, position: { ...event.position } };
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

function rebaseNoteTimes(
  tracks: Tracks,
  insertOrder: number,
  durationBeats: number,
  measureBeats: number
): Tracks {
  const shiftNote = (note: Note): Note => {
    const measureIndex = Math.floor(note.time / measureBeats + 1e-9);
    if (measureIndex < insertOrder) return note;
    return { ...note, time: note.time + durationBeats };
  };
  return {
    strings: tracks.strings.map(shiftNote),
    woodwinds: tracks.woodwinds.map(shiftNote),
    brass: tracks.brass.map(shiftNote),
    percussion: tracks.percussion.map(shiftNote),
  };
}

function buildNextTimeline(
  previous: ScoreTimeline | undefined,
  details: InsertMeasurePlanDetails
): ScoreTimeline {
  const prior = previous?.measures ?? [];
  const nextMeasures: MeasureDefinition[] = prior.map((m) => {
    const nextOrder = details.nextOrdersByMeasureId[String(m.id)];
    return {
      ...m,
      order: nextOrder ?? m.order,
    };
  });
  nextMeasures.push({ ...details.newMeasure });
  nextMeasures.sort((a, b) => a.order - b.order);
  // Contiguous 0..n-1 renumber (identity preserved).
  return {
    measures: nextMeasures.map((m, index) => ({
      ...m,
      order: index,
    })),
  };
}

/**
 * Apply insert-measure plan details onto command-bus history state.
 */
export function applyInsertMeasurePlan(
  state: Readonly<CommandBusHistoryState>,
  details: InsertMeasurePlanDetails,
  options?: { measureBeats?: number }
): CommandBusHistoryState {
  const measureBeats = options?.measureBeats ?? 4;
  const timeline = buildNextTimeline(state.timeline, details);
  let scoreEvents = shiftScoreEventPositions(
    state.scoreEvents,
    details.insertOrder
  );

  if (details.meterEventsToCreate.length > 0) {
    const added = details.meterEventsToCreate.map((event) => ({
      id: event.eventId,
      position: {
        measureId: measureIdFromIndex(event.order),
        beat: 0,
      },
      numerator: event.numerator,
      denominator: event.denominator,
    }));
    scoreEvents = {
      ...scoreEvents,
      timeSignatureEvents: [
        ...scoreEvents.timeSignatureEvents.map((e) => ({
          ...e,
          position: { ...e.position },
        })),
        ...added,
      ],
    };
  }

  const tracks = rebaseNoteTimes(
    cloneTracks(state.tracks),
    details.insertOrder,
    details.durationBeats,
    measureBeats
  );

  return {
    ...state,
    timeline,
    tracks,
    scoreEvents,
  };
}

/** Count rest-like notes (writtenDuration rest tool markers are not used; velocity 0 + pitch rest). */
export function countCanonicalRestNotes(tracks: Tracks): number {
  let count = 0;
  for (const family of Object.values(tracks)) {
    for (const note of family) {
      if (note.pitch === "rest" || note.writtenDuration === undefined && note.velocity === 0 && note.pitch === "") {
        count += 1;
      }
    }
  }
  return count;
}
