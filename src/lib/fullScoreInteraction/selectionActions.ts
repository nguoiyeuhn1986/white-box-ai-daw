/**
 * Phase 3B.3 — Pure Full Score note/chord selection actions.
 *
 * Ephemeral UI only. No history, semantic revision bus, engraving cache, or mutation.
 */

import type { NoteId } from "@/types/orchestralScore";
import {
  bumpFullScoreSelectionRevision,
  createEmptyFullScoreSelection,
  normalizeFullScoreEntityRef,
  pruneMissingFullScoreSelection,
} from "./selection";
import type {
  FullScoreEntityRef,
  FullScoreSelectionState,
  FullScoreSelectionUniverse,
} from "./types";

function entityKey(ref: FullScoreEntityRef): string {
  if (ref.type === "note") {
    return `note:${ref.noteId}`;
  }
  if (ref.type === "rest") {
    return `rest:${ref.eventId}`;
  }
  return `chord:${ref.noteIds.join(",")}|${ref.staffId}|${ref.measureId}|${ref.systemId}`;
}

function sameEntity(a: FullScoreEntityRef, b: FullScoreEntityRef): boolean {
  return entityKey(a) === entityKey(b);
}

function withEntities(
  prev: Readonly<FullScoreSelectionState>,
  entities: readonly FullScoreEntityRef[],
  mode: FullScoreSelectionState["mode"]
): FullScoreSelectionState {
  const selectedEntities = Object.freeze(
    entities.map((entity) => normalizeFullScoreEntityRef(entity))
  );
  const anchor = selectedEntities[0];
  const focus = selectedEntities[selectedEntities.length - 1];
  const next: FullScoreSelectionState = {
    mode: selectedEntities.length === 0 ? "none" : mode,
    selectedEntities,
    revision: prev.revision + 1,
  };
  if (anchor !== undefined) next.anchor = anchor;
  if (focus !== undefined) next.focus = focus;
  return Object.freeze(next);
}

/**
 * Replace selection with a single note or chord entity.
 */
export function selectFullScoreEntity(
  state: Readonly<FullScoreSelectionState>,
  entity: FullScoreEntityRef
): FullScoreSelectionState {
  const normalized = normalizeFullScoreEntityRef(entity);
  return withEntities(state, [normalized], normalized.type);
}

/**
 * Ctrl/Cmd toggle: remove if present, otherwise add.
 */
export function toggleFullScoreEntity(
  state: Readonly<FullScoreSelectionState>,
  entity: FullScoreEntityRef
): FullScoreSelectionState {
  const normalized = normalizeFullScoreEntityRef(entity);
  const exists = state.selectedEntities.some((entry) =>
    sameEntity(entry, normalized)
  );
  const nextEntities = exists
    ? state.selectedEntities.filter((entry) => !sameEntity(entry, normalized))
    : [...state.selectedEntities, normalized];

  const mode =
    nextEntities.length === 0
      ? "none"
      : nextEntities.every((entry) => entry.type === "chord")
        ? "chord"
        : nextEntities.every((entry) => entry.type === "rest")
          ? "rest"
          : "note";

  return withEntities(state, nextEntities, mode);
}

/**
 * Select a whole chord (normalized note ID order).
 */
export function selectFullScoreChord(
  state: Readonly<FullScoreSelectionState>,
  chord: Extract<FullScoreEntityRef, { type: "chord" }>
): FullScoreSelectionState {
  return selectFullScoreEntity(state, { ...chord, type: "chord" });
}

/**
 * Clear Full Score entity selection (Escape / empty click).
 */
export function clearFullScoreSelection(
  state: Readonly<FullScoreSelectionState>
): FullScoreSelectionState {
  if (
    state.mode === "none" &&
    state.selectedEntities.length === 0 &&
    state.anchor === undefined &&
    state.focus === undefined &&
    state.range === undefined
  ) {
    return state as FullScoreSelectionState;
  }
  const empty = createEmptyFullScoreSelection();
  return Object.freeze({
    ...empty,
    revision: state.revision + 1,
  });
}

/**
 * Prune against live universe after score changes. Does not clear solely
 * because a system virtualized out of view (omit systemIds from universe).
 */
export function reconcileFullScoreSelection(
  state: Readonly<FullScoreSelectionState>,
  universe: FullScoreSelectionUniverse
): FullScoreSelectionState {
  const pruned = pruneMissingFullScoreSelection(state, universe);
  if (pruned === state) return state as FullScoreSelectionState;

  // Normalize chord that lost members: single remaining note → note mode.
  if (
    pruned.selectedEntities.length === 1 &&
    pruned.selectedEntities[0]?.type === "chord" &&
    pruned.selectedEntities[0].noteIds.length === 1
  ) {
    const chord = pruned.selectedEntities[0];
    const note: FullScoreEntityRef = {
      type: "note",
      noteId: chord.noteIds[0] as NoteId,
      instrumentId: chord.instrumentId,
      staffId: chord.staffId,
      measureId: chord.measureId,
      systemId: chord.systemId,
    };
    return withEntities(pruned, [note], "note");
  }

  return pruned;
}

export function countSelectedFullScoreNotes(
  state: Readonly<FullScoreSelectionState>
): number {
  let count = 0;
  for (const entity of state.selectedEntities) {
    if (entity.type === "note") count += 1;
    else if (entity.type === "chord") count += entity.noteIds.length;
  }
  return count;
}

export { entityKey as fullScoreEntityKey, sameEntity as fullScoreEntitiesEqual };

export function resetFullScoreSelectionForNewDocument(): FullScoreSelectionState {
  return createEmptyFullScoreSelection();
}

/** Local revision bump helper re-export for store callers. */
export { bumpFullScoreSelectionRevision };
