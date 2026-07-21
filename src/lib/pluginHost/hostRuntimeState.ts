/**
 * Phase 6.7 — Plugin host runtime availability and restart tracking.
 */

import type { PluginInstanceId } from "./identity";

export type PluginHostRuntimeState = {
  readonly available: boolean;
  readonly restartAttempts: number;
  readonly lastCrashAtMs?: number;
  readonly affectedInstanceIds: readonly PluginInstanceId[];
  readonly preservedPlaybackConfiguration: unknown;
  readonly pendingCancelAfterSeconds: readonly number[];
};

export function createPluginHostRuntimeState(input?: {
  preservedPlaybackConfiguration?: unknown;
}): PluginHostRuntimeState {
  return Object.freeze({
    available: true,
    restartAttempts: 0,
    affectedInstanceIds: Object.freeze([]),
    preservedPlaybackConfiguration: input?.preservedPlaybackConfiguration ?? null,
    pendingCancelAfterSeconds: Object.freeze([]),
  });
}

export function markPluginHostUnavailable(
  state: PluginHostRuntimeState,
  input: {
    affectedInstanceIds: readonly PluginInstanceId[];
    nowMs?: number;
    playbackConfiguration?: unknown;
  }
): PluginHostRuntimeState {
  return Object.freeze({
    ...state,
    available: false,
    lastCrashAtMs: input.nowMs ?? Date.now(),
    affectedInstanceIds: Object.freeze([...input.affectedInstanceIds]),
    preservedPlaybackConfiguration:
      input.playbackConfiguration ?? state.preservedPlaybackConfiguration,
  });
}

export function recordHostRestartAttempt(
  state: PluginHostRuntimeState
): PluginHostRuntimeState {
  return Object.freeze({
    ...state,
    restartAttempts: state.restartAttempts + 1,
    available: true,
    affectedInstanceIds: Object.freeze([]),
    pendingCancelAfterSeconds: Object.freeze([]),
  });
}

export function queueCancelAfter(
  state: PluginHostRuntimeState,
  timeSeconds: number
): PluginHostRuntimeState {
  return Object.freeze({
    ...state,
    pendingCancelAfterSeconds: Object.freeze([
      ...state.pendingCancelAfterSeconds,
      timeSeconds,
    ]),
  });
}
