/**
 * Phase 4.6 — Apply part definition plans (topology only; never mutates tracks).
 */

import {
  computeEngravingMetaFingerprint,
  toNotationHistorySnapshot,
  type CommandBusHistoryState,
} from "@/lib/editing/commandBus";
import { cloneScoreTopologySnapshot } from "./scoreTopologySnapshot";
import type {
  CreatePartDefinitionPlanDetails,
  RemovePartDefinitionPlanDetails,
  UpdatePartDefinitionPlanDetails,
} from "./planPartDefinition";

function applyTopologyOnly(
  state: CommandBusHistoryState,
  nextTopology: CreatePartDefinitionPlanDetails["nextTopology"]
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

export function applyCreatePartDefinitionPlan(
  state: CommandBusHistoryState,
  details: CreatePartDefinitionPlanDetails
): CommandBusHistoryState {
  return applyTopologyOnly(state, details.nextTopology);
}

export function applyUpdatePartDefinitionPlan(
  state: CommandBusHistoryState,
  details: UpdatePartDefinitionPlanDetails
): CommandBusHistoryState {
  return applyTopologyOnly(state, details.nextTopology);
}

export function applyRemovePartDefinitionPlan(
  state: CommandBusHistoryState,
  details: RemovePartDefinitionPlanDetails
): CommandBusHistoryState {
  return applyTopologyOnly(state, details.nextTopology);
}
