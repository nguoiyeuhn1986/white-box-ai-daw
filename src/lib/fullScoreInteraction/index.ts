/**
 * Phase 3B.1–3B.8 — Full Score interaction: selection, hit-test, range, caret,
 * overlay, read-only policy, and integration gate.
 *
 * Ephemeral read-only interaction. No Full Score mutation. No Phase 3C.
 */

export type {
  FullScoreSelectionMode,
  FullScoreMusicalPosition,
  FullScoreEntityRef,
  FullScoreSelectionRange,
  FullScoreSelectionState,
  FullScoreCaretState,
  FullScoreSelectionUniverse,
} from "./types";

export {
  createEmptyFullScoreSelection,
  createHiddenFullScoreCaret,
  normalizeFullScoreEntityRef,
  normalizeFullScoreSelectionRange,
  pruneMissingFullScoreSelection,
  compareFullScoreMusicalPositions,
  bumpFullScoreSelectionRevision,
} from "./selection";

export {
  resolveFullScoreSelectionAuthority,
  resolveFullScoreInputSelectionAuthority,
  assertFullScoreSelectionAuthority,
  assertFullScoreVisibleIdentity,
  type FullScoreSelectionAuthority,
} from "./selectionAuthority";

export type {
  Rect,
  FullScoreHitEntityType,
  FullScoreHitBox,
  FullScoreSystemHitIndex,
  FullScoreViewMode,
  FullScoreLayoutRevisionInput,
  FullScorePaintGeometryRecord,
  FullScoreHitTestResult,
  FullScoreMountedHitIndexes,
  FullScoreHitIndexMetrics,
} from "./hitTestTypes";

export {
  FULL_SCORE_HIT_DIAGNOSTIC_CODES,
  type FullScoreHitDiagnosticCode,
  type FullScoreHitDiagnostic,
} from "./hitDiagnostics";

export {
  FULL_SCORE_HIT_PRIORITY,
  isValidRect,
  pointInRect,
  rectArea,
  buildFullScoreLayoutRevision,
  paintGeometryToHitBox,
  fullScoreHitDataAttributes,
  buildFullScoreSystemHitIndex,
  hitTestFullScorePoint,
  mergeMountedSystemHitIndexes,
  removeUnmountedSystemHitIndex,
  createEmptyMountedHitIndexes,
  createFullScoreHitIndexMetrics,
  validateFullScoreHitIndex,
  hitTestMountedFullScorePoint,
  unmountedSystemDiagnostic,
  type BuildFullScoreSystemHitIndexInput,
} from "./hitIndex";

export {
  stampFullScoreHitLayer,
  clearFullScoreHitLayer,
} from "./hitLayerDom";

export {
  selectFullScoreEntity,
  toggleFullScoreEntity,
  selectFullScoreChord,
  clearFullScoreSelection,
  reconcileFullScoreSelection,
  countSelectedFullScoreNotes,
  fullScoreEntityKey,
  resetFullScoreSelectionForNewDocument,
} from "./selectionActions";

export {
  buildFullScoreChordEntity,
  groupNotesIntoFullScoreChords,
  fullScoreChordGroupKey,
} from "./chordIdentity";

export {
  applyFullScorePointerHit,
  isFullScoreClearSelectionKey,
  isFullScoreBlockedMutationKey,
  classifyFullScoreBlockedMutationKey,
  type FullScorePointerModifiers,
  type ApplyFullScorePointerHitOptions,
} from "./pointerPolicy";

export {
  formatFullScoreSelectionStatus,
  FULL_SCORE_READ_ONLY_STATUS_SUFFIX,
} from "./selectionStatus";

export type {
  FullScoreStaffTopologyEntry,
  FullScoreRangeNote,
  FullScoreRangeUniverse,
  FullScoreDerivedRangeSelection,
} from "./rangeSelection";

export {
  compareFullScoreRangeEndpoints,
  normalizeFullScoreSelectionRangeWithOrder,
  resolveStaffsInVerticalRange,
  resolveNotesInFullScoreRange,
  deriveFullScoreRangeSelection,
  normalizeFullScoreRangeSelection,
  extendFullScoreSelectionFromAnchor,
  buildFullScoreWholeMeasureRange,
  buildFullScoreStaffMeasureRange,
  buildFullScoreRangeFromEndpoints,
  reconcileRangeAfterScoreChange,
  FULL_SCORE_RANGE_POSITION_START,
  FULL_SCORE_RANGE_POSITION_END,
} from "./rangeSelection";

export {
  FULL_SCORE_DRAG_SELECT_THRESHOLD_PX,
  beginFullScoreDragSelect,
  updateFullScoreDragSelect,
  dragSelectContentRect,
  musicalPositionFromFullScoreHit,
  commitFullScoreDragSelect,
  shouldBlockFullScoreDragSelect,
  type FullScoreDragSelectSession,
} from "./dragSelect";

export { buildFullScoreRangeUniverse } from "./buildRangeUniverse";

export type {
  FullScoreCaretNavCommand,
  FullScoreScrollRequest,
  FullScoreCaretNavResult,
} from "./caretNavigation";

export {
  createVisibleFullScoreCaret,
  hideFullScoreCaret,
  caretFromMusicalPosition,
  caretFromFullScoreEntity,
  musicalPositionFromCaret,
  navigateFullScoreCaret,
  reconcileFullScoreCaret,
  applyFullScoreEscape,
  clearRangeExtensionFocus,
  extendRangeWithCaretNavigation,
  matchFullScoreCaretNavKey,
} from "./caretNavigation";

export { formatFullScoreCaretStatus } from "./caretStatus";

export {
  getFullScoreInteractionSnapshot,
  getFullScoreInteractionServerSnapshot,
  subscribeFullScoreInteraction,
  resetFullScoreInteractionForTests,
  selectFullScoreEntityAction,
  toggleFullScoreEntityAction,
  selectFullScoreChordAction,
  clearFullScoreSelectionAction,
  reconcileFullScoreSelectionAction,
  selectFullScoreNotationMarkAction,
  clearFullScoreNotationSelectionAction,
  reconcileFullScoreNotationSelectionAction,
  setFullScoreScoreDocumentKey,
  setFullScoreHitViewContext,
  setFullScoreRangeUniverse,
  selectFullScoreRangeAction,
  replaceFullScoreSystemHitIndex,
  publishFullScoreSystemHitIndex,
  publishFullScoreSystemMarkHitIndex,
  removeFullScoreSystemHitIndex,
  hitTestFullScoreInteractionPoint,
  applyFullScorePointerSelect,
  beginFullScoreDragSelectAction,
  updateFullScoreDragSelectAction,
  commitFullScoreDragSelectAction,
  cancelFullScoreDragSelectAction,
  navigateFullScoreCaretAction,
  selectFullScoreEventAtCaretAction,
  applyFullScoreEscapeAction,
  setFullScoreCaretAction,
  applyFullScoreInputPostResultAction,
  clearFullScoreScrollRequestAction,
  buildLayoutRevisionForSystem,
  type FullScoreInteractionSnapshot,
} from "./fullScoreInteractionStore";

export { estimateFullScorePaintGeometry } from "./estimatePaintGeometry";

export {
  publishEstimatedFullScoreSystemHitIndex,
  unpublishFullScoreSystemHitIndex,
} from "./publishHitIndex";

export type {
  FullScoreOverlayKind,
  FullScoreOverlayItem,
  ResolveFullScoreOverlayInput,
  FullScoreOverlayResolveResult,
} from "./overlayGeometry";

export {
  resolveFullScoreSelectionOverlay,
  countOffscreenSelectedNotes,
} from "./overlayGeometry";

export {
  createFullScoreOverlayMetrics,
  type FullScoreOverlayMetrics,
} from "./overlayMetrics";

export type { FullScoreCommandTarget } from "./commandTarget";

export {
  deriveFullScoreCommandTarget,
  assertFullScoreCommandTargetIsSemantic,
} from "./commandTarget";

export type {
  FullScoreMutationAttemptKind,
  FullScoreMutationRejection,
} from "./readOnlyMutationPolicy";

export {
  FULL_SCORE_READ_ONLY_MUTATION_MESSAGE,
  FULL_SCORE_READ_ONLY_FEEDBACK_COOLDOWN_MS,
  isFullScoreBlockedScoreShortcutAction,
  classifyFullScoreShortcutMutation,
  evaluateFullScoreMutationAttempt,
  canCommitCompositionInspectorEdit,
  canCommitFullScoreInspectorNoteEdit,
  canCommitFullScoreInspectorRelationEdit,
  canCommitFullScoreInspectorRhythmicEdit,
  canCommitFullScoreInspectorExpressiveEdit,
  canCommitFullScoreInspectorHairpinExpressionEdit,
  canCommitFullScoreInspectorPerformanceEdit,
  signalFullScoreReadOnlyMutation,
  getFullScoreReadOnlyFeedbackSnapshot,
  getFullScoreReadOnlyFeedbackServerSnapshot,
  subscribeFullScoreReadOnlyFeedback,
  resetFullScoreReadOnlyFeedbackForTests,
} from "./readOnlyMutationPolicy";
