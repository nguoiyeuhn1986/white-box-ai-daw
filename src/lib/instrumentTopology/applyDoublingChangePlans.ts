/**
 * Phase 3H.6 — Apply doubling / instrument-change plans.
 * Metadata only — never mutates tracks, note IDs, or concert pitch.
 */

import {
  computeEngravingMetaFingerprint,
  type CommandBusHistoryState,
} from "@/lib/editing/commandBus";
import type { SetInstrumentDoublingPlanDetails } from "./planSetInstrumentDoubling";
import type { AddInstrumentChangePlanDetails } from "./planAddInstrumentChange";
import type { UpdateInstrumentChangePlanDetails } from "./planUpdateInstrumentChange";
import type { RemoveInstrumentChangePlanDetails } from "./planRemoveInstrumentChange";
import { cloneScoreTopologySnapshot } from "./scoreTopologySnapshot";

function applyTopologyOnly(
  state: CommandBusHistoryState,
  details: { nextTopology: Parameters<typeof cloneScoreTopologySnapshot>[0] }
): CommandBusHistoryState {
  const scoreTopology = cloneScoreTopologySnapshot(details.nextTopology);
  const next: CommandBusHistoryState = {
    ...state,
    scoreTopology,
    // Explicit: doubling/change never rewrite notes or pitch.
    tracks: state.tracks,
    noteRouting: state.noteRouting,
  };
  return {
    ...next,
    engravingMetaFingerprint: computeEngravingMetaFingerprint(next),
  };
}

export function applySetInstrumentDoublingPlan(
  state: CommandBusHistoryState,
  details: SetInstrumentDoublingPlanDetails
): CommandBusHistoryState {
  return applyTopologyOnly(state, details);
}

export function applyAddInstrumentChangePlan(
  state: CommandBusHistoryState,
  details: AddInstrumentChangePlanDetails
): CommandBusHistoryState {
  return applyTopologyOnly(state, details);
}

export function applyUpdateInstrumentChangePlan(
  state: CommandBusHistoryState,
  details: UpdateInstrumentChangePlanDetails
): CommandBusHistoryState {
  return applyTopologyOnly(state, details);
}

export function applyRemoveInstrumentChangePlan(
  state: CommandBusHistoryState,
  details: RemoveInstrumentChangePlanDetails
): CommandBusHistoryState {
  return applyTopologyOnly(state, details);
}
