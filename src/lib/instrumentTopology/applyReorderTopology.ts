/**
 * Phase 3H.3 — Apply reorder plans to command-bus state.
 * Pure: topology order only — notes, routing, and staff IDs unchanged.
 */

import {
  computeEngravingMetaFingerprint,
  type CommandBusHistoryState,
} from "@/lib/editing/commandBus";
import type { ReorderInstrumentPlanDetails } from "./planReorderInstrument";
import type { ReorderFamilyPlanDetails } from "./planReorderFamily";
import { cloneScoreTopologySnapshot } from "./scoreTopologySnapshot";

export function applyReorderInstrumentPlan(
  state: CommandBusHistoryState,
  details: ReorderInstrumentPlanDetails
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

export function applyReorderFamilyPlan(
  state: CommandBusHistoryState,
  details: ReorderFamilyPlanDetails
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
