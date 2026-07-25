/**
 * Phase 11.7 — Rehearsal playback bridge exports.
 */

export {
  DEFAULT_REHEARSAL_SCHEDULING_POLICY,
  boundRehearsalCorrectionMultiplier,
  computePlaybackTempoMapFingerprint,
  mapServerTargetToLocalAudioSeconds,
  planRehearsalCorrectionCommands,
  planRehearsalTransportCommand,
  rehearsalPlaybackPinsMatchStack,
  validateRehearsalSchedulingPolicy,
  type RehearsalClockEstimator,
  type RehearsalPlaybackCommand,
  type RehearsalPlaybackCommandKind,
  type RehearsalPlaybackEpochPins,
  type RehearsalSchedulingPolicy,
  type RehearsalTransportDirectiveKind,
} from "./rehearsalScheduling";

export {
  createRehearsalPlaybackBridge,
  rehearsalPlaybackBridgeUsesPhase6SchedulerOnly,
  type RehearsalPlaybackBridge,
  type RehearsalPlaybackBridgeSnapshot,
  type RehearsalPlaybackBridgeTickResult,
  type RehearsalPlaybackStack,
} from "./rehearsalPlaybackBridge";
