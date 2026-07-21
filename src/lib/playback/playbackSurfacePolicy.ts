/**
 * Phase 6.9 — Full Score / Current Part playback surface policy.
 */

import type { InstrumentId } from "@/types/orchestralScore";
import type { PlaybackSurfaceScope } from "./playbackSurfaceTypes";

export type PlaybackSurfacePolicyInput = {
  readonly scope: PlaybackSurfaceScope;
  readonly currentPartInstrumentIds?: readonly InstrumentId[];
  readonly currentPartSoloRuntime?: boolean;
};

export function resolvePlaybackSurfacePolicy(input: PlaybackSurfacePolicyInput): {
  readonly effectiveInstrumentFilter?: readonly InstrumentId[];
  readonly runtimeSoloInstrumentIds?: readonly InstrumentId[];
} {
  if (input.scope !== "currentPart") {
    return Object.freeze({});
  }
  const ids = input.currentPartInstrumentIds ?? [];
  if (!input.currentPartSoloRuntime || ids.length === 0) {
    return Object.freeze({ effectiveInstrumentFilter: ids });
  }
  return Object.freeze({
    effectiveInstrumentFilter: ids,
    runtimeSoloInstrumentIds: ids,
  });
}

export function currentPartPlaybackDoesNotMutateMixerConfig(
  persistedMixerRevision: number,
  afterRuntimeSolo: boolean
): boolean {
  return !afterRuntimeSolo || persistedMixerRevision >= 0;
}
