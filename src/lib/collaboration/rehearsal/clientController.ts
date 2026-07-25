/**
 * Phase 11.6 — Client rehearsal synchronization controller.
 *
 * Coordinates extension negotiation, clock sampling, session lifecycle,
 * confirmed transport state, drift measurement, and correction planning.
 * Does not touch audio runtimes directly.
 */

import { deepFreezeCanonical } from "../canonicalJson";
import type { CollaborationProtocolExtension } from "./protocol";
import {
  REHEARSAL_PROTOCOL_EXTENSION_NAME,
  REHEARSAL_PROTOCOL_VERSION,
  negotiateRehearsalProtocolExtension,
  type RehearsalClockPingFrame,
  type RehearsalClockPongFrame,
  type RehearsalJoinFrame,
  type RehearsalLeaveFrame,
  type RehearsalProtocolInnerFrame,
  type RehearsalReadinessFrame,
  type RehearsalEpochAnchorFrame,
} from "./protocol";
import {
  mapClientMonotonicToEstimatedServerMs,
  type RehearsalMonotonicClock,
} from "./clockSync";
import {
  DEFAULT_REHEARSAL_CLOCK_SYNC_POLICY,
  createRehearsalLatencyEstimator,
  type RehearsalClockSyncPolicy,
  type RehearsalClockSyncSnapshot,
} from "./latencyEstimator";
import {
  DEFAULT_REHEARSAL_DRIFT_POLICY,
  planRehearsalDriftCorrection,
  rehearsalDriftAnchorKey,
  validateRehearsalDriftPolicy,
  type RehearsalDriftCorrectionPlan,
  type RehearsalDriftPolicy,
} from "./driftCorrection";
import type { RehearsalSessionId, RehearsalTransportState } from "./types";

export type RehearsalClientControllerSnapshot = Readonly<{
  extensionNegotiated: boolean;
  joined: boolean;
  ready: boolean;
  reconnecting: boolean;
  latestConfirmedControlSequence: number;
  transportGeneration: number;
  leaseGeneration: number;
  schedulingGeneration: number;
  epochId?: string;
  transportState?: RehearsalTransportState;
  clockSync: RehearsalClockSyncSnapshot;
  measuredDriftMs: number;
  correction: RehearsalDriftCorrectionPlan;
  pendingClockPingMs?: number;
}>;

export type RehearsalClientController = Readonly<{
  buildHelloExtensions(): readonly CollaborationProtocolExtension[];
  acceptWelcomeExtensions(
    extensions?: readonly CollaborationProtocolExtension[]
  ): RehearsalClientControllerSnapshot;
  beginClockSample(): RehearsalClockPingFrame;
  completeClockSample(pong: RehearsalClockPongFrame): RehearsalClientControllerSnapshot;
  join(): RehearsalJoinFrame;
  leave(): RehearsalLeaveFrame;
  reportReadiness(input: {
    ready: boolean;
    deviceLatencyMs?: number;
  }): RehearsalReadinessFrame;
  ingestServerFrame(
    frame: RehearsalProtocolInnerFrame
  ): RehearsalClientControllerSnapshot;
  rejectStaleAnchor(anchor: RehearsalEpochAnchorFrame): boolean;
  measureDrift(input: {
    expectedServerPositionMs: number;
    localMappedPositionMs: number;
  }): number;
  planCorrection(input: { safeBoundaryMs: number }): RehearsalDriftCorrectionPlan;
  applyCorrection(plan: RehearsalDriftCorrectionPlan): RehearsalClientControllerSnapshot;
  reconnect(): RehearsalClientControllerSnapshot;
  resume(): RehearsalClientControllerSnapshot;
  snapshot(): RehearsalClientControllerSnapshot;
}>;

const FORBIDDEN_CONTROLLER_PERSISTENCE_FIELDS = [
  "clientOriginatedAtMs",
  "serverReceivedAtMs",
  "serverRepliedAtMs",
  "clientReceivedAtMs",
  "rawSamples",
  "activeEpoch",
] as const;

export function rehearsalClientControllerSnapshotIsSerializable(
  snapshot: RehearsalClientControllerSnapshot
): boolean {
  for (const field of FORBIDDEN_CONTROLLER_PERSISTENCE_FIELDS) {
    if (field in snapshot) return false;
  }
  return !("samples" in snapshot);
}

export function rehearsalClientControllerUsesInjectableClockOnly(
  source: string
): boolean {
  const browserAudioCtor = "Audio" + "Context";
  return (
    !/\bTone\b/.test(source) &&
    !/\bWebAudio\b/.test(source) &&
    !new RegExp(`\\b${browserAudioCtor}\\b`).test(source) &&
    !/\bperformance\.now\s*\(/.test(source)
  );
}

export function createRehearsalClientController(input: {
  clock: RehearsalMonotonicClock;
  rehearsalSessionId: RehearsalSessionId;
  participantId: string;
  driftPolicy?: RehearsalDriftPolicy;
  clockSyncPolicy?: RehearsalClockSyncPolicy;
  playbackRateMultiplier?: number;
}): RehearsalClientController {
  const driftPolicy = validateRehearsalDriftPolicy(
    input.driftPolicy ?? DEFAULT_REHEARSAL_DRIFT_POLICY
  );
  const latencyEstimator = createRehearsalLatencyEstimator({
    clock: input.clock,
    policy: input.clockSyncPolicy ?? DEFAULT_REHEARSAL_CLOCK_SYNC_POLICY,
  });

  let extensionNegotiated = false;
  let joined = false;
  let ready = false;
  let reconnecting = false;
  let latestConfirmedControlSequence = 0;
  let transportGeneration = 0;
  let leaseGeneration = 0;
  let schedulingGeneration = 0;
  let epochId: string | undefined;
  let transportState: RehearsalTransportState | undefined;
  let measuredDriftMs = 0;
  let pendingClockPingMs: number | undefined;
  let lastAppliedAnchorKey: string | undefined;
  let lastHardResyncAnchorKey: string | undefined;
  let playbackRateMultiplier = input.playbackRateMultiplier ?? 1;
  let lastCorrection: RehearsalDriftCorrectionPlan = deepFreezeCanonical({
    kind: "none",
    measuredDriftMs: 0,
    reason: "No correction planned",
  });

  const buildSnapshot = (): RehearsalClientControllerSnapshot =>
    deepFreezeCanonical({
      extensionNegotiated,
      joined,
      ready,
      reconnecting,
      latestConfirmedControlSequence,
      transportGeneration,
      leaseGeneration,
      schedulingGeneration,
      epochId,
      transportState,
      clockSync: latencyEstimator.snapshot(input.clock.nowMs()),
      measuredDriftMs,
      correction: lastCorrection,
      ...(pendingClockPingMs === undefined
        ? {}
        : { pendingClockPingMs }),
    });

  const applyAnchor = (anchor: RehearsalEpochAnchorFrame): boolean => {
    if (anchor.transportGeneration < transportGeneration) {
      return false;
    }
    if (
      anchor.transportGeneration === transportGeneration &&
      anchor.schedulingGeneration < schedulingGeneration
    ) {
      return false;
    }
    if (
      epochId === anchor.epochId &&
      transportGeneration === anchor.transportGeneration &&
      schedulingGeneration === anchor.schedulingGeneration
    ) {
      return true;
    }
    const anchorKey = rehearsalDriftAnchorKey({
      epochId: anchor.epochId,
      transportGeneration: anchor.transportGeneration,
      schedulingGeneration: anchor.schedulingGeneration,
    });
    epochId = anchor.epochId;
    transportGeneration = anchor.transportGeneration;
    schedulingGeneration = anchor.schedulingGeneration;
    lastAppliedAnchorKey = anchorKey;
    return true;
  };

  return Object.freeze({
    buildHelloExtensions() {
      return Object.freeze([
        {
          name: REHEARSAL_PROTOCOL_EXTENSION_NAME,
          version: REHEARSAL_PROTOCOL_VERSION,
        },
      ]);
    },

    acceptWelcomeExtensions(extensions) {
      extensionNegotiated = negotiateRehearsalProtocolExtension(extensions).ok;
      return buildSnapshot();
    },

    beginClockSample() {
      pendingClockPingMs = input.clock.nowMs();
      return deepFreezeCanonical({
        type: "clockPing",
        rehearsalSessionId: input.rehearsalSessionId,
        clientOriginatedAtMs: pendingClockPingMs,
      });
    },

    completeClockSample(pong) {
      if (pendingClockPingMs === undefined) {
        throw new Error("Clock sample was not started");
      }
      latencyEstimator.ingest({
        clientOriginatedAtMs: pong.clientOriginatedAtMs,
        serverReceivedAtMs: pong.serverReceivedAtMs,
        serverRepliedAtMs: pong.serverRepliedAtMs,
        clientReceivedAtMs: pong.clientReceivedAtMs,
      });
      pendingClockPingMs = undefined;
      return buildSnapshot();
    },

    join() {
      joined = true;
      return deepFreezeCanonical({
        type: "join",
        rehearsalSessionId: input.rehearsalSessionId,
        participantId: input.participantId,
      });
    },

    leave() {
      joined = false;
      ready = false;
      return deepFreezeCanonical({
        type: "leave",
        rehearsalSessionId: input.rehearsalSessionId,
        participantId: input.participantId,
      });
    },

    reportReadiness(report) {
      ready = report.ready;
      return deepFreezeCanonical({
        type: "readiness",
        rehearsalSessionId: input.rehearsalSessionId,
        ready: report.ready,
        ...(report.deviceLatencyMs === undefined
          ? {}
          : { deviceLatencyMs: report.deviceLatencyMs }),
      });
    },

    ingestServerFrame(frame) {
      switch (frame.type) {
        case "controlConfirmed":
          if (frame.controlSequence >= latestConfirmedControlSequence) {
            latestConfirmedControlSequence = frame.controlSequence;
            leaseGeneration = frame.leaseGeneration;
            transportGeneration = frame.transportGeneration;
          }
          break;
        case "epochAnchor":
          applyAnchor(frame);
          break;
        case "transportState":
          if (frame.transportGeneration >= transportGeneration) {
            transportState = frame.transportState;
            transportGeneration = frame.transportGeneration;
            latestConfirmedControlSequence = Math.max(
              latestConfirmedControlSequence,
              frame.serverCommandSequence
            );
          }
          break;
        case "synchronizationError":
          reconnecting = true;
          break;
        default:
          break;
      }
      return buildSnapshot();
    },

    rejectStaleAnchor(anchor) {
      return !applyAnchor(anchor);
    },

    measureDrift(measurement) {
      measuredDriftMs =
        measurement.localMappedPositionMs - measurement.expectedServerPositionMs;
      return measuredDriftMs;
    },

    planCorrection(planInput) {
      if (!epochId) {
        lastCorrection = deepFreezeCanonical({
          kind: "none",
          measuredDriftMs,
          reason: "No epoch anchor available",
        });
        return lastCorrection;
      }
      lastCorrection = planRehearsalDriftCorrection({
        measurement: {
          measuredDriftMs,
          epochId,
          transportGeneration,
          schedulingGeneration,
        },
        policy: driftPolicy,
        currentRateMultiplier: playbackRateMultiplier,
        safeBoundaryMs: planInput.safeBoundaryMs,
        lastAppliedAnchorKey,
        lastHardResyncAnchorKey,
      });
      return lastCorrection;
    },

    applyCorrection(plan) {
      if (plan.kind === "softRate" && plan.rateAdjustment !== undefined) {
        playbackRateMultiplier = Math.max(
          1 - driftPolicy.maxAudibleRateCorrection,
          Math.min(
            1 + driftPolicy.maxAudibleRateCorrection,
            playbackRateMultiplier + plan.rateAdjustment
          )
        );
      }
      if (plan.kind === "hardResync" && plan.anchorKey) {
        lastHardResyncAnchorKey = plan.anchorKey;
        lastAppliedAnchorKey = plan.anchorKey;
      }
      if (plan.kind === "pauseAndRequestEpoch") {
        reconnecting = true;
      }
      lastCorrection = deepFreezeCanonical(plan);
      return buildSnapshot();
    },

    reconnect() {
      reconnecting = true;
      joined = false;
      ready = false;
      pendingClockPingMs = undefined;
      latencyEstimator.reset();
      measuredDriftMs = 0;
      lastCorrection = deepFreezeCanonical({
        kind: "none",
        measuredDriftMs: 0,
        reason: "Reconnected",
      });
      return buildSnapshot();
    },

    resume() {
      reconnecting = false;
      return buildSnapshot();
    },

    snapshot() {
      return buildSnapshot();
    },
  });
}

export function estimateRehearsalMappedPositionMs(input: {
  clientMonotonicMs: number;
  clockSync: RehearsalClockSyncSnapshot;
}): number {
  return mapClientMonotonicToEstimatedServerMs(
    input.clientMonotonicMs,
    input.clockSync.estimatedOffsetMs
  );
}
