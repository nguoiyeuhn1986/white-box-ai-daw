/**
 * Phase 11.1 — Canonical collaborative rehearsal model.
 *
 * Runtime-only coordination metadata. Never mutates canonical score state and
 * must not be written into persisted project files.
 */

import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import type { CollaborationProjectId } from "../types";

export type RehearsalSessionId = string & {
  readonly __brand: "RehearsalSessionId";
};
export type RehearsalEpochId = string & {
  readonly __brand: "RehearsalEpochId";
};
export type RehearsalCommandId = string & {
  readonly __brand: "RehearsalCommandId";
};
export type RehearsalParticipantId = string & {
  readonly __brand: "RehearsalParticipantId";
};

export const REHEARSAL_MODEL_VERSION = 1 as const;

export type RehearsalTransportState =
  | "idle"
  | "armed"
  | "countingIn"
  | "playing"
  | "paused"
  | "stopped"
  | "ended";

export type RehearsalLoopRange = Readonly<{
  start: GlobalRationalPosition;
  end: GlobalRationalPosition;
}>;

export type RehearsalReconnectPolicy = Readonly<{
  maxAttempts: number;
  initialBackoffMs: number;
  maxBackoffMs: number;
  jitterRatio: number;
}>;

export type RehearsalParticipantReadiness = Readonly<{
  participantId: RehearsalParticipantId;
  ready: boolean;
  reportedAtUnixMs: number;
  deviceLatencyMs?: number;
}>;

export type RehearsalSessionState = Readonly<{
  modelVersion: typeof REHEARSAL_MODEL_VERSION;
  sessionId: RehearsalSessionId;
  epochId: RehearsalEpochId;
  projectId: CollaborationProjectId;
  transportState: RehearsalTransportState;
  pinnedSourceRevision: number;
  scoreFingerprint: string;
  playbackProjectionFingerprint: string;
  tempoMapFingerprint: string;
  serverCommandSequence: number;
  transportGeneration: number;
  musicalAnchor: GlobalRationalPosition;
  playbackRateMultiplier: number;
  loopRange?: RehearsalLoopRange;
  countInMeasures?: number;
  reconnectPolicy: RehearsalReconnectPolicy;
  participants: readonly RehearsalParticipantReadiness[];
  updatedAtUnixMs: number;
}>;

export type RehearsalSessionPolicy = Readonly<{
  maxParticipants: number;
  maxCountInMeasures: number;
  maxDeviceLatencyMs: number;
  playbackRateMin: number;
  playbackRateMax: number;
}>;

export const DEFAULT_REHEARSAL_SESSION_POLICY: RehearsalSessionPolicy =
  Object.freeze({
    maxParticipants: 64,
    maxCountInMeasures: 8,
    maxDeviceLatencyMs: 30_000,
    playbackRateMin: 0.25,
    playbackRateMax: 4,
  });

export const DEFAULT_REHEARSAL_RECONNECT_POLICY: RehearsalReconnectPolicy =
  Object.freeze({
    maxAttempts: 8,
    initialBackoffMs: 250,
    maxBackoffMs: 8_000,
    jitterRatio: 0.2,
  });
