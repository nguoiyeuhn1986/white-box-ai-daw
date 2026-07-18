/**
 * Phase 3I.3 — Apply key/tonality plans. Never mutates note pitch or timing.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import { computeEngravingMetaFingerprint } from "@/lib/editing/commandBus/historyState";
import { measureIndexFromId } from "@/lib/scoreEvents";
import type { KeySignatureChangePlanDetails } from "./planKeySignatureChange";
import type { RemoveKeySignaturePlanDetails } from "./planRemoveKeySignature";

export function applyKeySignatureChangePlan(
  state: CommandBusHistoryState,
  details: KeySignatureChangePlanDetails
): CommandBusHistoryState {
  const mutation = details.mutation;
  let keySignatureEvents = state.scoreEvents.keySignatureEvents.map((e) => ({
    ...e,
    position: { ...e.position },
  }));

  if (mutation.kind === "update") {
    keySignatureEvents = keySignatureEvents.map((e) =>
      e.id === String(mutation.eventId)
        ? {
            ...e,
            position: { measureId: mutation.legacyMeasureId, beat: 0 },
            key: mutation.key,
            mode: mutation.mode,
            fifths: mutation.fifths,
            keyless: mutation.keyless || undefined,
            churchMode: mutation.churchMode,
            spellingPolicy: mutation.spellingPolicy,
            customScaleId: mutation.customScaleId,
          }
        : e
    );
  } else {
    keySignatureEvents = [
      ...keySignatureEvents,
      {
        id: String(mutation.eventId),
        position: { measureId: mutation.legacyMeasureId, beat: 0 },
        key: mutation.key,
        mode: mutation.mode,
        fifths: mutation.fifths,
        keyless: mutation.keyless || undefined,
        churchMode: mutation.churchMode,
        spellingPolicy: mutation.spellingPolicy,
        customScaleId: mutation.customScaleId,
      },
    ];
  }

  keySignatureEvents = [...keySignatureEvents].sort((a, b) => {
    const ma = measureIndexFromId(a.position.measureId);
    const mb = measureIndexFromId(b.position.measureId);
    if (ma !== mb) return ma - mb;
    return a.position.beat - b.position.beat;
  });

  // Notes: intentionally untouched (pitch + timing preserved).
  const nextState: CommandBusHistoryState = {
    ...state,
    tracks: state.tracks,
    scoreEvents: {
      ...state.scoreEvents,
      keySignatureEvents,
    },
  };
  nextState.engravingMetaFingerprint =
    computeEngravingMetaFingerprint(nextState);
  return nextState;
}

export function applyRemoveKeySignaturePlan(
  state: CommandBusHistoryState,
  details: RemoveKeySignaturePlanDetails
): CommandBusHistoryState {
  const keySignatureEvents = state.scoreEvents.keySignatureEvents.filter(
    (e) => e.id !== String(details.removedEventId)
  );
  const nextState: CommandBusHistoryState = {
    ...state,
    tracks: state.tracks,
    scoreEvents: {
      ...state.scoreEvents,
      keySignatureEvents,
    },
  };
  nextState.engravingMetaFingerprint =
    computeEngravingMetaFingerprint(nextState);
  return nextState;
}
