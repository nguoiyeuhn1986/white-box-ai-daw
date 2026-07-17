/**
 * Phase 3G.1 — Unified canonical notation selection model.
 *
 * Shared contracts for Current Part and Full Score relation/mark selection.
 * No mutation commands. No editing controls.
 */

export type {
  NotationSelectionSurface,
  CanonicalRelationType,
  CanonicalNoteSelection,
  CanonicalChordSelection,
  CanonicalRangeSelection,
  CanonicalRelationSelection,
  CanonicalExpressiveMarkSelection,
  CanonicalPerformanceMarkSelection,
  CanonicalNotationSelection,
  CanonicalNotationHitResult,
  CanonicalNotationSelectionUniverse,
} from "./types";

export {
  NOTATION_SELECTION_DIAGNOSTIC_CODES,
  type NotationSelectionDiagnosticCode,
  type NotationSelectionDiagnostic,
} from "./diagnostics";

export {
  NOTATION_HIT_PRIORITY,
  priorityForExpressiveMarkType,
  priorityForPerformanceMarkType,
  priorityForCanonicalSelection,
  compareCanonicalHitPriority,
} from "./priority";

export {
  canonicalRelationToPartSelection,
  partRelationToCanonical,
  partExpressiveMarkToCanonical,
  canonicalExpressiveMarkToPart,
  partPerformanceMarkToCanonical,
  canonicalPerformanceMarkToPart,
  canonicalToPartNotationSelections,
  relationHitToCanonical,
  canonicalSelectionKey,
  isMarkOrRelationSelection,
} from "./converters";

export {
  revalidateCanonicalNotationSelection,
  clearCanonicalSelectionOnSurfaceChange,
  selectionSurvivesLayoutChange,
  validateCanonicalHitFragment,
  detectHitPriorityConflict,
} from "./lifecycle";

export {
  type NotationMarkPaintRecord,
  type NotationMarkSystemHitIndex,
  type MountedNotationMarkHitIndexes,
  resetNotationMarkFragmentCounterForTests,
  buildNotationMarkSystemHitIndex,
  buildLayoutRevisionForMarkSystem,
  createEmptyMountedMarkHitIndexes,
  mergeMountedMarkSystemHitIndex,
  removeUnmountedMarkSystemHitIndex,
  hitTestMountedNotationMarkPoint,
  collectMarkFragmentsForCanonicalId,
  markPaintRecord,
} from "./markHitIndex";

export {
  resolvePartCanonicalPointerHit,
  resolveFullScoreCanonicalPointerHit,
  canonicalHitToNotationSelection,
  isStaffBackgroundCanonicalHit,
} from "./pointerResolve";

export {
  type FullScoreNotationSelectionState,
  createEmptyFullScoreNotationSelectionState,
  selectCanonicalNotationMark,
  clearCanonicalNotationSelection,
  selectFullScoreEntityWithCanonicalClear,
  resetFullScoreNotationSelectionForNewDocument,
} from "./selectionActions";
