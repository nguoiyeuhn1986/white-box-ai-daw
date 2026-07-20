/**
 * Phase 6.1 — Playback source fingerprint (deterministic scope identity).
 */

import type { PlaybackRange, PlaybackProjectionRequest } from "./types";
import {
  serializeGlobalPosition,
  stableFingerprint,
} from "./serialize";

export function computePlaybackSourceFingerprint(input: {
  documentId: string;
  scoreRevision: number;
  range: PlaybackRange;
  instrumentIds?: readonly string[];
  playbackConfigurationId: string;
}): string {
  const parts: string[] = [
    input.documentId,
    String(input.scoreRevision),
    input.playbackConfigurationId,
    input.range.type,
  ];

  if (input.range.type === "measureRange") {
    parts.push(
      String(input.range.startMeasureId),
      String(input.range.endMeasureId)
    );
  } else if (input.range.type === "musicalRange") {
    parts.push(
      serializeGlobalPosition(input.range.start),
      serializeGlobalPosition(input.range.end)
    );
  }

  if (input.instrumentIds?.length) {
    parts.push(...[...input.instrumentIds.map(String)].sort());
  }

  return stableFingerprint(parts);
}

export function fingerprintMatchesRequest(
  fingerprint: string,
  request: PlaybackProjectionRequest
): boolean {
  return (
    fingerprint ===
    computePlaybackSourceFingerprint({
      documentId: request.documentId,
      scoreRevision: request.scoreRevision,
      range: request.range,
      instrumentIds: request.instrumentIds?.map(String),
      playbackConfigurationId: String(request.playbackConfigurationId),
    })
  );
}
