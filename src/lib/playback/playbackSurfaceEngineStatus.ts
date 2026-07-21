/**
 * Phase 6.9 — Typed playback engine status for the surface layer.
 */

import type { PlaybackDiagnostic } from "./diagnostics";
import type { PlaybackAudioBackend } from "./playbackBackendTypes";
import type { TransportSession } from "./transportStateMachine";
import type { PlaybackSurfaceEngineStatus } from "./playbackSurfaceTypes";

export type ResolvePlaybackSurfaceEngineStatusInput = {
  readonly configured: boolean;
  readonly backendPrepared: boolean;
  readonly backendDescriptor: string;
  readonly transportSession: TransportSession;
  readonly diagnostics: readonly PlaybackDiagnostic[];
};

export function resolvePlaybackSurfaceEngineStatus(
  input: ResolvePlaybackSurfaceEngineStatusInput
): PlaybackSurfaceEngineStatus {
  if (!input.configured) return "unconfigured";

  const hasError = input.diagnostics.some((d) => d.severity === "error");
  if (hasError || input.transportSession.transport.status === "error") {
    return "error";
  }

  if (
    input.backendDescriptor.includes("unavailable") ||
    !input.backendPrepared
  ) {
    return "unavailable";
  }

  const hasWarning = input.diagnostics.some((d) => d.severity === "warning");
  if (hasWarning) return "degraded";

  const status = input.transportSession.transport.status;
  if (status === "starting" || status === "stopping" || status === "seeking") {
    return "preparing";
  }
  if (status === "playing") return "playing";
  if (status === "paused") return "suspended";
  return "ready";
}

export function backendPreparedState(backend: PlaybackAudioBackend): boolean {
  return "prepared" in backend ? Boolean(backend.prepared) : true;
}

export function backendDescriptor(backend: PlaybackAudioBackend): string {
  if (
    "getDescriptor" in backend &&
    typeof backend.getDescriptor === "function"
  ) {
    return backend.getDescriptor();
  }
  return "mock-playback-backend";
}
