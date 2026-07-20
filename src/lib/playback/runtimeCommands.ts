/**
 * Phase 6.2 — Runtime playback command boundary.
 *
 * Separate from canonical EditTransaction / EditRevision / score history.
 * These commands mutate TransportSession only — never OrchestralScoreDocument.
 */

import type { MeasureId } from "@/types/orchestralScore";
import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import type { TimelineDurationTopology } from "@/lib/structuralEditing/timelineTypes";
import type { MonotonicPlaybackClock } from "./clock";
import type { PlaybackTempoMap } from "./tempoMapTypes";
import type {
  PlaybackControlEvent,
  PlaybackLoopRange,
  ResolvedPlaybackRange,
} from "./types";
import type { PlaybackDiagnostic } from "./diagnostics";
import {
  applyTransportAction,
  createTransportSession,
  type TransportAction,
  type TransportSession,
} from "./transportStateMachine";
import { resolveControlStateAtOffset } from "./controlStateAtPosition";
import { offsetFromGlobalPosition } from "./timeConversion";

export const PLAYBACK_RUNTIME_COMMAND_TYPES = Object.freeze([
  "PLAYBACK_PLAY",
  "PLAYBACK_PAUSE",
  "PLAYBACK_STOP",
  "PLAYBACK_SEEK",
  "PLAYBACK_SET_LOOP",
  "PLAYBACK_CLEAR_LOOP",
  "PLAYBACK_SET_RATE",
] as const);

export type PlaybackRuntimeCommandType =
  (typeof PLAYBACK_RUNTIME_COMMAND_TYPES)[number];

export type PlaybackRuntimeCommand =
  | { type: "PLAYBACK_PLAY" }
  | { type: "PLAYBACK_PAUSE" }
  | { type: "PLAYBACK_STOP" }
  | {
      type: "PLAYBACK_SEEK";
      position: GlobalRationalPosition;
    }
  | { type: "PLAYBACK_SET_LOOP"; loop: PlaybackLoopRange }
  | { type: "PLAYBACK_CLEAR_LOOP" }
  | { type: "PLAYBACK_SET_RATE"; rate: number };

export type PlaybackRuntimeCommandContext = {
  clock: MonotonicPlaybackClock;
  tempoMap: PlaybackTempoMap;
  topology: TimelineDurationTopology;
  range?: ResolvedPlaybackRange;
  measureOrder?: readonly MeasureId[];
  controlEvents?: readonly PlaybackControlEvent[];
};

export type PlaybackRuntimeCommandResult = {
  session: TransportSession;
  diagnostics: readonly PlaybackDiagnostic[];
};

function runtimeCommandToTransportAction(
  command: PlaybackRuntimeCommand
): TransportAction {
  switch (command.type) {
    case "PLAYBACK_PLAY":
      return { type: "PLAY" };
    case "PLAYBACK_PAUSE":
      return { type: "PAUSE" };
    case "PLAYBACK_STOP":
      return { type: "STOP" };
    case "PLAYBACK_SEEK":
      return { type: "SEEK", position: command.position };
    case "PLAYBACK_SET_LOOP":
      return { type: "SET_LOOP", loop: command.loop };
    case "PLAYBACK_CLEAR_LOOP":
      return { type: "SET_LOOP", loop: undefined };
    case "PLAYBACK_SET_RATE":
      return { type: "SET_PLAYBACK_RATE", rate: command.rate };
    default: {
      const _exhaustive: never = command;
      return _exhaustive;
    }
  }
}

export function isPlaybackRuntimeCommandType(
  value: string
): value is PlaybackRuntimeCommandType {
  return (PLAYBACK_RUNTIME_COMMAND_TYPES as readonly string[]).includes(value);
}

/** Runtime commands are intentionally excluded from all edit mutation allowlists. */
export function playbackRuntimeCommandExcludedFromEditAllowlist(
  editAllowlist: readonly string[]
): boolean {
  for (const cmd of PLAYBACK_RUNTIME_COMMAND_TYPES) {
    if (editAllowlist.includes(cmd)) {
      return false;
    }
  }
  return true;
}

export function dispatchPlaybackRuntimeCommand(
  session: TransportSession,
  command: PlaybackRuntimeCommand,
  context: PlaybackRuntimeCommandContext
): PlaybackRuntimeCommandResult {
  const action = runtimeCommandToTransportAction(command);
  const result = applyTransportAction(session, action, {
    clock: context.clock,
    tempoMap: context.tempoMap,
    topology: context.topology,
    range: context.range,
    measureOrder: context.measureOrder,
    controlEvents: context.controlEvents,
  });

  return {
    session: result.session,
    diagnostics: result.diagnostics,
  };
}

export function createPlaybackRuntimeSession(
  input?: Parameters<typeof createTransportSession>[0]
): TransportSession {
  return createTransportSession(input);
}

/** Test helper — runtime dispatch never returns edit revision fields. */
export function runtimeCommandResultIsSessionOnly(
  result: PlaybackRuntimeCommandResult
): boolean {
  const keys = Object.keys(result.session as object);
  return !keys.some((k) =>
    ["editRevision", "history", "changeSet", "transaction"].includes(k)
  );
}

export function resolveSeekControlState(
  session: TransportSession
): TransportSession["controlState"] {
  return session.controlState;
}

export function controlStateOffsetFromSession(
  session: TransportSession,
  topology: TimelineDurationTopology
): ReturnType<typeof resolveControlStateAtOffset> | null {
  const offset = offsetFromGlobalPosition(session.transport.position, topology);
  if (!offset || !session.controlState) {
    return session.controlState ?? null;
  }
  void offset;
  return session.controlState;
}
