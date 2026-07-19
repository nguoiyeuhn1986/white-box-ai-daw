/**
 * Phase 4.4 — Apply section-mode span plans (topology only; no note/staff mutation).
 */

import {
  computeEngravingMetaFingerprint,
  toNotationHistorySnapshot,
  type CommandBusHistoryState,
} from "@/lib/editing/commandBus";
import { cloneScoreTopologySnapshot } from "./scoreTopologySnapshot";
import type { CreateSectionModeSpanPlanDetails } from "./planCreateSectionModeSpan";
import type {
  RemoveSectionModeSpanPlanDetails,
  SetDivisiAssignmentPlanDetails,
  UpdateSectionModeSpanPlanDetails,
} from "./planUpdateSectionModeSpan";

function applyTopologyOnly(
  state: CommandBusHistoryState,
  nextTopology: CreateSectionModeSpanPlanDetails["nextTopology"]
): CommandBusHistoryState {
  const next: CommandBusHistoryState = {
    ...state,
    scoreTopology: cloneScoreTopologySnapshot(nextTopology),
    tracks: {
      strings: state.tracks.strings.map((n) => ({ ...n })),
      woodwinds: state.tracks.woodwinds.map((n) => ({ ...n })),
      brass: state.tracks.brass.map((n) => ({ ...n })),
      percussion: state.tracks.percussion.map((n) => ({ ...n })),
    },
  };
  return {
    ...next,
    engravingMetaFingerprint: computeEngravingMetaFingerprint(
      toNotationHistorySnapshot(next)
    ),
  };
}

export function applyCreateSectionModeSpanPlan(
  state: CommandBusHistoryState,
  details: CreateSectionModeSpanPlanDetails
): CommandBusHistoryState {
  return applyTopologyOnly(state, details.nextTopology);
}

export function applyUpdateSectionModeSpanPlan(
  state: CommandBusHistoryState,
  details: UpdateSectionModeSpanPlanDetails
): CommandBusHistoryState {
  return applyTopologyOnly(state, details.nextTopology);
}

export function applyRemoveSectionModeSpanPlan(
  state: CommandBusHistoryState,
  details: RemoveSectionModeSpanPlanDetails
): CommandBusHistoryState {
  return applyTopologyOnly(state, details.nextTopology);
}

export function applySetDivisiAssignmentPlan(
  state: CommandBusHistoryState,
  details: SetDivisiAssignmentPlanDetails
): CommandBusHistoryState {
  return applyTopologyOnly(state, details.nextTopology);
}
