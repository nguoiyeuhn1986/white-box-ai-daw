/**
 * Phase 11.2 — Server rehearsal collaboration barrel.
 */

export {
  createFakeCollaborationMonotonicClock,
  FakeCollaborationMonotonicClock,
  createRehearsalTransportEpoch,
  nextRehearsalSchedulingGeneration,
  nextRehearsalTransportGeneration,
  rehearsalEpochPinsEqual,
  validateRehearsalEpochPins,
  type CollaborationMonotonicClock,
  type RehearsalEpochPins,
  type RehearsalPositionDomain,
  type RehearsalTransportEpoch,
} from "./transportEpoch";

export {
  createAuthoritativeRehearsalClock,
  resolveRehearsalMusicalPosition,
  rehearsalClockUsesMonotonicSchedulingOnly,
  type AuthoritativeRehearsalClock,
  type RehearsalClockCommand,
  type RehearsalClockErrorCode,
  type RehearsalClockResult,
  type RehearsalMusicalTimingContext,
  type RehearsalResolvedPosition,
} from "./authoritativeClock";
