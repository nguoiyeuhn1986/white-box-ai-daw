/**
 * Phase 3C.4 — Full Score input session + staff/voice routing for command construction.
 * Phase 3C.5–3C.7 — Grid, UI wiring, history/invalidation/Current Part sync.
 *
 * Ephemeral session state and pure helpers. Limited Full Score surface allowlist only.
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
  fullScoreDurationFitsWithinCapacity,
  fullScoreDurationFitsWithinMeasure,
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

export {
  FULL_SCORE_LIMITED_INPUT_STATUS,
  FULL_SCORE_NAVIGATION_STATUS_SUFFIX,
  canActivateFullScoreInputMode,
  formatFullScoreLimitedInputStatus,
  resolveFullScoreEscapeAction,
  shouldBlockFullScoreInputShortcut,
  type FullScoreUiInteractionMode,
} from "./inputMode";

export {
  createEmptyFullScoreChordPreview,
  accumulateFullScoreChordPreviewPitch,
  cancelFullScoreChordPreview,
  canCommitFullScoreChordPreview,
  type FullScoreChordPreviewState,
} from "./chordPreview";

export {
  isFullScoreInputAllowedShortcut,
  parseFullScorePitchEntryKey,
  parseFullScoreDurationKey,
  notationDurationToFullScoreBase,
} from "./keyboardPolicy";

export {
  buildFullScoreNoteInputPlan,
  buildFullScoreChordInputPlan,
  applyFullScorePostInputUi,
  type BuildFullScoreNoteInputPlanInput,
  type FullScoreNoteInputPlan,
  type BuildFullScoreChordInputPlanInput,
  type FullScoreChordInputPlan,
  type ApplyFullScorePostInputUiInput,
} from "./noteInputController";

export {
  commitFullScoreNoteInput,
  commitFullScoreChordInput,
  mintFullScoreInputNoteId,
  defaultMeasureCatalogFromTimeline,
  type CommitFullScoreNoteInputInput,
  type CommitFullScoreChordInputInput,
  type CommitFullScoreInputResult,
} from "./commitFullScoreInput";

export {
  getFullScoreInputUiSnapshot,
  getFullScoreInputUiServerSnapshot,
  subscribeFullScoreInputUi,
  resetFullScoreInputUiForTests,
  syncFullScoreInputSessionFromCaret,
  enterFullScoreInputMode,
  enterFullScoreInputModeFromAuthority,
  exitFullScoreInputMode,
  setFullScoreInputEntryMode,
  setFullScoreInputDuration,
  setFullScoreInputDurationFromNotation,
  accumulateFullScoreChordPitch,
  cancelFullScoreChordPreviewAction,
  setFullScoreInputDiagnostic,
  setFullScoreInputPitchOctave,
  replaceFullScoreInputSession,
  type FullScoreInputUiSnapshot,
} from "./inputSessionStore";

export {
  insertFullScoreNoteViaStore,
  insertFullScoreRestViaStore,
  commitFullScoreChordViaStore,
  type FullScoreInputStoreHooks,
} from "./applyFullScoreInputToStore";

export {
  resolveFullScoreInputAuthorityTarget,
  type FullScoreInputAuthorityTarget,
} from "./selectionAuthorityTarget";

export {
  FULL_SCORE_INPUT_HISTORY_DIAGNOSTIC_CODES,
  type FullScoreInputHistoryDiagnosticCode,
  type FullScoreInputHistoryDiagnostic,
} from "./historyDiagnostics";

export {
  buildFullScoreInputSystemMapping,
  editInvalidationPlanToSystemCachePlan,
  createSystemCacheEditSideEffectAdapter,
  verifyFullScoreInputHistoryShape,
  verifyFullScoreInputRoutingRestored,
  verifyFullScoreInputCurrentPartSync,
  verifyFullScoreInputDerivedScoreEvents,
  verifyFullScoreInputCacheInvalidated,
  deriveFullScoreInputInvalidationPlan,
  assertNoInvalidationForInputSessionChange,
  reconcileFullScoreUiAfterHistoryRestore,
  assertSingleCanonicalNoteSource,
  type ReconcileFullScoreUiAfterHistoryInput,
  type ReconcileFullScoreUiAfterHistoryResult,
} from "./historySync";

export {
  recordFullScoreInputHistoryApplied,
  notifyFullScoreInputHistoryUndo,
  notifyFullScoreInputHistoryRedo,
  resetFullScoreInputHistoryBridgeForTests,
  getFullScoreInputHistoryBridgePastLength,
  getFullScoreInputHistoryBridgeFutureLength,
  peekFullScoreInputHistoryBridgeRevision,
  type FullScoreInputHistoryBridgeEntry,
} from "./historyBridge";
