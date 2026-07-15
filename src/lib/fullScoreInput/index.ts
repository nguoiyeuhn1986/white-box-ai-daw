/**
 * Phase 3C.1 — Full Score input session contracts.
 *
 * Ephemeral edit-session state only. No note/chord mutation handlers.
 * No Full Score surface-policy change. No React wiring. No Phase 3C.2.
 */

export type {
  FullScoreInputMode,
  FullScoreInputDurationBase,
  FullScoreInputDuration,
  FullScorePitchInput,
  FullScoreInputGrid,
  FullScoreEditSession,
  FullScoreInsertTarget,
  FullScoreInputSessionUniverse,
} from "./types";

export {
  FULL_SCORE_INPUT_DIAGNOSTIC_CODES,
  type FullScoreInputDiagnosticCode,
  type FullScoreInputDiagnostic,
} from "./diagnostics";

export {
  createInactiveFullScoreEditSession,
  createFullScoreEditSession,
  updateFullScoreInputTarget,
  normalizeFullScoreInputDuration,
  validateFullScoreEditSession,
  reconcileFullScoreEditSession,
  deriveInsertTargetFromCaret,
  resetFullScoreEditSessionForNewDocument,
  requireFullScoreInputCaret,
} from "./session";

export {
  fullScoreDurationToNotation,
  fullScoreDurationToBeats,
  fullScorePitchToString,
  fullScorePositionToBeatInMeasure,
  fullScoreAbsoluteBeat,
} from "./durationPitch";
