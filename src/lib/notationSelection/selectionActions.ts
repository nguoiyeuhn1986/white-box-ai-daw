/**
 * Phase 3G.1 — Pure canonical notation selection actions.
 */

import type { FullScoreSelectionState } from "@/lib/fullScoreInteraction/types";
import { createEmptyFullScoreSelection } from "@/lib/fullScoreInteraction/selection";
import type { CanonicalNotationSelection } from "./types";
import { isMarkOrRelationSelection } from "./converters";

export type FullScoreNotationSelectionState = {
  /** Canonical relation/mark selection. Mutually exclusive with note selection. */
  notationSelection: CanonicalNotationSelection | null;
  /** Existing note/chord/range selection from Phase 3B. */
  entitySelection: FullScoreSelectionState;
};

export function createEmptyFullScoreNotationSelectionState(): FullScoreNotationSelectionState {
  return Object.freeze({
    notationSelection: null,
    entitySelection: createEmptyFullScoreSelection(),
  });
}

export function selectCanonicalNotationMark(
  state: Readonly<FullScoreNotationSelectionState>,
  selection: CanonicalNotationSelection
): FullScoreNotationSelectionState {
  if (!isMarkOrRelationSelection(selection)) {
    return state as FullScoreNotationSelectionState;
  }
  return Object.freeze({
    notationSelection: selection,
    entitySelection: createEmptyFullScoreSelection(),
  });
}

export function clearCanonicalNotationSelection(
  state: Readonly<FullScoreNotationSelectionState>
): FullScoreNotationSelectionState {
  if (!state.notationSelection) return state as FullScoreNotationSelectionState;
  return Object.freeze({
    notationSelection: null,
    entitySelection: state.entitySelection,
  });
}

export function selectFullScoreEntityWithCanonicalClear(
  state: Readonly<FullScoreNotationSelectionState>,
  entitySelection: FullScoreSelectionState
): FullScoreNotationSelectionState {
  return Object.freeze({
    notationSelection: null,
    entitySelection,
  });
}

export function resetFullScoreNotationSelectionForNewDocument(): FullScoreNotationSelectionState {
  return createEmptyFullScoreNotationSelectionState();
}
