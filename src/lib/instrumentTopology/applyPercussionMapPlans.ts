/**
 * Phase 4.8 — Apply percussion map / note association plans.
 */

import {
  computeEngravingMetaFingerprint,
  toNotationHistorySnapshot,
  type CommandBusHistoryState,
} from "@/lib/editing/commandBus";
import { cloneScoreTopologySnapshot } from "./scoreTopologySnapshot";
import type {
  CreatePercussionMapPlanDetails,
  RemovePercussionMapPlanDetails,
  SetPercussionNoteheadPlanDetails,
  SetPercussionSoundPlanDetails,
  UpdatePercussionMapPlanDetails,
} from "./planPercussionMap";

function withFingerprint(
  state: CommandBusHistoryState
): CommandBusHistoryState {
  return {
    ...state,
    engravingMetaFingerprint: computeEngravingMetaFingerprint(
      toNotationHistorySnapshot(state)
    ),
  };
}

export function applyCreatePercussionMapPlan(
  state: CommandBusHistoryState,
  details: CreatePercussionMapPlanDetails
): CommandBusHistoryState {
  return withFingerprint({
    ...state,
    scoreTopology: cloneScoreTopologySnapshot(details.nextTopology),
    tracks: {
      strings: state.tracks.strings.map((n) => ({ ...n })),
      woodwinds: state.tracks.woodwinds.map((n) => ({ ...n })),
      brass: state.tracks.brass.map((n) => ({ ...n })),
      percussion: state.tracks.percussion.map((n) => ({ ...n })),
    },
  });
}

export function applyUpdatePercussionMapPlan(
  state: CommandBusHistoryState,
  details: UpdatePercussionMapPlanDetails
): CommandBusHistoryState {
  return withFingerprint({
    ...state,
    scoreTopology: cloneScoreTopologySnapshot(details.nextTopology),
    tracks: details.nextTracks
      ? {
          strings: details.nextTracks.strings.map((n) => ({ ...n })),
          woodwinds: details.nextTracks.woodwinds.map((n) => ({ ...n })),
          brass: details.nextTracks.brass.map((n) => ({ ...n })),
          percussion: details.nextTracks.percussion.map((n) => ({ ...n })),
        }
      : {
          strings: state.tracks.strings.map((n) => ({ ...n })),
          woodwinds: state.tracks.woodwinds.map((n) => ({ ...n })),
          brass: state.tracks.brass.map((n) => ({ ...n })),
          percussion: state.tracks.percussion.map((n) => ({ ...n })),
        },
  });
}

export function applyRemovePercussionMapPlan(
  state: CommandBusHistoryState,
  details: RemovePercussionMapPlanDetails
): CommandBusHistoryState {
  return withFingerprint({
    ...state,
    scoreTopology: cloneScoreTopologySnapshot(details.nextTopology),
    tracks: details.nextTracks
      ? {
          strings: details.nextTracks.strings.map((n) => ({ ...n })),
          woodwinds: details.nextTracks.woodwinds.map((n) => ({ ...n })),
          brass: details.nextTracks.brass.map((n) => ({ ...n })),
          percussion: details.nextTracks.percussion.map((n) => ({ ...n })),
        }
      : {
          strings: state.tracks.strings.map((n) => ({ ...n })),
          woodwinds: state.tracks.woodwinds.map((n) => ({ ...n })),
          brass: state.tracks.brass.map((n) => ({ ...n })),
          percussion: state.tracks.percussion.map((n) => ({ ...n })),
        },
  });
}

export function applySetPercussionSoundPlan(
  state: CommandBusHistoryState,
  details: SetPercussionSoundPlanDetails
): CommandBusHistoryState {
  return withFingerprint({
    ...state,
    tracks: {
      strings: details.nextTracks.strings.map((n) => ({ ...n })),
      woodwinds: details.nextTracks.woodwinds.map((n) => ({ ...n })),
      brass: details.nextTracks.brass.map((n) => ({ ...n })),
      percussion: details.nextTracks.percussion.map((n) => ({ ...n })),
    },
  });
}

export function applySetPercussionNoteheadPlan(
  state: CommandBusHistoryState,
  details: SetPercussionNoteheadPlanDetails
): CommandBusHistoryState {
  return withFingerprint({
    ...state,
    tracks: {
      strings: details.nextTracks.strings.map((n) => ({ ...n })),
      woodwinds: details.nextTracks.woodwinds.map((n) => ({ ...n })),
      brass: details.nextTracks.brass.map((n) => ({ ...n })),
      percussion: details.nextTracks.percussion.map((n) => ({ ...n })),
    },
  });
}
