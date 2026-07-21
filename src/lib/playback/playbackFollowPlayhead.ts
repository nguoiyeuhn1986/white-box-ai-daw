/**
 * Phase 6.9 — Follow-playhead view hints without selection mutation.
 */

import type { MeasureId } from "@/types/orchestralScore";
import type { TransportSession } from "./transportStateMachine";
import { resolvePlaybackPlayhead } from "./playheadModel";
import type {
  PlaybackFollowPlayheadMode,
  PlaybackSurfaceSelectionSnapshot,
  PlaybackSurfaceViewHint,
} from "./playbackSurfaceTypes";

export function resolveFollowPlayheadViewHint(input: {
  session: TransportSession;
  followPlayhead: PlaybackFollowPlayheadMode;
  selection: PlaybackSurfaceSelectionSnapshot;
}): PlaybackSurfaceViewHint | null {
  if (!input.followPlayhead.enabled) return null;

  const playhead = resolvePlaybackPlayhead(input.session, {
    viewMode: input.followPlayhead.viewMode,
    followActiveMeasure: true,
  });

  return Object.freeze({
    activeMeasureId: playhead.position.measureId as MeasureId,
    playheadPosition: playhead.position,
    followEnabled: true,
    viewMode: input.followPlayhead.viewMode,
  });
}

export function followPlayheadPreservesSelection(input: {
  before: PlaybackSurfaceSelectionSnapshot;
  after: PlaybackSurfaceSelectionSnapshot;
}): boolean {
  if (input.before.selectedNoteIds.length !== input.after.selectedNoteIds.length) {
    return false;
  }
  for (let i = 0; i < input.before.selectedNoteIds.length; i++) {
    if (input.before.selectedNoteIds[i] !== input.after.selectedNoteIds[i]) {
      return false;
    }
  }
  return (
    input.before.activeMeasure === input.after.activeMeasure &&
    input.before.editScope === input.after.editScope
  );
}
