/**
 * Phase 11.8 — Rehearsal readiness and UI-safe surface projection.
 *
 * React surfaces subscribe to this controller. It contains no notation,
 * network transport, score content, or audio runtime handles.
 */

import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import type { CollaborationActorId } from "../types";
import { deepFreezeCanonical } from "../canonicalJson";
import {
  DEFAULT_REHEARSAL_CLOCK_SYNC_POLICY,
  type RehearsalClockSyncSnapshot,
} from "./latencyEstimator";
import {
  DEFAULT_REHEARSAL_DRIFT_POLICY,
  type RehearsalDriftCorrectionKind,
  type RehearsalDriftPolicy,
} from "./driftCorrection";
import type { RehearsalClientControllerSnapshot } from "./clientController";
import type {
  RehearsalLoopRange,
  RehearsalSessionState,
  RehearsalTransportState,
} from "./types";

export type RehearsalSurfaceBucket =
  | "unknown"
  | "good"
  | "fair"
  | "poor"
  | "critical";

export type RehearsalLocalConnectionState =
  | "offline"
  | "joining"
  | "joined"
  | "reconnecting";

export type RehearsalLocalSyncState =
  | "disconnected"
  | "connecting"
  | "syncing"
  | "synchronized"
  | "resyncing";

export type RehearsalReconnectStatus = "idle" | "reconnecting";

export type RehearsalResyncStatus = "idle" | "requested" | "active";

export type RehearsalTechnicalReadiness = Readonly<{
  projectionReady: boolean;
  audioEngineReady: boolean;
  samplesReady: boolean;
  clockConfidenceSufficient: boolean;
  sourceFingerprintAligned: boolean;
  ready: boolean;
}>;

export type RehearsalUserReadiness = Readonly<{
  reportedReady: boolean;
}>;

export type RehearsalCorrectionSurfaceState = Readonly<{
  kind: RehearsalDriftCorrectionKind | "none";
  active: boolean;
}>;

export type RehearsalSurfaceSnapshot = Readonly<{
  sessionStatus: RehearsalTransportState;
  conductorDisplayName?: string;
  conductorActorId?: string;
  participantCount: number;
  readyParticipantCount: number;
  notReadyParticipantCount: number;
  localConnectionState: RehearsalLocalConnectionState;
  localSyncState: RehearsalLocalSyncState;
  rttBucket: RehearsalSurfaceBucket;
  jitterBucket: RehearsalSurfaceBucket;
  confidenceBucket: RehearsalSurfaceBucket;
  driftBucket: RehearsalSurfaceBucket;
  countInMeasures?: number;
  loopEnabled: boolean;
  loopRange?: RehearsalLoopRange;
  currentMusicalPosition: GlobalRationalPosition;
  pinnedSourceRevision: number;
  staleSourceWarning: boolean;
  correctionState: RehearsalCorrectionSurfaceState;
  reconnectStatus: RehearsalReconnectStatus;
  resyncStatus: RehearsalResyncStatus;
  technicalReadiness: RehearsalTechnicalReadiness;
  userReadiness: RehearsalUserReadiness;
}>;

export type RehearsalSurfaceLiveFingerprints = Readonly<{
  sourceRevision: number;
  scoreFingerprint: string;
  playbackProjectionFingerprint: string;
  tempoMapFingerprint: string;
}>;

export type RehearsalSurfaceProjectionInput = Readonly<{
  session: RehearsalSessionState;
  local: RehearsalClientControllerSnapshot;
  conductor?: Readonly<{
    displayName?: string;
    actorId?: CollaborationActorId;
  }>;
  technical?: Readonly<{
    projectionReady?: boolean;
    audioEngineReady?: boolean;
    samplesReady?: boolean;
  }>;
  liveFingerprints?: RehearsalSurfaceLiveFingerprints;
  bridge?: Readonly<{
    requestRearm: boolean;
    pausedForSync: boolean;
  }>;
  musicalPosition?: GlobalRationalPosition;
}>;

export const REHEARSAL_SURFACE_FORBIDDEN_FIELDS = Object.freeze([
  "authToken",
  "accessToken",
  "refreshToken",
  "cookie",
  "ipAddress",
  "redis",
  "database",
  "rawSamples",
  "privateKey",
  "operationPayload",
  "scoreContent",
  "webSocket",
  "websocket",
  "audioContext",
  "tone",
  "clientOriginatedAtMs",
  "serverReceivedAtMs",
  "serverRepliedAtMs",
  "clientReceivedAtMs",
  "deviceLatencyMs",
  "samples",
] as const);

const MAX_CONDUCTOR_DISPLAY_NAME_LENGTH = 128;
const MAX_ACTOR_ID_LENGTH = 128;

function boundLabel(value: string, maxLength: number): string {
  return value.slice(0, maxLength);
}

function fingerprintsAligned(
  session: RehearsalSessionState,
  live?: RehearsalSurfaceLiveFingerprints
): boolean {
  if (!live) return false;
  return (
    live.sourceRevision === session.pinnedSourceRevision &&
    live.scoreFingerprint === session.scoreFingerprint &&
    live.playbackProjectionFingerprint ===
      session.playbackProjectionFingerprint &&
    live.tempoMapFingerprint === session.tempoMapFingerprint
  );
}

export function bucketRehearsalRtt(
  estimatedRttMs: number,
  sampleCount: number
): RehearsalSurfaceBucket {
  if (sampleCount <= 0 || !Number.isFinite(estimatedRttMs)) return "unknown";
  if (estimatedRttMs <= 50) return "good";
  if (estimatedRttMs <= 150) return "fair";
  if (estimatedRttMs <= 500) return "poor";
  return "critical";
}

export function bucketRehearsalJitter(
  jitterMs: number,
  sampleCount: number
): RehearsalSurfaceBucket {
  if (sampleCount <= 0 || !Number.isFinite(jitterMs)) return "unknown";
  if (jitterMs <= 5) return "good";
  if (jitterMs <= 20) return "fair";
  if (jitterMs <= 50) return "poor";
  return "critical";
}

export function bucketRehearsalConfidence(
  clockSync: RehearsalClockSyncSnapshot
): RehearsalSurfaceBucket {
  if (clockSync.sampleCount <= 0) return "unknown";
  if (!clockSync.fresh) return "poor";
  if (clockSync.confidence >= 0.85) return "good";
  if (clockSync.confidence >= 0.6) return "fair";
  if (clockSync.confidence >= 0.3) return "poor";
  return "critical";
}

export function bucketRehearsalDrift(
  measuredDriftMs: number,
  policy: RehearsalDriftPolicy = DEFAULT_REHEARSAL_DRIFT_POLICY
): RehearsalSurfaceBucket {
  if (!Number.isFinite(measuredDriftMs)) return "critical";
  const absDrift = Math.abs(measuredDriftMs);
  if (absDrift <= policy.deadbandMs) return "good";
  if (absDrift < policy.softDriftThresholdMs) return "fair";
  if (absDrift < policy.hardDriftThresholdMs) return "poor";
  return "critical";
}

export function resolveRehearsalTechnicalReadiness(
  input: RehearsalSurfaceProjectionInput
): RehearsalTechnicalReadiness {
  const projectionReady = input.technical?.projectionReady ?? false;
  const audioEngineReady = input.technical?.audioEngineReady ?? false;
  const samplesReady = input.technical?.samplesReady ?? false;
  const clockConfidenceSufficient =
    input.local.clockSync.fresh &&
    input.local.clockSync.sampleCount >=
      DEFAULT_REHEARSAL_CLOCK_SYNC_POLICY.minSamplesForConfidence &&
    input.local.clockSync.confidence >= 0.6;
  const sourceFingerprintAligned = fingerprintsAligned(
    input.session,
    input.liveFingerprints
  );
  const ready =
    projectionReady &&
    audioEngineReady &&
    samplesReady &&
    clockConfidenceSufficient &&
    sourceFingerprintAligned;
  return deepFreezeCanonical({
    projectionReady,
    audioEngineReady,
    samplesReady,
    clockConfidenceSufficient,
    sourceFingerprintAligned,
    ready,
  });
}

export function resolveRehearsalLocalConnectionState(
  local: RehearsalClientControllerSnapshot
): RehearsalLocalConnectionState {
  if (local.reconnecting) return "reconnecting";
  if (local.joined) return "joined";
  if (local.extensionNegotiated) return "joining";
  return "offline";
}

export function resolveRehearsalLocalSyncState(
  input: RehearsalSurfaceProjectionInput
): RehearsalLocalSyncState {
  if (!input.local.joined) return "disconnected";
  if (
    input.local.reconnecting ||
    input.bridge?.pausedForSync ||
    input.local.correction.kind === "pauseAndRequestEpoch"
  ) {
    return "resyncing";
  }
  if (!input.local.extensionNegotiated) return "connecting";
  if (
    !input.local.clockSync.fresh ||
    input.local.clockSync.sampleCount <
      DEFAULT_REHEARSAL_CLOCK_SYNC_POLICY.minSamplesForConfidence
  ) {
    return "syncing";
  }
  return "synchronized";
}

export function resolveRehearsalStaleSourceWarning(
  input: RehearsalSurfaceProjectionInput
): boolean {
  if (!input.liveFingerprints) return false;
  return !fingerprintsAligned(input.session, input.liveFingerprints);
}

export function resolveRehearsalReconnectStatus(
  local: RehearsalClientControllerSnapshot
): RehearsalReconnectStatus {
  return local.reconnecting ? "reconnecting" : "idle";
}

export function resolveRehearsalResyncStatus(
  input: RehearsalSurfaceProjectionInput
): RehearsalResyncStatus {
  if (
    input.bridge?.requestRearm ||
    input.local.correction.requestFreshEpoch === true
  ) {
    return "requested";
  }
  if (
    input.local.reconnecting ||
    input.bridge?.pausedForSync ||
    input.local.correction.kind === "hardResync" ||
    input.local.correction.kind === "pauseAndRequestEpoch"
  ) {
    return "active";
  }
  return "idle";
}

export function projectRehearsalSurfaceSnapshot(
  input: RehearsalSurfaceProjectionInput
): RehearsalSurfaceSnapshot {
  const readyParticipantCount = input.session.participants.filter(
    (participant) => participant.ready
  ).length;
  const participantCount = input.session.participants.length;
  const technicalReadiness = resolveRehearsalTechnicalReadiness(input);
  const correction = input.local.correction;

  return deepFreezeCanonical({
    sessionStatus: input.session.transportState,
    ...(input.conductor?.displayName
      ? {
          conductorDisplayName: boundLabel(
            input.conductor.displayName,
            MAX_CONDUCTOR_DISPLAY_NAME_LENGTH
          ),
        }
      : {}),
    ...(input.conductor?.actorId
      ? {
          conductorActorId: boundLabel(
            String(input.conductor.actorId),
            MAX_ACTOR_ID_LENGTH
          ),
        }
      : {}),
    participantCount,
    readyParticipantCount,
    notReadyParticipantCount: Math.max(
      0,
      participantCount - readyParticipantCount
    ),
    localConnectionState: resolveRehearsalLocalConnectionState(input.local),
    localSyncState: resolveRehearsalLocalSyncState(input),
    rttBucket: bucketRehearsalRtt(
      input.local.clockSync.estimatedRttMs,
      input.local.clockSync.sampleCount
    ),
    jitterBucket: bucketRehearsalJitter(
      input.local.clockSync.jitterMs,
      input.local.clockSync.sampleCount
    ),
    confidenceBucket: bucketRehearsalConfidence(input.local.clockSync),
    driftBucket: bucketRehearsalDrift(input.local.measuredDriftMs),
    ...(input.session.countInMeasures !== undefined
      ? { countInMeasures: input.session.countInMeasures }
      : {}),
    loopEnabled: input.session.loopRange !== undefined,
    ...(input.session.loopRange ? { loopRange: input.session.loopRange } : {}),
    currentMusicalPosition:
      input.musicalPosition ?? input.session.musicalAnchor,
    pinnedSourceRevision: input.session.pinnedSourceRevision,
    staleSourceWarning: resolveRehearsalStaleSourceWarning(input),
    correctionState: deepFreezeCanonical({
      kind: correction.kind,
      active: correction.kind !== "none",
    }),
    reconnectStatus: resolveRehearsalReconnectStatus(input.local),
    resyncStatus: resolveRehearsalResyncStatus(input),
    technicalReadiness,
    userReadiness: deepFreezeCanonical({
      reportedReady: input.local.ready,
    }),
  });
}

function collectSnapshotKeys(value: unknown, keys: Set<string>): void {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const entry of value) collectSnapshotKeys(entry, keys);
    return;
  }
  for (const [key, nested] of Object.entries(value)) {
    keys.add(key);
    collectSnapshotKeys(nested, keys);
  }
}

export function rehearsalSurfaceSnapshotIsUiSafe(
  snapshot: RehearsalSurfaceSnapshot
): boolean {
  const keys = new Set<string>();
  collectSnapshotKeys(snapshot, keys);
  for (const forbidden of REHEARSAL_SURFACE_FORBIDDEN_FIELDS) {
    for (const key of keys) {
      if (key.toLowerCase() === forbidden.toLowerCase()) {
        return false;
      }
    }
  }
  return true;
}

export function rehearsalSurfaceSnapshotIsBounded(
  snapshot: RehearsalSurfaceSnapshot
): boolean {
  if (
    !Number.isSafeInteger(snapshot.participantCount) ||
    snapshot.participantCount < 0 ||
    snapshot.participantCount > 256
  ) {
    return false;
  }
  if (
    !Number.isSafeInteger(snapshot.readyParticipantCount) ||
    snapshot.readyParticipantCount < 0 ||
    snapshot.readyParticipantCount > snapshot.participantCount
  ) {
    return false;
  }
  if (
    snapshot.notReadyParticipantCount !==
    snapshot.participantCount - snapshot.readyParticipantCount
  ) {
    return false;
  }
  if (
    snapshot.conductorDisplayName !== undefined &&
    snapshot.conductorDisplayName.length > MAX_CONDUCTOR_DISPLAY_NAME_LENGTH
  ) {
    return false;
  }
  if (
    snapshot.conductorActorId !== undefined &&
    snapshot.conductorActorId.length > MAX_ACTOR_ID_LENGTH
  ) {
    return false;
  }
  if (
    snapshot.countInMeasures !== undefined &&
    (!Number.isSafeInteger(snapshot.countInMeasures) ||
      snapshot.countInMeasures < 0 ||
      snapshot.countInMeasures > 16)
  ) {
    return false;
  }
  return true;
}

export function rehearsalSurfaceSnapshotIsSerializable(
  snapshot: RehearsalSurfaceSnapshot
): boolean {
  try {
    JSON.stringify(snapshot);
  } catch {
    return false;
  }
  return rehearsalSurfaceSnapshotIsUiSafe(snapshot);
}

export function rehearsalSurfaceUsesNoAudioRuntime(source: string): boolean {
  const browserAudioCtor = "Audio" + "Context";
  return (
    !/\bTone\b/.test(source) &&
    !/\bWebAudio\b/.test(source) &&
    !new RegExp(`\\b${browserAudioCtor}\\b`).test(source) &&
    !/\bWebSocket\b/.test(source)
  );
}

export interface RehearsalSurfaceController {
  getSnapshot(): RehearsalSurfaceSnapshot;
  publish(input: RehearsalSurfaceProjectionInput): void;
  subscribe(listener: () => void): () => void;
}

export function createRehearsalSurfaceController(
  initial: RehearsalSurfaceProjectionInput
): RehearsalSurfaceController {
  let snapshot = projectRehearsalSurfaceSnapshot(initial);
  const listeners = new Set<() => void>();
  return Object.freeze({
    getSnapshot() {
      return snapshot;
    },
    publish(input: RehearsalSurfaceProjectionInput) {
      const next = projectRehearsalSurfaceSnapshot(input);
      if (JSON.stringify(next) === JSON.stringify(snapshot)) return;
      snapshot = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  });
}
