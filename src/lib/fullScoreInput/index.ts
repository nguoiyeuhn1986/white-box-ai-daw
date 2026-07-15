/**
 * Phase 3C.4 — Full Score input session + staff/voice routing for command construction.
 *
 * Ephemeral session state and pure routing helpers. No React wiring.
 * No Full Score surface-policy change. No caret advancement changes.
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
  FULL_SCORE_INPUT_ROUTING_DIAGNOSTIC_CODES,
  type FullScoreInputRoutingDiagnosticCode,
} from "./routingDiagnostics";

export {
  FULL_SCORE_INPUT_GRID_DIAGNOSTIC_CODES,
  type FullScoreInputGridDiagnosticCode,
  type FullScoreInputGridDiagnostic,
} from "./gridDiagnostics";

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

export {
  resolveFullScoreInputRouting,
  type FullScoreInputRoutingDocument,
  type FullScoreInputStickyContext,
  type FullScoreInputStaffOrigin,
  type FullScoreInputVoiceOrigin,
  type FullScoreInputRoutingResult,
  type ResolveFullScoreInputRoutingInput,
} from "./resolveInputRouting";

export {
  buildInsertFullScoreNotePayload,
  resolveAndBuildInsertFullScoreNotePayload,
  buildInsertFullScoreChordPayload,
  resolveAndBuildInsertFullScoreChordPayload,
  type BuildInsertFullScoreNotePayloadInput,
  type BuildInsertFullScoreNotePayloadResult,
  type BuildInsertFullScoreChordPayloadInput,
  type BuildInsertFullScoreChordPayloadResult,
  type BuildInsertFullScoreChordMemberInput,
} from "./buildInsertCommands";

export {
  fullScoreDurationToWholeNoteOffset,
  deriveFullScoreInputGridFromDuration,
  normalizeFullScoreInputPosition,
  snapFullScoreInputPosition,
  resolveNextInputMeasurePosition,
  advanceFullScoreCaretAfterInput,
  isExactMeasureEndAdvance,
  type FullScoreMeasureCatalogEntry,
  type NormalizeFullScoreInputPositionInput,
  type NormalizeFullScoreInputPositionResult,
  type SnapFullScoreInputPositionInput,
  type SnapFullScoreInputPositionResult,
  type ResolveNextInputMeasurePositionInput,
  type ResolveNextInputMeasurePositionResult,
  type AdvanceFullScoreCaretAfterInputInput,
  type AdvanceFullScoreCaretAfterInputResult,
} from "./inputGrid";

export {
  coordinateFullScorePostInput,
  type CoordinateFullScorePostInputInput,
  type CoordinateFullScorePostInputResult,
} from "./postInputCoordination";
