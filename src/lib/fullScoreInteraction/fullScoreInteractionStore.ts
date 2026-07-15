/**
 * Phase 3B.3 — Ephemeral Full Score interaction store.
 *
 * Separate from Current Part selection. Not persisted, not in history,
 * not part of command bus / semantic revision / engraving cache.
 */

import type { SystemId } from "@/types/orchestralScore";
import {
  buildFullScoreLayoutRevision,
  createEmptyMountedHitIndexes,
  createFullScoreHitIndexMetrics,
  hitTestMountedFullScorePoint,
  mergeMountedSystemHitIndexes,
  removeUnmountedSystemHitIndex,
  type BuildFullScoreSystemHitIndexInput,
} from "./hitIndex";
import { buildFullScoreSystemHitIndex } from "./hitIndex";
import type {
  FullScoreHitIndexMetrics,
  FullScoreHitTestResult,
  FullScoreMountedHitIndexes,
  FullScoreSystemHitIndex,
  FullScoreViewMode,
} from "./hitTestTypes";
import { applyFullScorePointerHit } from "./pointerPolicy";
import {
  clearFullScoreSelection,
  reconcileFullScoreSelection,
  resetFullScoreSelectionForNewDocument,
  selectFullScoreChord,
  selectFullScoreEntity,
  toggleFullScoreEntity,
} from "./selectionActions";
import { createEmptyFullScoreSelection } from "./selection";
import type {
  FullScoreEntityRef,
  FullScoreSelectionState,
  FullScoreSelectionUniverse,
} from "./types";

export type FullScoreInteractionSnapshot = {
  selection: FullScoreSelectionState;
  /** Active score document identity; change clears selection. */
  scoreDocumentKey: string | null;
  mountedHits: FullScoreMountedHitIndexes;
  metrics: FullScoreHitIndexMetrics;
};

const listeners = new Set<() => void>();

let snapshot: FullScoreInteractionSnapshot = {
  selection: createEmptyFullScoreSelection(),
  scoreDocumentKey: null,
  mountedHits: createEmptyMountedHitIndexes({ viewMode: "continuous", zoom: 1 }),
  metrics: createFullScoreHitIndexMetrics(),
};

function emit(): void {
  listeners.forEach((listener) => listener());
}

function replaceSnapshot(next: FullScoreInteractionSnapshot): void {
  snapshot = next;
  emit();
}

export function getFullScoreInteractionSnapshot(): FullScoreInteractionSnapshot {
  return snapshot;
}

export function getFullScoreInteractionServerSnapshot(): FullScoreInteractionSnapshot {
  return {
    selection: createEmptyFullScoreSelection(),
    scoreDocumentKey: null,
    mountedHits: createEmptyMountedHitIndexes({ viewMode: "continuous", zoom: 1 }),
    metrics: createFullScoreHitIndexMetrics(),
  };
}

export function subscribeFullScoreInteraction(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function resetFullScoreInteractionForTests(): void {
  snapshot = {
    selection: createEmptyFullScoreSelection(),
    scoreDocumentKey: null,
    mountedHits: createEmptyMountedHitIndexes({ viewMode: "continuous", zoom: 1 }),
    metrics: createFullScoreHitIndexMetrics(),
  };
  emit();
}

export function selectFullScoreEntityAction(entity: FullScoreEntityRef): void {
  replaceSnapshot({
    ...snapshot,
    selection: selectFullScoreEntity(snapshot.selection, entity),
  });
}

export function toggleFullScoreEntityAction(entity: FullScoreEntityRef): void {
  replaceSnapshot({
    ...snapshot,
    selection: toggleFullScoreEntity(snapshot.selection, entity),
  });
}

export function selectFullScoreChordAction(
  chord: Extract<FullScoreEntityRef, { type: "chord" }>
): void {
  replaceSnapshot({
    ...snapshot,
    selection: selectFullScoreChord(snapshot.selection, chord),
  });
}

export function clearFullScoreSelectionAction(): void {
  replaceSnapshot({
    ...snapshot,
    selection: clearFullScoreSelection(snapshot.selection),
  });
}

export function reconcileFullScoreSelectionAction(
  universe: FullScoreSelectionUniverse
): void {
  replaceSnapshot({
    ...snapshot,
    selection: reconcileFullScoreSelection(snapshot.selection, universe),
  });
}

/**
 * When the active score document changes, clear Full Score selection.
 */
export function setFullScoreScoreDocumentKey(key: string | null): void {
  if (snapshot.scoreDocumentKey === key) return;
  replaceSnapshot({
    ...snapshot,
    scoreDocumentKey: key,
    selection: resetFullScoreSelectionForNewDocument(),
  });
}

export function setFullScoreHitViewContext(input: {
  viewMode: FullScoreViewMode;
  zoom: number;
}): void {
  const viewChanged =
    snapshot.mountedHits.viewMode !== input.viewMode ||
    snapshot.mountedHits.zoom !== input.zoom;
  if (!viewChanged) return;
  // Zoom / Page↔Continuous invalidate screen-space geometry.
  replaceSnapshot({
    ...snapshot,
    mountedHits: createEmptyMountedHitIndexes(input),
  });
}

export function replaceFullScoreSystemHitIndex(
  index: FullScoreSystemHitIndex,
  options: { viewMode?: FullScoreViewMode; zoom?: number } = {}
): void {
  const metrics = { ...snapshot.metrics };
  const mounted = mergeMountedSystemHitIndexes(snapshot.mountedHits, index, {
    viewMode: options.viewMode,
    zoom: options.zoom,
    metrics,
  });
  replaceSnapshot({
    ...snapshot,
    mountedHits: mounted,
    metrics,
  });
}

export function publishFullScoreSystemHitIndex(
  input: BuildFullScoreSystemHitIndexInput,
  options: { viewMode?: FullScoreViewMode; zoom?: number } = {}
): void {
  replaceFullScoreSystemHitIndex(buildFullScoreSystemHitIndex(input), options);
}

export function removeFullScoreSystemHitIndex(systemId: SystemId | string): void {
  const metrics = { ...snapshot.metrics };
  replaceSnapshot({
    ...snapshot,
    mountedHits: removeUnmountedSystemHitIndex(
      snapshot.mountedHits,
      systemId,
      metrics
    ),
    metrics,
  });
}

export function hitTestFullScoreInteractionPoint(
  x: number,
  y: number
): FullScoreHitTestResult | null {
  const metrics = { ...snapshot.metrics };
  const hit = hitTestMountedFullScorePoint(snapshot.mountedHits, x, y, {
    metrics,
  });
  snapshot = { ...snapshot, metrics };
  return hit;
}

export function applyFullScorePointerSelect(input: {
  x: number;
  y: number;
  additive: boolean;
  detail: number;
  shiftKey?: boolean;
}): FullScoreSelectionState {
  const hit = hitTestFullScoreInteractionPoint(input.x, input.y);
  const selection = applyFullScorePointerHit(snapshot.selection, hit, {
    additive: input.additive,
    detail: input.detail,
    shiftKey: input.shiftKey,
  });
  replaceSnapshot({ ...snapshot, selection });
  return selection;
}

export function buildLayoutRevisionForSystem(input: {
  systemId: string;
  contentHash?: string;
  layoutHash?: string;
  width: number;
  zoom: number;
  viewMode: FullScoreViewMode;
}): string {
  return buildFullScoreLayoutRevision(input);
}
