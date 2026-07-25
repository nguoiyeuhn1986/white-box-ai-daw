/**
 * Phase 11.2 — Authoritative rehearsal musical clock.
 *
 * Server publishes epoch anchors only. Clients derive musical position locally
 * from the injected monotonic clock, tempo map, playback-rate multiplier, and
 * loop policy. Wall-clock timestamps are audit metadata only.
 */

import type { MeasureId } from "@/types/orchestralScore";
import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import type { TimelineDurationTopology } from "@/lib/structuralEditing/timelineTypes";
import {
  offsetFromGlobalPosition,
  scorePositionToSeconds,
  secondsToScorePosition,
} from "@/lib/playback/timeConversion";
import type { PlaybackTempoMap } from "@/lib/playback/tempoMapTypes";
import {
  validateRehearsalLoopRange,
  validateRehearsalMusicalAnchor,
  type RehearsalLoopRange,
} from "@/lib/collaboration/rehearsal";
import {
  createRehearsalTransportEpoch,
  nextRehearsalSchedulingGeneration,
  nextRehearsalTransportGeneration,
  rehearsalEpochPinsEqual,
  type CollaborationMonotonicClock,
  type RehearsalEpochPins,
  type RehearsalPositionDomain,
  type RehearsalTransportEpoch,
} from "./transportEpoch";

export type RehearsalClockErrorCode =
  | "STALE_SOURCE"
  | "STALE_GENERATION"
  | "INVALID_DURATION"
  | "NON_FINITE_VALUE"
  | "OVERFLOW"
  | "INVALID_STATE";

export type RehearsalClockResult<T = undefined> =
  | Readonly<{ ok: true; value: T; epoch: RehearsalTransportEpoch }>
  | Readonly<{
      ok: false;
      code: RehearsalClockErrorCode;
      message: string;
      epoch: RehearsalTransportEpoch;
    }>;

export type RehearsalMusicalTimingContext = Readonly<{
  tempoMap: PlaybackTempoMap;
  topology: TimelineDurationTopology;
  measureOrder: readonly MeasureId[];
}>;

export type RehearsalResolvedPosition = Readonly<{
  domain: RehearsalPositionDomain;
  scoreSeconds: number;
  musicalPosition: GlobalRationalPosition;
  loopEpoch: number;
  schedulingGeneration: number;
  generation: number;
}>;

export type RehearsalClockCommand =
  | Readonly<{ type: "ARM"; pins: RehearsalEpochPins; position: GlobalRationalPosition }>
  | Readonly<{
      type: "START_COUNT_IN";
      countInMeasures: number;
      countInDurationSeconds: number;
      pins: RehearsalEpochPins;
      position: GlobalRationalPosition;
    }>
  | Readonly<{
      type: "START";
      pins: RehearsalEpochPins;
      position: GlobalRationalPosition;
      playbackRateMultiplier?: number;
    }>
  | Readonly<{ type: "PAUSE" }>
  | Readonly<{ type: "RESUME"; pins: RehearsalEpochPins }>
  | Readonly<{
      type: "SEEK";
      position: GlobalRationalPosition;
      expectedSchedulingGeneration: number;
      pins: RehearsalEpochPins;
    }>
  | Readonly<{ type: "STOP" }>
  | Readonly<{ type: "SET_LOOP"; loop?: RehearsalLoopRange }>
  | Readonly<{ type: "SET_RATE"; playbackRateMultiplier: number }>;

export type AuthoritativeRehearsalClock = Readonly<{
  epoch(): RehearsalTransportEpoch;
  apply(input: {
    command: RehearsalClockCommand;
    auditAtUnixMs: number;
    timing: RehearsalMusicalTimingContext;
    livePins: RehearsalEpochPins;
  }): RehearsalClockResult;
  resolvePosition(input: {
    timing: RehearsalMusicalTimingContext;
  }): RehearsalClockResult<RehearsalResolvedPosition>;
}>;

const MAX_SCORE_SECONDS = 86_400 * 24;

function failure(
  epoch: RehearsalTransportEpoch,
  code: RehearsalClockErrorCode,
  message: string
): RehearsalClockResult<never> {
  return { ok: false, code, message, epoch };
}

function success<T>(
  epoch: RehearsalTransportEpoch,
  value: T
): RehearsalClockResult<T> {
  return { ok: true, value, epoch };
}

function assertFiniteRate(rate: number): number {
  if (!Number.isFinite(rate) || rate <= 0) {
    throw new TypeError("playbackRateMultiplier must be a finite positive number");
  }
  return rate;
}

function scoreSecondsAtPosition(
  timing: RehearsalMusicalTimingContext,
  position: GlobalRationalPosition
): number {
  const offset = offsetFromGlobalPosition(position, timing.topology);
  if (!offset) {
    throw new TypeError("musical position could not be resolved on timeline");
  }
  return scorePositionToSeconds(timing.tempoMap, offset);
}

function positionAtScoreSeconds(
  timing: RehearsalMusicalTimingContext,
  scoreSeconds: number
): GlobalRationalPosition {
  const offset = secondsToScorePosition(
    timing.tempoMap,
    Math.max(0, scoreSeconds),
    timing.topology
  );
  if (!offset) {
    throw new TypeError("score seconds could not be resolved to musical position");
  }
  return offset;
}

function elapsedScoreSeconds(
  epoch: RehearsalTransportEpoch,
  monotonicClock: CollaborationMonotonicClock
): number | RehearsalClockErrorCode {
  const elapsedMs = monotonicClock.nowMs() - epoch.monotonicAnchorMs;
  if (!Number.isFinite(elapsedMs)) {
    return "NON_FINITE_VALUE";
  }
  if (elapsedMs < 0) {
    return "INVALID_DURATION";
  }
  const scaled = (elapsedMs / 1000) * epoch.playbackRateMultiplier;
  if (!Number.isFinite(scaled) || scaled < 0) {
    return "NON_FINITE_VALUE";
  }
  return scaled;
}

function applyLoopPolicy(
  epoch: RehearsalTransportEpoch,
  timing: RehearsalMusicalTimingContext,
  scoreSeconds: number
): { scoreSeconds: number; loopEpoch: number } {
  if (!epoch.loopRange) {
    return { scoreSeconds, loopEpoch: epoch.loopEpoch };
  }
  const loopStart = scoreSecondsAtPosition(timing, epoch.loopRange.start);
  const loopEnd = scoreSecondsAtPosition(timing, epoch.loopRange.end);
  if (!Number.isFinite(loopStart) || !Number.isFinite(loopEnd) || loopEnd <= loopStart) {
    throw new TypeError("loop range resolves to invalid score-time span");
  }
  let current = scoreSeconds;
  let loopEpoch = epoch.loopEpoch;
  const span = loopEnd - loopStart;
  while (current > loopEnd) {
    current = loopStart + ((current - loopStart) % span);
    loopEpoch += 1;
    if (!Number.isSafeInteger(loopEpoch)) {
      throw new RangeError("loop epoch overflow");
    }
  }
  return { scoreSeconds: current, loopEpoch };
}

function assertActiveTransport(epoch: RehearsalTransportEpoch): boolean {
  return (
    epoch.transportState === "playing" ||
    epoch.transportState === "countingIn" ||
    epoch.transportState === "paused"
  );
}

function staleSourceIfPlaying(
  epoch: RehearsalTransportEpoch,
  livePins: RehearsalEpochPins
): RehearsalClockResult<never> | null {
  if (!assertActiveTransport(epoch)) return null;
  if (!rehearsalEpochPinsEqual(epoch.pins, livePins)) {
    return failure(
      epoch,
      "STALE_SOURCE",
      "Live score revision no longer matches the pinned rehearsal epoch"
    );
  }
  return null;
}

function replaceEpoch(
  current: RehearsalTransportEpoch,
  monotonicClock: CollaborationMonotonicClock,
  patch: {
    generation?: number;
    schedulingGeneration?: number;
    loopEpoch?: number;
    pins?: RehearsalEpochPins;
    transportState: RehearsalTransportEpoch["transportState"];
    anchorScoreSeconds: number;
    musicalPosition: GlobalRationalPosition;
    playbackRateMultiplier?: number;
    positionDomain?: RehearsalPositionDomain;
    loopRange?: RehearsalLoopRange;
    countInMeasures?: number;
    auditAtUnixMs: number;
    bumpAnchor?: boolean;
  }
): RehearsalTransportEpoch {
  const generation = patch.generation ?? current.generation;
  return createRehearsalTransportEpoch({
    epochId: `rehearsal-epoch-${String(generation)}`,
    generation,
    schedulingGeneration: patch.schedulingGeneration ?? current.schedulingGeneration,
    loopEpoch: patch.loopEpoch ?? current.loopEpoch,
    pins: patch.pins ?? current.pins,
    monotonicAnchorMs: patch.bumpAnchor
      ? monotonicClock.nowMs()
      : current.monotonicAnchorMs,
    anchorScoreSeconds: patch.anchorScoreSeconds,
    musicalPosition: patch.musicalPosition,
    playbackRateMultiplier:
      patch.playbackRateMultiplier ?? current.playbackRateMultiplier,
    transportState: patch.transportState,
    positionDomain: patch.positionDomain ?? current.positionDomain,
    loopRange: patch.loopRange ?? current.loopRange,
    countInMeasures: patch.countInMeasures ?? current.countInMeasures,
    auditAtUnixMs: patch.auditAtUnixMs,
  });
}

export function resolveRehearsalMusicalPosition(input: {
  epoch: RehearsalTransportEpoch;
  monotonicClock: CollaborationMonotonicClock;
  timing: RehearsalMusicalTimingContext;
}): RehearsalClockResult<RehearsalResolvedPosition> {
  const { epoch, monotonicClock, timing } = input;

  if (epoch.transportState === "paused") {
    return success(epoch, {
      domain: epoch.positionDomain,
      scoreSeconds: epoch.anchorScoreSeconds,
      musicalPosition: epoch.musicalPosition,
      loopEpoch: epoch.loopEpoch,
      schedulingGeneration: epoch.schedulingGeneration,
      generation: epoch.generation,
    });
  }

  if (
    epoch.transportState !== "playing" &&
    epoch.transportState !== "countingIn"
  ) {
    return success(epoch, {
      domain: epoch.positionDomain,
      scoreSeconds: epoch.anchorScoreSeconds,
      musicalPosition: epoch.musicalPosition,
      loopEpoch: epoch.loopEpoch,
      schedulingGeneration: epoch.schedulingGeneration,
      generation: epoch.generation,
    });
  }

  const elapsed = elapsedScoreSeconds(epoch, monotonicClock);
  if (typeof elapsed !== "number") {
    return failure(epoch, elapsed, "Elapsed rehearsal time is invalid");
  }

  let scoreSeconds = epoch.anchorScoreSeconds + elapsed;
  if (!Number.isFinite(scoreSeconds)) {
    return failure(epoch, "NON_FINITE_VALUE", "Resolved score seconds is not finite");
  }
  if (Math.abs(scoreSeconds) > MAX_SCORE_SECONDS) {
    return failure(epoch, "OVERFLOW", "Resolved score seconds overflow rehearsal bound");
  }

  let loopEpoch = epoch.loopEpoch;
  if (epoch.positionDomain === "score" && epoch.loopRange) {
    try {
      const wrapped = applyLoopPolicy(epoch, timing, scoreSeconds);
      scoreSeconds = wrapped.scoreSeconds;
      loopEpoch = wrapped.loopEpoch;
    } catch {
      return failure(epoch, "INVALID_DURATION", "Loop reconciliation failed");
    }
  }

  const domain: RehearsalPositionDomain =
    scoreSeconds < 0 ? "countIn" : "score";

  let musicalPosition = epoch.musicalPosition;
  if (domain === "score") {
    try {
      musicalPosition = validateRehearsalMusicalAnchor(
        positionAtScoreSeconds(timing, scoreSeconds)
      );
    } catch {
      return failure(
        epoch,
        "INVALID_DURATION",
        "Musical position could not be resolved"
      );
    }
  }

  return success(epoch, {
    domain,
    scoreSeconds,
    musicalPosition,
    loopEpoch,
    schedulingGeneration: epoch.schedulingGeneration,
    generation: epoch.generation,
  });
}

export function createAuthoritativeRehearsalClock(input: {
  monotonicClock: CollaborationMonotonicClock;
  auditAtUnixMs: number;
  pins: RehearsalEpochPins;
  position: GlobalRationalPosition;
  timing: RehearsalMusicalTimingContext;
}): AuthoritativeRehearsalClock {
  const monotonicClock = input.monotonicClock;
  const musicalPosition = validateRehearsalMusicalAnchor(input.position);
  const anchorScoreSeconds = scoreSecondsAtPosition(input.timing, musicalPosition);

  let epoch = createRehearsalTransportEpoch({
    epochId: "rehearsal-epoch-1",
    generation: 1,
    schedulingGeneration: 0,
    loopEpoch: 0,
    pins: input.pins,
    monotonicAnchorMs: monotonicClock.nowMs(),
    anchorScoreSeconds,
    musicalPosition,
    playbackRateMultiplier: 1,
    transportState: "idle",
    positionDomain: "score",
    auditAtUnixMs: input.auditAtUnixMs,
  });

  return Object.freeze({
    epoch(): RehearsalTransportEpoch {
      return epoch;
    },

    resolvePosition({ timing }) {
      return resolveRehearsalMusicalPosition({ epoch, monotonicClock, timing });
    },

    apply({ command, auditAtUnixMs, timing, livePins }) {
      const stale = staleSourceIfPlaying(epoch, livePins);
      if (stale) return stale;

      switch (command.type) {
        case "ARM": {
          const position = validateRehearsalMusicalAnchor(command.position);
          epoch = replaceEpoch(epoch, monotonicClock, {
            transportState: "armed",
            pins: command.pins,
            anchorScoreSeconds: scoreSecondsAtPosition(timing, position),
            musicalPosition: position,
            positionDomain: "score",
            auditAtUnixMs,
            bumpAnchor: true,
          });
          return success(epoch, undefined);
        }
        case "START_COUNT_IN": {
          if (command.countInMeasures < 1 || command.countInDurationSeconds <= 0) {
            return failure(
              epoch,
              "INVALID_DURATION",
              "Count-in requires positive measures and duration"
            );
          }
          const position = validateRehearsalMusicalAnchor(command.position);
          const generation = nextRehearsalTransportGeneration(epoch.generation);
          epoch = replaceEpoch(epoch, monotonicClock, {
            generation,
            schedulingGeneration: nextRehearsalSchedulingGeneration(
              epoch.schedulingGeneration
            ),
            pins: command.pins,
            transportState: "countingIn",
            anchorScoreSeconds: -command.countInDurationSeconds,
            musicalPosition: position,
            positionDomain: "countIn",
            countInMeasures: command.countInMeasures,
            auditAtUnixMs,
            bumpAnchor: true,
          });
          return success(epoch, undefined);
        }
        case "START": {
          const position = validateRehearsalMusicalAnchor(command.position);
          const generation = nextRehearsalTransportGeneration(epoch.generation);
          epoch = replaceEpoch(epoch, monotonicClock, {
            generation,
            schedulingGeneration: nextRehearsalSchedulingGeneration(
              epoch.schedulingGeneration
            ),
            pins: command.pins,
            transportState: "playing",
            anchorScoreSeconds: scoreSecondsAtPosition(timing, position),
            musicalPosition: position,
            playbackRateMultiplier: assertFiniteRate(
              command.playbackRateMultiplier ?? epoch.playbackRateMultiplier
            ),
            positionDomain: "score",
            auditAtUnixMs,
            bumpAnchor: true,
          });
          return success(epoch, undefined);
        }
        case "PAUSE": {
          if (epoch.transportState !== "playing" && epoch.transportState !== "countingIn") {
            return failure(epoch, "INVALID_STATE", "Pause requires an active transport");
          }
          const resolved = resolveRehearsalMusicalPosition({
            epoch,
            monotonicClock,
            timing,
          });
          if (!resolved.ok) return resolved;
          epoch = replaceEpoch(epoch, monotonicClock, {
            transportState: "paused",
            anchorScoreSeconds: resolved.value.scoreSeconds,
            musicalPosition: resolved.value.musicalPosition,
            positionDomain: resolved.value.domain,
            loopEpoch: resolved.value.loopEpoch,
            auditAtUnixMs,
            bumpAnchor: true,
          });
          return success(epoch, undefined);
        }
        case "RESUME": {
          if (epoch.transportState !== "paused") {
            return failure(epoch, "INVALID_STATE", "Resume requires a paused transport");
          }
          const generation = nextRehearsalTransportGeneration(epoch.generation);
          epoch = replaceEpoch(epoch, monotonicClock, {
            generation,
            pins: command.pins,
            transportState:
              epoch.positionDomain === "countIn" ? "countingIn" : "playing",
            anchorScoreSeconds: epoch.anchorScoreSeconds,
            musicalPosition: epoch.musicalPosition,
            positionDomain: epoch.positionDomain,
            auditAtUnixMs,
            bumpAnchor: true,
          });
          return success(epoch, undefined);
        }
        case "SEEK": {
          if (command.expectedSchedulingGeneration !== epoch.schedulingGeneration) {
            return failure(
              epoch,
              "STALE_GENERATION",
              "Seek rejected because scheduling generation is stale"
            );
          }
          const position = validateRehearsalMusicalAnchor(command.position);
          const generation = nextRehearsalTransportGeneration(epoch.generation);
          epoch = replaceEpoch(epoch, monotonicClock, {
            generation,
            schedulingGeneration: nextRehearsalSchedulingGeneration(
              epoch.schedulingGeneration
            ),
            pins: command.pins,
            transportState:
              epoch.transportState === "paused" ? "paused" : "playing",
            anchorScoreSeconds: scoreSecondsAtPosition(timing, position),
            musicalPosition: position,
            positionDomain: "score",
            auditAtUnixMs,
            bumpAnchor: true,
          });
          return success(epoch, undefined);
        }
        case "STOP": {
          epoch = replaceEpoch(epoch, monotonicClock, {
            transportState: "stopped",
            schedulingGeneration: nextRehearsalSchedulingGeneration(
              epoch.schedulingGeneration
            ),
            anchorScoreSeconds: epoch.anchorScoreSeconds,
            musicalPosition: epoch.musicalPosition,
            auditAtUnixMs,
            bumpAnchor: false,
          });
          return success(epoch, undefined);
        }
        case "SET_LOOP": {
          const loopRange = command.loop
            ? validateRehearsalLoopRange(command.loop)
            : undefined;
          epoch = replaceEpoch(epoch, monotonicClock, {
            transportState: epoch.transportState,
            anchorScoreSeconds: epoch.anchorScoreSeconds,
            musicalPosition: epoch.musicalPosition,
            loopRange,
            auditAtUnixMs,
            bumpAnchor: false,
          });
          return success(epoch, undefined);
        }
        case "SET_RATE": {
          if (!Number.isFinite(command.playbackRateMultiplier)) {
            return failure(
              epoch,
              "NON_FINITE_VALUE",
              "Playback-rate multiplier must be finite"
            );
          }
          epoch = replaceEpoch(epoch, monotonicClock, {
            transportState: epoch.transportState,
            anchorScoreSeconds: epoch.anchorScoreSeconds,
            musicalPosition: epoch.musicalPosition,
            playbackRateMultiplier: command.playbackRateMultiplier,
            auditAtUnixMs,
            bumpAnchor: false,
          });
          return success(epoch, undefined);
        }
        default:
          return failure(epoch, "INVALID_STATE", "Unsupported rehearsal command");
      }
    },
  });
}

export function rehearsalClockUsesMonotonicSchedulingOnly(
  source: string
): boolean {
  return !/\bDate\.now\s*\(/.test(source);
}
