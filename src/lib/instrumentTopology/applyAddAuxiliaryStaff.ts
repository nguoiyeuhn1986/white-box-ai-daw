/**
 * Phase 3H.4 — Apply ADD_AUXILIARY_STAFF_V1 plan.
 * Pure: topology only — never fabricates notes or rests.
 */

import {
  computeEngravingMetaFingerprint,
  type CommandBusHistoryState,
} from "@/lib/editing/commandBus";
import type { AddAuxiliaryStaffPlanDetails } from "./planAddAuxiliaryStaff";
import { cloneScoreTopologySnapshot } from "./scoreTopologySnapshot";

export function applyAddAuxiliaryStaffPlan(
  state: CommandBusHistoryState,
  details: AddAuxiliaryStaffPlanDetails
): CommandBusHistoryState {
  const scoreTopology = cloneScoreTopologySnapshot(details.nextTopology);
  return {
    ...state,
    scoreTopology,
    tracks: state.tracks,
    noteRouting: state.noteRouting,
    voiceRouting: state.voiceRouting,
    ties: state.ties,
    slurs: state.slurs,
    tuplets: state.tuplets,
    beamOverrides: state.beamOverrides,
    crossStaffBeams: state.crossStaffBeams,
    crossStaffPlacements: state.crossStaffPlacements,
    expressiveMarks: state.expressiveMarks,
    performanceMarks: state.performanceMarks,
    engravingMetaFingerprint: computeEngravingMetaFingerprint({
      ...state,
      scoreTopology,
    }),
  };
}
