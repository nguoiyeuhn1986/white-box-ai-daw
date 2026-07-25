/**
 * Phase 11.2 — Rehearsal transport epoch pins and monotonic clock boundary.
 */

import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import {
  asRehearsalEpochId,
  type RehearsalLoopRange,
  type RehearsalTransportState,
} from "@/lib/collaboration/rehearsal";

export interface CollaborationMonotonicClock {
  nowMs(): number;
}

export class FakeCollaborationMonotonicClock implements CollaborationMonotonicClock {
  private currentMs = 0;

  nowMs(): number {
    return this.currentMs;
  }

  setMs(value: number): void {
    if (!Number.isFinite(value) || value < 0) {
      throw new TypeError("monotonic clock value must be a finite non-negative number");
    }
    this.currentMs = value;
  }

  advanceMs(deltaMs: number): void {
    if (!Number.isFinite(deltaMs) || deltaMs < 0) {
      throw new TypeError("monotonic clock advance must be a finite non-negative number");
    }
    this.currentMs += deltaMs;
  }
}

export function createFakeCollaborationMonotonicClock(
  initialMs = 0
): FakeCollaborationMonotonicClock {
  const clock = new FakeCollaborationMonotonicClock();
  clock.setMs(initialMs);
  return clock;
}

export type RehearsalEpochPins = Readonly<{
  sourceRevision: number;
  scoreFingerprint: string;
  playbackProjectionFingerprint: string;
  tempoMapFingerprint: string;
}>;

export type RehearsalPositionDomain = "countIn" | "score";

export type RehearsalTransportEpoch = Readonly<{
  epochId: ReturnType<typeof asRehearsalEpochId>;
  generation: number;
  schedulingGeneration: number;
  loopEpoch: number;
  pins: RehearsalEpochPins;
  monotonicAnchorMs: number;
  anchorScoreSeconds: number;
  musicalPosition: GlobalRationalPosition;
  playbackRateMultiplier: number;
  transportState: RehearsalTransportState;
  positionDomain: RehearsalPositionDomain;
  loopRange?: RehearsalLoopRange;
  countInMeasures?: number;
  auditAtUnixMs: number;
}>;

const FINGERPRINT_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

function freeze<T extends object>(value: T): Readonly<T> {
  return Object.freeze(value);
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

export function validateRehearsalEpochPins(
  pins: RehearsalEpochPins
): RehearsalEpochPins {
  assertNonNegativeSafeInteger(pins.sourceRevision, "sourceRevision");
  assertFingerprint(pins.scoreFingerprint, "scoreFingerprint");
  assertFingerprint(
    pins.playbackProjectionFingerprint,
    "playbackProjectionFingerprint"
  );
  assertFingerprint(pins.tempoMapFingerprint, "tempoMapFingerprint");
  return freeze({ ...pins });
}

export function rehearsalEpochPinsEqual(
  left: RehearsalEpochPins,
  right: RehearsalEpochPins
): boolean {
  return (
    left.sourceRevision === right.sourceRevision &&
    left.scoreFingerprint === right.scoreFingerprint &&
    left.playbackProjectionFingerprint === right.playbackProjectionFingerprint &&
    left.tempoMapFingerprint === right.tempoMapFingerprint
  );
}

export function nextRehearsalTransportGeneration(current: number): number {
  assertPositiveSafeInteger(current, "generation");
  const next = current + 1;
  if (!Number.isSafeInteger(next)) {
    throw new RangeError("rehearsal transport generation overflow");
  }
  return next;
}

export function nextRehearsalSchedulingGeneration(current: number): number {
  assertNonNegativeSafeInteger(current, "schedulingGeneration");
  const next = current + 1;
  if (!Number.isSafeInteger(next)) {
    throw new RangeError("rehearsal scheduling generation overflow");
  }
  return next;
}

export function createRehearsalTransportEpoch(input: {
  epochId: string;
  generation: number;
  schedulingGeneration?: number;
  loopEpoch?: number;
  pins: RehearsalEpochPins;
  monotonicAnchorMs: number;
  anchorScoreSeconds: number;
  musicalPosition: GlobalRationalPosition;
  playbackRateMultiplier: number;
  transportState: RehearsalTransportState;
  positionDomain?: RehearsalPositionDomain;
  loopRange?: RehearsalLoopRange;
  countInMeasures?: number;
  auditAtUnixMs: number;
}): RehearsalTransportEpoch {
  assertPositiveSafeInteger(input.generation, "generation");
  assertNonNegativeSafeInteger(
    input.schedulingGeneration ?? 0,
    "schedulingGeneration"
  );
  assertNonNegativeSafeInteger(input.loopEpoch ?? 0, "loopEpoch");
  if (!Number.isFinite(input.monotonicAnchorMs) || input.monotonicAnchorMs < 0) {
    throw new TypeError("monotonicAnchorMs must be finite and non-negative");
  }
  if (!Number.isFinite(input.anchorScoreSeconds)) {
    throw new TypeError("anchorScoreSeconds must be finite");
  }
  if (!Number.isFinite(input.auditAtUnixMs) || input.auditAtUnixMs < 0) {
    throw new TypeError("auditAtUnixMs must be a finite non-negative number");
  }
  if (!Number.isFinite(input.playbackRateMultiplier)) {
    throw new TypeError("playbackRateMultiplier must be finite");
  }

  return freeze({
    epochId: asRehearsalEpochId(input.epochId),
    generation: input.generation,
    schedulingGeneration: input.schedulingGeneration ?? 0,
    loopEpoch: input.loopEpoch ?? 0,
    pins: validateRehearsalEpochPins(input.pins),
    monotonicAnchorMs: input.monotonicAnchorMs,
    anchorScoreSeconds: input.anchorScoreSeconds,
    musicalPosition: freeze({
      measureId: input.musicalPosition.measureId,
      position: freeze({ ...input.musicalPosition.position }),
    }),
    playbackRateMultiplier: input.playbackRateMultiplier,
    transportState: input.transportState,
    positionDomain: input.positionDomain ?? "score",
    ...(input.loopRange ? { loopRange: input.loopRange } : {}),
    ...(input.countInMeasures !== undefined ? { countInMeasures: input.countInMeasures } : {}),
    auditAtUnixMs: input.auditAtUnixMs,
  });
}
