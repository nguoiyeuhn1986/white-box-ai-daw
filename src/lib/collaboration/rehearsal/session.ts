/**
 * Phase 11.1 — Immutable collaborative rehearsal session model.
 *
 * Coordinates transport intent across collaborators without mutating canonical
 * score state or entering persisted project data.
 */

import type { MeasureId } from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import { deepFreezeCanonical } from "../canonicalJson";
import type { CollaborationProjectId } from "../types";
import {
  asRehearsalEpochId,
  asRehearsalParticipantId,
  asRehearsalSessionId,
} from "./identity";
import {
  DEFAULT_REHEARSAL_RECONNECT_POLICY,
  DEFAULT_REHEARSAL_SESSION_POLICY,
  REHEARSAL_MODEL_VERSION,
  type RehearsalLoopRange,
  type RehearsalParticipantReadiness,
  type RehearsalReconnectPolicy,
  type RehearsalSessionPolicy,
  type RehearsalSessionState,
  type RehearsalTransportState,
} from "./types";

const FINGERPRINT_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

const REHEARSAL_TRANSPORT_STATES = new Set<RehearsalTransportState>([
  "idle",
  "armed",
  "countingIn",
  "playing",
  "paused",
  "stopped",
  "ended",
]);

export const REHEARSAL_RUNTIME_PERSISTENCE_FORBIDDEN_FIELDS = Object.freeze([
  "rehearsalSession",
  "rehearsalEpochId",
  "rehearsalTransportState",
  "transportGeneration",
  "serverCommandSequence",
  "playbackProjectionFingerprint",
  "tempoMapFingerprint",
  "musicalAnchor",
  "deviceLatencyMs",
]);

function assertNonNegativeUnixMs(value: number, label: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new TypeError(`${label} must be a finite non-negative number`);
  }
}

function assertNonNegativeSafeInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(`${label} must be a non-negative safe integer`);
  }
}

function assertPositiveSafeInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new TypeError(`${label} must be a positive safe integer`);
  }
}

function assertFingerprint(value: string, label: string): void {
  if (!FINGERPRINT_PATTERN.test(value)) {
    throw new TypeError(`${label} must be a bounded fingerprint string`);
  }
}

function normalizeRational(value: Rational): Rational {
  if (
    !Number.isSafeInteger(value.numerator) ||
    !Number.isSafeInteger(value.denominator) ||
    value.denominator <= 0
  ) {
    throw new TypeError("Musical anchor rational must use safe integer terms");
  }
  if (value.numerator < 0) {
    throw new TypeError("Musical anchor offset must be non-negative");
  }
  return Object.freeze({
    numerator: value.numerator,
    denominator: value.denominator,
  });
}

export function validateRehearsalMusicalAnchor(
  anchor: GlobalRationalPosition
): GlobalRationalPosition {
  if (!anchor.measureId || typeof anchor.measureId !== "string") {
    throw new TypeError("Musical anchor requires a measure id");
  }
  return Object.freeze({
    measureId: anchor.measureId as MeasureId,
    position: normalizeRational(anchor.position),
  });
}

function compareRehearsalAnchors(
  left: GlobalRationalPosition,
  right: GlobalRationalPosition
): number {
  const measureCmp = String(left.measureId).localeCompare(
    String(right.measureId)
  );
  if (measureCmp !== 0) return measureCmp;
  const a = left.position;
  const b = right.position;
  return a.numerator * b.denominator - b.numerator * a.denominator;
}

export function validateRehearsalLoopRange(
  loop: RehearsalLoopRange
): RehearsalLoopRange {
  const start = validateRehearsalMusicalAnchor(loop.start);
  const end = validateRehearsalMusicalAnchor(loop.end);
  if (compareRehearsalAnchors(start, end) >= 0) {
    throw new TypeError("Rehearsal loop start must be before loop end");
  }
  return Object.freeze({ start, end });
}

export function validateRehearsalReconnectPolicy(
  policy: RehearsalReconnectPolicy
): RehearsalReconnectPolicy {
  assertNonNegativeSafeInteger(policy.maxAttempts, "maxAttempts");
  assertNonNegativeUnixMs(policy.initialBackoffMs, "initialBackoffMs");
  assertNonNegativeUnixMs(policy.maxBackoffMs, "maxBackoffMs");
  if (policy.maxBackoffMs < policy.initialBackoffMs) {
    throw new TypeError("maxBackoffMs must be greater than or equal to initialBackoffMs");
  }
  if (!Number.isFinite(policy.jitterRatio) || policy.jitterRatio < 0 || policy.jitterRatio > 1) {
    throw new TypeError("jitterRatio must be a finite number between 0 and 1");
  }
  return Object.freeze({ ...policy });
}

export function normalizeRehearsalParticipantReadiness(
  participant: RehearsalParticipantReadiness,
  policy: RehearsalSessionPolicy = DEFAULT_REHEARSAL_SESSION_POLICY
): RehearsalParticipantReadiness {
  assertNonNegativeUnixMs(
    participant.reportedAtUnixMs,
    "participant.reportedAtUnixMs"
  );
  const normalized: RehearsalParticipantReadiness = {
    participantId: asRehearsalParticipantId(String(participant.participantId)),
    ready: participant.ready,
    reportedAtUnixMs: participant.reportedAtUnixMs,
  };
  if (participant.deviceLatencyMs !== undefined) {
    assertNonNegativeUnixMs(
      participant.deviceLatencyMs,
      "participant.deviceLatencyMs"
    );
    if (participant.deviceLatencyMs > policy.maxDeviceLatencyMs) {
      throw new TypeError("participant.deviceLatencyMs exceeds rehearsal bound");
    }
    return deepFreezeCanonical({
      ...normalized,
      deviceLatencyMs: participant.deviceLatencyMs,
    });
  }
  return deepFreezeCanonical(normalized);
}

function validatePlaybackRateMultiplier(
  rate: number,
  policy: RehearsalSessionPolicy
): number {
  if (!Number.isFinite(rate)) {
    throw new TypeError("playbackRateMultiplier must be finite");
  }
  if (rate < policy.playbackRateMin || rate > policy.playbackRateMax) {
    throw new TypeError(
      `playbackRateMultiplier must be within ${String(policy.playbackRateMin)}…${String(policy.playbackRateMax)}`
    );
  }
  return rate;
}

export type CreateRehearsalSessionInput = Readonly<{
  sessionId: string;
  epochId: string;
  projectId: CollaborationProjectId;
  transportState?: RehearsalTransportState;
  pinnedSourceRevision: number;
  scoreFingerprint: string;
  playbackProjectionFingerprint: string;
  tempoMapFingerprint: string;
  serverCommandSequence?: number;
  transportGeneration?: number;
  musicalAnchor: GlobalRationalPosition;
  playbackRateMultiplier?: number;
  loopRange?: RehearsalLoopRange;
  countInMeasures?: number;
  reconnectPolicy?: RehearsalReconnectPolicy;
  participants?: readonly RehearsalParticipantReadiness[];
  updatedAtUnixMs: number;
  policy?: RehearsalSessionPolicy;
}>;

export function createRehearsalSession(
  input: CreateRehearsalSessionInput
): RehearsalSessionState {
  const policy = input.policy ?? DEFAULT_REHEARSAL_SESSION_POLICY;
  const transportState = input.transportState ?? "idle";
  if (!REHEARSAL_TRANSPORT_STATES.has(transportState)) {
    throw new TypeError("transportState is invalid");
  }
  assertNonNegativeSafeInteger(
    input.pinnedSourceRevision,
    "pinnedSourceRevision"
  );
  assertFingerprint(input.scoreFingerprint, "scoreFingerprint");
  assertFingerprint(
    input.playbackProjectionFingerprint,
    "playbackProjectionFingerprint"
  );
  assertFingerprint(input.tempoMapFingerprint, "tempoMapFingerprint");
  assertNonNegativeSafeInteger(
    input.serverCommandSequence ?? 0,
    "serverCommandSequence"
  );
  assertPositiveSafeInteger(
    input.transportGeneration ?? 1,
    "transportGeneration"
  );
  assertNonNegativeUnixMs(input.updatedAtUnixMs, "updatedAtUnixMs");

  const participants = (input.participants ?? []).map((participant) =>
    normalizeRehearsalParticipantReadiness(participant, policy)
  );
  if (participants.length > policy.maxParticipants) {
    throw new TypeError("participant count exceeds rehearsal policy");
  }

  let countInMeasures: number | undefined;
  if (input.countInMeasures !== undefined) {
    assertNonNegativeSafeInteger(input.countInMeasures, "countInMeasures");
    if (input.countInMeasures > policy.maxCountInMeasures) {
      throw new TypeError("countInMeasures exceeds rehearsal policy");
    }
    countInMeasures = input.countInMeasures;
  }

  const session: RehearsalSessionState = {
    modelVersion: REHEARSAL_MODEL_VERSION,
    sessionId: asRehearsalSessionId(input.sessionId),
    epochId: asRehearsalEpochId(input.epochId),
    projectId: input.projectId,
    transportState,
    pinnedSourceRevision: input.pinnedSourceRevision,
    scoreFingerprint: input.scoreFingerprint,
    playbackProjectionFingerprint: input.playbackProjectionFingerprint,
    tempoMapFingerprint: input.tempoMapFingerprint,
    serverCommandSequence: input.serverCommandSequence ?? 0,
    transportGeneration: input.transportGeneration ?? 1,
    musicalAnchor: validateRehearsalMusicalAnchor(input.musicalAnchor),
    playbackRateMultiplier: validatePlaybackRateMultiplier(
      input.playbackRateMultiplier ?? 1,
      policy
    ),
    reconnectPolicy: validateRehearsalReconnectPolicy(
      input.reconnectPolicy ?? DEFAULT_REHEARSAL_RECONNECT_POLICY
    ),
    participants: Object.freeze(participants),
    updatedAtUnixMs: input.updatedAtUnixMs,
    ...(input.loopRange
      ? { loopRange: validateRehearsalLoopRange(input.loopRange) }
      : {}),
    ...(countInMeasures !== undefined ? { countInMeasures } : {}),
  };

  return deepFreezeCanonical(session);
}

export function validateRehearsalSession(
  session: RehearsalSessionState,
  policy: RehearsalSessionPolicy = DEFAULT_REHEARSAL_SESSION_POLICY
): RehearsalSessionState {
  return createRehearsalSession({
    sessionId: String(session.sessionId),
    epochId: String(session.epochId),
    projectId: session.projectId,
    transportState: session.transportState,
    pinnedSourceRevision: session.pinnedSourceRevision,
    scoreFingerprint: session.scoreFingerprint,
    playbackProjectionFingerprint: session.playbackProjectionFingerprint,
    tempoMapFingerprint: session.tempoMapFingerprint,
    serverCommandSequence: session.serverCommandSequence,
    transportGeneration: session.transportGeneration,
    musicalAnchor: session.musicalAnchor,
    playbackRateMultiplier: session.playbackRateMultiplier,
    loopRange: session.loopRange,
    countInMeasures: session.countInMeasures,
    reconnectPolicy: session.reconnectPolicy,
    participants: session.participants,
    updatedAtUnixMs: session.updatedAtUnixMs,
    policy,
  });
}
