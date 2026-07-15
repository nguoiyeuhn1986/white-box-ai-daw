/**
 * Phase 3B.1–3B.2 — Full Score interaction contracts + hit-test index.
 *
 * Pure TypeScript selection/caret contracts and system-local hit geometry.
 * No selection UI behavior. No Full Score editing.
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
