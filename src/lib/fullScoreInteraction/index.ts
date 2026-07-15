/**
 * Phase 3B.1 — Full Score interaction contracts (selection / caret).
 *
 * Pure TypeScript only. No pointer handlers. No Full Score editing.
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
