/**
 * Phase 6.3 — Branded interpretation IDs.
 */

import { stableFingerprint } from "./serialize";

export type PlaybackInterpretationProfileId = string & {
  readonly __brand: "PlaybackInterpretationProfileId";
};

export type PlaybackInterpretationId = string & {
  readonly __brand: "PlaybackInterpretationId";
};

export function asPlaybackInterpretationProfileId(
  value: string
): PlaybackInterpretationProfileId {
  return value as PlaybackInterpretationProfileId;
}

export function asPlaybackInterpretationId(
  value: string
): PlaybackInterpretationId {
  return value as PlaybackInterpretationId;
}

export function derivedPlaybackInterpretationId(
  projectionId: string,
  profileId: string,
  sourceFingerprint: string
): PlaybackInterpretationId {
  const fp = stableFingerprint([
    String(projectionId),
    String(profileId),
    sourceFingerprint,
  ]);
  return asPlaybackInterpretationId(`pb-int-${fp.slice(0, 24)}`);
}
