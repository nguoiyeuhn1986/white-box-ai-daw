/**
 * Phase 4.5 — Apply cue directive plans (topology only; never mutates tracks).
 */

import {
  computeEngravingMetaFingerprint,
  toNotationHistorySnapshot,
  type CommandBusHistoryState,
} from "@/lib/editing/commandBus";
import { cloneScoreTopologySnapshot } from "./scoreTopologySnapshot";
import type { CreateCueDirectivePlanDetails } from "./planCreateCueDirective";
import type {
  RemoveCueDirectivePlanDetails,
  UpdateCueDirectivePlanDetails,
} from "./planUpdateCueDirective";

function applyTopologyOnly(
  state: CommandBusHistoryState,
  nextTopology: CreateCueDirectivePlanDetails["nextTopology"]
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

export function applyCreateCueDirectivePlan(
  state: CommandBusHistoryState,
  details: CreateCueDirectivePlanDetails
): CommandBusHistoryState {
  return applyTopologyOnly(state, details.nextTopology);
}

export function applyUpdateCueDirectivePlan(
  state: CommandBusHistoryState,
  details: UpdateCueDirectivePlanDetails
): CommandBusHistoryState {
  return applyTopologyOnly(state, details.nextTopology);
}

export function applyRemoveCueDirectivePlan(
  state: CommandBusHistoryState,
  details: RemoveCueDirectivePlanDetails
): CommandBusHistoryState {
  return applyTopologyOnly(state, details.nextTopology);
}
