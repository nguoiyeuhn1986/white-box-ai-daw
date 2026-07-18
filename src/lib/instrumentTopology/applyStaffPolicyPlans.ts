/**
 * Phase 3H.7 — Apply transposition / clef / staff-type policy plans.
 * Never mutates tracks, note IDs, concert pitch, or noteRouting.
 */

import {
  computeEngravingMetaFingerprint,
  type CommandBusHistoryState,
} from "@/lib/editing/commandBus";
import type { SetInstrumentTranspositionPolicyPlanDetails } from "./planSetInstrumentTranspositionPolicy";
import type { SetStaffClefPolicyPlanDetails } from "./planSetStaffClefPolicy";
import type { SetStaffTypePlanDetails } from "./planSetStaffType";
import { cloneScoreTopologySnapshot } from "./scoreTopologySnapshot";

function applyTopologyOnly(
  state: CommandBusHistoryState,
  details: { nextTopology: Parameters<typeof cloneScoreTopologySnapshot>[0] }
): CommandBusHistoryState {
  const scoreTopology = cloneScoreTopologySnapshot(details.nextTopology);
  const next: CommandBusHistoryState = {
    ...state,
    scoreTopology,
    // Explicit: policies never rewrite notes, pitch, or routing.
    tracks: state.tracks,
    noteRouting: state.noteRouting,
    scoreEvents: state.scoreEvents,
  };
  return {
    ...next,
    engravingMetaFingerprint: computeEngravingMetaFingerprint(next),
  };
}

export function applySetInstrumentTranspositionPolicyPlan(
  state: CommandBusHistoryState,
  details: SetInstrumentTranspositionPolicyPlanDetails
): CommandBusHistoryState {
  return applyTopologyOnly(state, details);
}

export function applySetStaffClefPolicyPlan(
  state: CommandBusHistoryState,
  details: SetStaffClefPolicyPlanDetails
): CommandBusHistoryState {
  return applyTopologyOnly(state, details);
}

export function applySetStaffTypePlan(
  state: CommandBusHistoryState,
  details: SetStaffTypePlanDetails
): CommandBusHistoryState {
  return applyTopologyOnly(state, details);
}
