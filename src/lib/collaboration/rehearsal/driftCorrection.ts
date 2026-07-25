/**
 * Phase 11.6 — Rehearsal drift measurement and correction planning.
 */

import { deepFreezeCanonical } from "../canonicalJson";

export type RehearsalDriftPolicy = Readonly<{
  deadbandMs: number;
  softDriftThresholdMs: number;
  hardDriftThresholdMs: number;
  impossibleDriftThresholdMs: number;
  maxSoftRateCorrection: number;
  maxAudibleRateCorrection: number;
}>;

export const DEFAULT_REHEARSAL_DRIFT_POLICY: RehearsalDriftPolicy = Object.freeze({
  deadbandMs: 8,
  softDriftThresholdMs: 35,
  hardDriftThresholdMs: 120,
  impossibleDriftThresholdMs: 500,
  maxSoftRateCorrection: 0.02,
  maxAudibleRateCorrection: 0.05,
});

export type RehearsalDriftMeasurement = Readonly<{
  measuredDriftMs: number;
  epochId: string;
  transportGeneration: number;
  schedulingGeneration: number;
}>;

export type RehearsalDriftCorrectionKind =
  | "none"
  | "softRate"
  | "hardResync"
  | "pauseAndRequestEpoch";

export type RehearsalDriftCorrectionPlan = Readonly<{
  kind: RehearsalDriftCorrectionKind;
  measuredDriftMs: number;
  reason: string;
  rateAdjustment?: number;
  safeBoundaryMs?: number;
  anchorKey?: string;
  requestFreshEpoch?: boolean;
}>;

function assertPositiveFinite(value: number, label: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new TypeError(`${label} must be a finite positive number`);
  }
}

function assertNonNegativeFinite(value: number, label: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new TypeError(`${label} must be a finite non-negative number`);
  }
}

export function validateRehearsalDriftPolicy(
  policy: RehearsalDriftPolicy
): RehearsalDriftPolicy {
  assertNonNegativeFinite(policy.deadbandMs, "deadbandMs");
  assertPositiveFinite(policy.softDriftThresholdMs, "softDriftThresholdMs");
  assertPositiveFinite(policy.hardDriftThresholdMs, "hardDriftThresholdMs");
  assertPositiveFinite(
    policy.impossibleDriftThresholdMs,
    "impossibleDriftThresholdMs"
  );
  assertPositiveFinite(policy.maxSoftRateCorrection, "maxSoftRateCorrection");
  assertPositiveFinite(
    policy.maxAudibleRateCorrection,
    "maxAudibleRateCorrection"
  );
  if (policy.softDriftThresholdMs <= policy.deadbandMs) {
    throw new TypeError("softDriftThresholdMs must exceed deadbandMs");
  }
  if (policy.hardDriftThresholdMs <= policy.softDriftThresholdMs) {
    throw new TypeError("hardDriftThresholdMs must exceed softDriftThresholdMs");
  }
  if (policy.impossibleDriftThresholdMs <= policy.hardDriftThresholdMs) {
    throw new TypeError(
      "impossibleDriftThresholdMs must exceed hardDriftThresholdMs"
    );
  }
  if (policy.maxSoftRateCorrection > policy.maxAudibleRateCorrection) {
    throw new TypeError(
      "maxSoftRateCorrection must not exceed maxAudibleRateCorrection"
    );
  }
  return deepFreezeCanonical({ ...policy });
}

export function rehearsalDriftAnchorKey(input: {
  epochId: string;
  transportGeneration: number;
  schedulingGeneration: number;
}): string {
  return `${input.epochId}:${String(input.transportGeneration)}:${String(
    input.schedulingGeneration
  )}`;
}

export function planRehearsalDriftCorrection(input: {
  measurement: RehearsalDriftMeasurement;
  policy?: RehearsalDriftPolicy;
  currentRateMultiplier?: number;
  safeBoundaryMs: number;
  lastAppliedAnchorKey?: string;
  lastHardResyncAnchorKey?: string;
}): RehearsalDriftCorrectionPlan {
  const policy = validateRehearsalDriftPolicy(
    input.policy ?? DEFAULT_REHEARSAL_DRIFT_POLICY
  );
  const driftMs = input.measurement.measuredDriftMs;
  const absDrift = Math.abs(driftMs);
  const anchorKey = rehearsalDriftAnchorKey(input.measurement);

  if (!Number.isFinite(driftMs)) {
    return deepFreezeCanonical({
      kind: "pauseAndRequestEpoch",
      measuredDriftMs: driftMs,
      reason: "Drift measurement is not finite",
      requestFreshEpoch: true,
    });
  }

  if (absDrift >= policy.impossibleDriftThresholdMs) {
    return deepFreezeCanonical({
      kind: "pauseAndRequestEpoch",
      measuredDriftMs: driftMs,
      reason: "Drift exceeds impossible threshold",
      requestFreshEpoch: true,
    });
  }

  if (absDrift <= policy.deadbandMs) {
    return deepFreezeCanonical({
      kind: "none",
      measuredDriftMs: driftMs,
      reason: "Drift within deadband",
    });
  }

  if (absDrift < policy.softDriftThresholdMs) {
    return deepFreezeCanonical({
      kind: "none",
      measuredDriftMs: driftMs,
      reason: "Drift below soft correction threshold",
    });
  }

  if (absDrift < policy.hardDriftThresholdMs) {
    const currentRate = input.currentRateMultiplier ?? 1;
    const proposed =
      (-driftMs / Math.max(policy.softDriftThresholdMs, 1)) *
      policy.maxSoftRateCorrection;
    const bounded = Math.max(
      -policy.maxAudibleRateCorrection,
      Math.min(policy.maxAudibleRateCorrection, proposed)
    );
    return deepFreezeCanonical({
      kind: "softRate",
      measuredDriftMs: driftMs,
      reason: "Applying bounded soft rate correction",
      rateAdjustment: bounded,
      anchorKey,
    });
  }

  if (input.lastHardResyncAnchorKey === anchorKey) {
    return deepFreezeCanonical({
      kind: "none",
      measuredDriftMs: driftMs,
      reason: "Hard resync already applied for anchor",
      anchorKey,
    });
  }

  if (input.lastAppliedAnchorKey === anchorKey) {
    return deepFreezeCanonical({
      kind: "none",
      measuredDriftMs: driftMs,
      reason: "Anchor correction already applied",
      anchorKey,
    });
  }

  return deepFreezeCanonical({
    kind: "hardResync",
    measuredDriftMs: driftMs,
    reason: "Drift requires hard resync at safe boundary",
    safeBoundaryMs: Math.max(0, input.safeBoundaryMs),
    anchorKey,
  });
}
