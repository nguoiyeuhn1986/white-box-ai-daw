/**
 * Phase 11.7 — Rehearsal playback scheduling helpers.
 *
 * Pure time mapping and provider-neutral command planning. No audio devices.
 */

import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import type { RehearsalDriftCorrectionPlan } from "@/lib/collaboration/rehearsal/driftCorrection";
import type { PlaybackTempoMap } from "../tempoMapTypes";
import { stableFingerprint } from "../serialize";

export type RehearsalPlaybackCommandKind =
  | "armAt"
  | "startAt"
  | "pauseAt"
  | "seekAt"
  | "stopAt"
  | "setTemporaryCorrectionRate"
  | "clearCorrection"
  | "replaceEpoch";

export type RehearsalPlaybackCommand = Readonly<{
  kind: RehearsalPlaybackCommandKind;
  localAudioTimeSeconds: number;
  position?: GlobalRationalPosition;
  epochId?: string;
  transportGeneration?: number;
  schedulingGeneration?: number;
  correctionRate?: number;
  sessionRateMultiplier?: number;
  reason?: string;
  clamped?: boolean;
}>;

export type RehearsalSchedulingPolicy = Readonly<{
  minimumLeadTimeSeconds: number;
  maxAudibleCorrectionRate: number;
}>;

export const DEFAULT_REHEARSAL_SCHEDULING_POLICY: RehearsalSchedulingPolicy =
  Object.freeze({
    minimumLeadTimeSeconds: 0.05,
    maxAudibleCorrectionRate: 0.05,
  });

export type RehearsalClockEstimator = Readonly<{
  estimatedOffsetMs: number;
}>;

export type RehearsalPlaybackEpochPins = Readonly<{
  sourceRevision: number;
  scoreFingerprint: string;
  playbackProjectionFingerprint: string;
  tempoMapFingerprint: string;
}>;

export type RehearsalTransportDirectiveKind =
  | "arm"
  | "start"
  | "pause"
  | "seek"
  | "stop";

function assertPositiveFinite(value: number, label: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new TypeError(`${label} must be a finite positive number`);
  }
}

export function validateRehearsalSchedulingPolicy(
  policy: RehearsalSchedulingPolicy
): RehearsalSchedulingPolicy {
  assertPositiveFinite(policy.minimumLeadTimeSeconds, "minimumLeadTimeSeconds");
  assertPositiveFinite(policy.maxAudibleCorrectionRate, "maxAudibleCorrectionRate");
  if (policy.maxAudibleCorrectionRate > 0.25) {
    throw new TypeError("maxAudibleCorrectionRate must not exceed 0.25");
  }
  return Object.freeze({ ...policy });
}

export function mapServerTargetToLocalAudioSeconds(input: {
  serverTargetMs: number;
  clockEstimator: RehearsalClockEstimator;
  localAudioClockSeconds: number;
  minimumLeadTimeSeconds: number;
  rehearsalToAudioOffsetMs?: number;
}): Readonly<{ localAudioTimeSeconds: number; clamped: boolean }> {
  if (!Number.isFinite(input.serverTargetMs)) {
    throw new TypeError("serverTargetMs must be finite");
  }
  const clientMonotonicMs =
    input.serverTargetMs - input.clockEstimator.estimatedOffsetMs;
  const rehearsalToAudioOffsetMs = input.rehearsalToAudioOffsetMs ?? 0;
  const audioSeconds = (clientMonotonicMs - rehearsalToAudioOffsetMs) / 1_000;
  const minimum = input.localAudioClockSeconds + input.minimumLeadTimeSeconds;
  if (audioSeconds < minimum) {
    return Object.freeze({
      localAudioTimeSeconds: minimum,
      clamped: true,
    });
  }
  return Object.freeze({
    localAudioTimeSeconds: audioSeconds,
    clamped: false,
  });
}

export function computePlaybackTempoMapFingerprint(
  tempoMap: PlaybackTempoMap
): string {
  const parts = tempoMap.segments.map(
    (segment) =>
      `${segment.startScoreOffset.numerator}/${segment.startScoreOffset.denominator}:${segment.startSeconds}:${segment.beatsPerMinute}`
  );
  return `tempo-fp_${stableFingerprint(parts)}`;
}

export function rehearsalPlaybackPinsMatchStack(input: {
  pins: RehearsalPlaybackEpochPins;
  projectionFingerprint: string;
  tempoMapFingerprint: string;
  sourceRevision: number;
  scoreFingerprint: string;
}): boolean {
  return (
    input.pins.sourceRevision === input.sourceRevision &&
    input.pins.scoreFingerprint === input.scoreFingerprint &&
    input.pins.playbackProjectionFingerprint === input.projectionFingerprint &&
    input.pins.tempoMapFingerprint === input.tempoMapFingerprint
  );
}

export function planRehearsalTransportCommand(input: {
  kind: RehearsalTransportDirectiveKind;
  serverTargetMs: number;
  clockEstimator: RehearsalClockEstimator;
  localAudioClockSeconds: number;
  policy: RehearsalSchedulingPolicy;
  position?: GlobalRationalPosition;
  epochId?: string;
  transportGeneration?: number;
  schedulingGeneration?: number;
  reason?: string;
}): RehearsalPlaybackCommand {
  const mapped = mapServerTargetToLocalAudioSeconds({
    serverTargetMs: input.serverTargetMs,
    clockEstimator: input.clockEstimator,
    localAudioClockSeconds: input.localAudioClockSeconds,
    minimumLeadTimeSeconds: input.policy.minimumLeadTimeSeconds,
  });
  const commandKind: RehearsalPlaybackCommandKind =
    input.kind === "arm"
      ? "armAt"
      : input.kind === "start"
        ? "startAt"
        : input.kind === "pause"
          ? "pauseAt"
          : input.kind === "seek"
            ? "seekAt"
            : "stopAt";
  return Object.freeze({
    kind: commandKind,
    localAudioTimeSeconds: mapped.localAudioTimeSeconds,
    clamped: mapped.clamped,
    ...(input.position ? { position: input.position } : {}),
    ...(input.epochId ? { epochId: input.epochId } : {}),
    ...(input.transportGeneration !== undefined
      ? { transportGeneration: input.transportGeneration }
      : {}),
    ...(input.schedulingGeneration !== undefined
      ? { schedulingGeneration: input.schedulingGeneration }
      : {}),
    ...(input.reason ? { reason: input.reason } : {}),
  });
}

export function planRehearsalCorrectionCommands(input: {
  correction: RehearsalDriftCorrectionPlan;
  sessionRateMultiplier: number;
  correctionMultiplier: number;
  policy: RehearsalSchedulingPolicy;
  localAudioClockSeconds: number;
  epochId: string;
  transportGeneration: number;
  schedulingGeneration: number;
  position?: GlobalRationalPosition;
  serverTargetMs?: number;
  clockEstimator?: RehearsalClockEstimator;
}): readonly RehearsalPlaybackCommand[] {
  const commands: RehearsalPlaybackCommand[] = [];
  const now = input.localAudioClockSeconds + input.policy.minimumLeadTimeSeconds;

  switch (input.correction.kind) {
    case "none": {
      if (input.correctionMultiplier !== 1) {
        commands.push(
          Object.freeze({
            kind: "clearCorrection",
            localAudioTimeSeconds: now,
            sessionRateMultiplier: input.sessionRateMultiplier,
            reason: input.correction.reason,
          })
        );
      }
      break;
    }
    case "softRate": {
      const adjustment = input.correction.rateAdjustment ?? 0;
      const bounded = Math.max(
        -input.policy.maxAudibleCorrectionRate,
        Math.min(input.policy.maxAudibleCorrectionRate, adjustment)
      );
      const nextMultiplier = Math.max(
        1 - input.policy.maxAudibleCorrectionRate,
        Math.min(
          1 + input.policy.maxAudibleCorrectionRate,
          input.correctionMultiplier + bounded
        )
      );
      commands.push(
        Object.freeze({
          kind: "setTemporaryCorrectionRate",
          localAudioTimeSeconds: now,
          correctionRate: nextMultiplier,
          sessionRateMultiplier: input.sessionRateMultiplier,
          reason: input.correction.reason,
        })
      );
      break;
    }
    case "hardResync": {
      if (input.position && input.clockEstimator && input.serverTargetMs !== undefined) {
        commands.push(
          planRehearsalTransportCommand({
            kind: "seek",
            serverTargetMs: input.serverTargetMs,
            clockEstimator: input.clockEstimator,
            localAudioClockSeconds: input.localAudioClockSeconds,
            policy: input.policy,
            position: input.position,
            epochId: input.epochId,
            transportGeneration: input.transportGeneration,
            schedulingGeneration: input.schedulingGeneration,
            reason: input.correction.reason,
          })
        );
      }
      commands.push(
        Object.freeze({
          kind: "replaceEpoch",
          localAudioTimeSeconds: now,
          epochId: input.epochId,
          transportGeneration: input.transportGeneration,
          schedulingGeneration: input.schedulingGeneration,
          reason: input.correction.reason,
        })
      );
      break;
    }
    case "pauseAndRequestEpoch": {
      commands.push(
        Object.freeze({
          kind: "pauseAt",
          localAudioTimeSeconds: now,
          reason: input.correction.reason,
        }),
        Object.freeze({
          kind: "replaceEpoch",
          localAudioTimeSeconds: now,
          epochId: input.epochId,
          transportGeneration: input.transportGeneration,
          schedulingGeneration: input.schedulingGeneration,
          reason: "Request fresh epoch",
        })
      );
      break;
    }
    default:
      break;
  }

  return Object.freeze(commands);
}

export function boundRehearsalCorrectionMultiplier(
  multiplier: number,
  policy: RehearsalSchedulingPolicy
): number {
  return Math.max(
    1 - policy.maxAudibleCorrectionRate,
    Math.min(1 + policy.maxAudibleCorrectionRate, multiplier)
  );
}
