/**
 * Phase 3H.2 — Apply a planned ADD_INSTRUMENT_V1 to command-bus state.
 * Pure: returns a new state; never mutates inputs. Does not create notes/rests.
 */

import {
  computeEngravingMetaFingerprint,
  type CommandBusHistoryState,
} from "@/lib/editing/commandBus";
import type { AddInstrumentPlanDetails } from "./planAddInstrument";
import { cloneScoreTopologySnapshot } from "./scoreTopologySnapshot";

export function applyAddInstrumentPlan(
  state: CommandBusHistoryState,
  details: AddInstrumentPlanDetails
): CommandBusHistoryState {
  const scoreTopology = cloneScoreTopologySnapshot(details.nextTopology);
  return {
    ...state,
    scoreTopology,
    // Explicit: ADD never fabricates notes or rests.
    tracks: state.tracks,
    engravingMetaFingerprint: computeEngravingMetaFingerprint({
      ...state,
      scoreTopology,
    }),
  };
}

/** Count rest-like notes (velocity 0) across tracks — ADD must leave this unchanged. */
export function countCanonicalRestNotes(
  state: Pick<CommandBusHistoryState, "tracks">
): number {
  let count = 0;
  for (const family of Object.values(state.tracks)) {
    for (const note of family) {
      if (note.velocity === 0) count += 1;
    }
  }
  return count;
}
