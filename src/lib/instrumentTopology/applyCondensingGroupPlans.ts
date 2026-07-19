/**
 * Phase 4.7 — Apply condensing group plans (topology only; never mutates tracks).
 */

import {
  computeEngravingMetaFingerprint,
  toNotationHistorySnapshot,
  type CommandBusHistoryState,
} from "@/lib/editing/commandBus";
import { cloneScoreTopologySnapshot } from "./scoreTopologySnapshot";
import type {
  CreateCondensingGroupPlanDetails,
  RemoveCondensingGroupPlanDetails,
  UpdateCondensingGroupPlanDetails,
} from "./planCondensingGroup";

function applyTopologyOnly(
  state: CommandBusHistoryState,
  nextTopology: CreateCondensingGroupPlanDetails["nextTopology"]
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

export function applyCreateCondensingGroupPlan(
  state: CommandBusHistoryState,
  details: CreateCondensingGroupPlanDetails
): CommandBusHistoryState {
  return applyTopologyOnly(state, details.nextTopology);
}

export function applyUpdateCondensingGroupPlan(
  state: CommandBusHistoryState,
  details: UpdateCondensingGroupPlanDetails
): CommandBusHistoryState {
  return applyTopologyOnly(state, details.nextTopology);
}

export function applyRemoveCondensingGroupPlan(
  state: CommandBusHistoryState,
  details: RemoveCondensingGroupPlanDetails
): CommandBusHistoryState {
  return applyTopologyOnly(state, details.nextTopology);
}
