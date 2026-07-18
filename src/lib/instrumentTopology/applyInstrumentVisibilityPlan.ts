/**
 * Phase 3H.8 — Apply instrument visibility plan.
 * Topology / visibility only — never mutates tracks or noteRouting.
 */

import {
  computeEngravingMetaFingerprint,
  type CommandBusHistoryState,
} from "@/lib/editing/commandBus";
import type { SetInstrumentVisibilityPlanDetails } from "./planSetInstrumentVisibility";
import { cloneScoreTopologySnapshot } from "./scoreTopologySnapshot";

export function applySetInstrumentVisibilityPlan(
  state: CommandBusHistoryState,
  details: SetInstrumentVisibilityPlanDetails
): CommandBusHistoryState {
  const scoreTopology = cloneScoreTopologySnapshot(details.nextTopology);
  const next: CommandBusHistoryState = {
    ...state,
    scoreTopology,
    tracks: state.tracks,
    noteRouting: state.noteRouting,
    scoreEvents: state.scoreEvents,
  };
  return {
    ...next,
    engravingMetaFingerprint: computeEngravingMetaFingerprint(next),
  };
}
