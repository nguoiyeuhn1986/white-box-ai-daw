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
  selectFullScoreChord,
  selectFullScoreEntity,
  toggleFullScoreEntity,
} from "./selectionActions";
import { createEmptyFullScoreSelection } from "./selection";
import type {
  FullScoreCaretState,
  FullScoreEntityRef,
  FullScoreSelectionState,
  FullScoreSelectionUniverse,
} from "./types";
import type { FullScoreRangeUniverse } from "./rangeSelection";
import {
  normalizeFullScoreRangeSelection,
  reconcileRangeAfterScoreChange,
} from "./rangeSelection";
import type { FullScoreDragSelectSession } from "./dragSelect";
import {
  beginFullScoreDragSelect,
  commitFullScoreDragSelect,
  musicalPositionFromFullScoreHit,
  updateFullScoreDragSelect,
} from "./dragSelect";
import type {
  FullScoreCaretNavCommand,
  FullScoreScrollRequest,
} from "./caretNavigation";
import {
  applyFullScoreEscape,
  caretFromFullScoreEntity,
  clearRangeExtensionFocus,
  createVisibleFullScoreCaret,
  extendRangeWithCaretNavigation,
  navigateFullScoreCaret,
  reconcileFullScoreCaret,
} from "./caretNavigation";
import { resetFullScoreReadOnlyFeedbackForTests } from "./readOnlyMutationPolicy";
import {
  exitFullScoreInputMode,
  getFullScoreInputUiSnapshot,
  resetFullScoreInputUiForTests,
} from "@/lib/fullScoreInput/inputSessionStore";
import { resolveFullScoreEscapeAction } from "@/lib/fullScoreInput/inputMode";
import type { CanonicalNotationSelection } from "@/lib/notationSelection/types";
import type { MountedNotationMarkHitIndexes } from "@/lib/notationSelection/markHitIndex";
import {
  buildNotationMarkSystemHitIndex,
  createEmptyMountedMarkHitIndexes,
  mergeMountedMarkSystemHitIndex,
  removeUnmountedMarkSystemHitIndex,
  type NotationMarkPaintRecord,
} from "@/lib/notationSelection/markHitIndex";
import {
  clearCanonicalNotationSelection,
  resetFullScoreNotationSelectionForNewDocument,
  selectCanonicalNotationMark,
  selectFullScoreEntityWithCanonicalClear,
} from "@/lib/notationSelection/selectionActions";
import {
  isMarkOrRelationSelection,
} from "@/lib/notationSelection/converters";
import {
  isStaffBackgroundCanonicalHit,
  resolveFullScoreCanonicalPointerHit,
} from "@/lib/notationSelection/pointerResolve";
import { revalidateCanonicalNotationSelection } from "@/lib/notationSelection/lifecycle";
import type { CanonicalNotationSelectionUniverse } from "@/lib/notationSelection/types";

export type FullScoreInteractionSnapshot = {
  selection: FullScoreSelectionState;
  /** Phase 3G.1 — canonical relation/mark selection (shared model with Current Part). */
  notationSelection: CanonicalNotationSelection | null;
  /** Active score document identity; change clears selection. */
  scoreDocumentKey: string | null;
  mountedHits: FullScoreMountedHitIndexes;
  mountedMarkHits: MountedNotationMarkHitIndexes;
  metrics: FullScoreHitIndexMetrics;
  /** Topology + notes for range resolution (may include unmounted systems). */
  rangeUniverse: FullScoreRangeUniverse | null;
  dragSelect: FullScoreDragSelectSession | null;
  caret: FullScoreCaretState | null;
  scrollRequest: FullScoreScrollRequest | null;
};

const listeners = new Set<() => void>();

let snapshot: FullScoreInteractionSnapshot = {
  selection: createEmptyFullScoreSelection(),
  notationSelection: null,
  scoreDocumentKey: null,
  mountedHits: createEmptyMountedHitIndexes({ viewMode: "continuous", zoom: 1 }),
  mountedMarkHits: createEmptyMountedMarkHitIndexes({
    viewMode: "continuous",
    zoom: 1,
  }),
  metrics: createFullScoreHitIndexMetrics(),
  rangeUniverse: null,
  dragSelect: null,
  caret: null,
  scrollRequest: null,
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

const serverSnapshot: FullScoreInteractionSnapshot = {
  selection: createEmptyFullScoreSelection(),
  notationSelection: null,
  scoreDocumentKey: null,
  mountedHits: createEmptyMountedHitIndexes({ viewMode: "continuous", zoom: 1 }),
  mountedMarkHits: createEmptyMountedMarkHitIndexes({
    viewMode: "continuous",
    zoom: 1,
  }),
  metrics: createFullScoreHitIndexMetrics(),
  rangeUniverse: null,
  dragSelect: null,
  caret: null,
  scrollRequest: null,
};

export function getFullScoreInteractionServerSnapshot(): FullScoreInteractionSnapshot {
  return serverSnapshot;
}

export function subscribeFullScoreInteraction(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function resetFullScoreInteractionForTests(): void {
  snapshot = {
    selection: createEmptyFullScoreSelection(),
    notationSelection: null,
    scoreDocumentKey: null,
    mountedHits: createEmptyMountedHitIndexes({ viewMode: "continuous", zoom: 1 }),
    mountedMarkHits: createEmptyMountedMarkHitIndexes({
      viewMode: "continuous",
      zoom: 1,
    }),
    metrics: createFullScoreHitIndexMetrics(),
    rangeUniverse: null,
    dragSelect: null,
    caret: null,
    scrollRequest: null,
  };
  emit();
  resetFullScoreReadOnlyFeedbackForTests();
  resetFullScoreInputUiForTests();
}

export function selectFullScoreEntityAction(entity: FullScoreEntityRef): void {
  replaceSnapshot({
    ...snapshot,
    selection: selectFullScoreEntity(snapshot.selection, entity),
    caret: caretFromFullScoreEntity(entity),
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
    notationSelection: null,
  });
}

export function selectFullScoreNotationMarkAction(
  selection: CanonicalNotationSelection
): void {
  if (!isMarkOrRelationSelection(selection)) return;
  const next = selectCanonicalNotationMark(
    {
      notationSelection: snapshot.notationSelection,
      entitySelection: snapshot.selection,
    },
    selection
  );
  replaceSnapshot({
    ...snapshot,
    selection: next.entitySelection,
    notationSelection: next.notationSelection,
    caret: null,
  });
}

export function clearFullScoreNotationSelectionAction(): void {
  const next = clearCanonicalNotationSelection({
    notationSelection: snapshot.notationSelection,
    entitySelection: snapshot.selection,
  });
  if (next.notationSelection === snapshot.notationSelection) return;
  replaceSnapshot({
    ...snapshot,
    notationSelection: next.notationSelection,
  });
}

export function reconcileFullScoreNotationSelectionAction(
  universe: CanonicalNotationSelectionUniverse
): void {
  const result = revalidateCanonicalNotationSelection({
    selection: snapshot.notationSelection,
    surface: "fullScore",
    expectedSurface: "fullScore",
    universe,
  });
  if (result.selection === snapshot.notationSelection) return;
  replaceSnapshot({
    ...snapshot,
    notationSelection: result.selection,
  });
}

export function reconcileFullScoreSelectionAction(
  universe: FullScoreSelectionUniverse
): void {
  const selection =
    snapshot.selection.mode === "range" && snapshot.rangeUniverse
      ? reconcileRangeAfterScoreChange(
          snapshot.selection,
          snapshot.rangeUniverse,
          universe
        )
      : reconcileFullScoreSelection(snapshot.selection, universe);
  const caret = snapshot.rangeUniverse
    ? reconcileFullScoreCaret(snapshot.caret, snapshot.rangeUniverse)
    : snapshot.caret;
  replaceSnapshot({
    ...snapshot,
    selection,
    caret,
  });
}

export function setFullScoreRangeUniverse(
  universe: FullScoreRangeUniverse | null
): void {
  const caret = universe
    ? reconcileFullScoreCaret(snapshot.caret, universe)
    : snapshot.caret;
  replaceSnapshot({
    ...snapshot,
    rangeUniverse: universe,
    caret,
  });
}

export function selectFullScoreRangeAction(
  range: Parameters<typeof normalizeFullScoreRangeSelection>[1]
): void {
  if (!snapshot.rangeUniverse) return;
  replaceSnapshot({
    ...snapshot,
    selection: normalizeFullScoreRangeSelection(
      snapshot.selection,
      range,
      snapshot.rangeUniverse
    ),
  });
}

/**
 * When the active score document changes, clear Full Score selection + caret.
 */
export function setFullScoreScoreDocumentKey(key: string | null): void {
  if (snapshot.scoreDocumentKey === key) return;
  const reset = resetFullScoreNotationSelectionForNewDocument();
  replaceSnapshot({
    ...snapshot,
    scoreDocumentKey: key,
    selection: reset.entitySelection,
    notationSelection: reset.notationSelection,
    caret: null,
    scrollRequest: null,
    dragSelect: null,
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
    mountedMarkHits: createEmptyMountedMarkHitIndexes(input),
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
    mountedMarkHits: removeUnmountedMarkSystemHitIndex(
      snapshot.mountedMarkHits,
      systemId
    ),
    metrics,
  });
}

export function publishFullScoreSystemMarkHitIndex(input: {
  systemId: SystemId | string;
  layoutRevision: string;
  records: readonly NotationMarkPaintRecord[];
  viewMode?: FullScoreViewMode;
  zoom?: number;
}): void {
  const index = buildNotationMarkSystemHitIndex({
    systemId: input.systemId,
    layoutRevision: input.layoutRevision,
    records: input.records,
    surface: "fullScore",
  });
  replaceSnapshot({
    ...snapshot,
    mountedMarkHits: mergeMountedMarkSystemHitIndex(
      snapshot.mountedMarkHits,
      index,
      {
        viewMode: input.viewMode,
        zoom: input.zoom,
      }
    ),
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
  const entityHit = hitTestFullScoreInteractionPoint(input.x, input.y);
  const canonical = resolveFullScoreCanonicalPointerHit({
    entityHit,
    mountedMarkHits: snapshot.mountedMarkHits,
    x: input.x,
    y: input.y,
  });

  if (
    canonical.hit &&
    isMarkOrRelationSelection(canonical.hit.selection) &&
    !modifiersWouldSkipMark(input)
  ) {
    const next = selectCanonicalNotationMark(
      {
        notationSelection: snapshot.notationSelection,
        entitySelection: snapshot.selection,
      },
      canonical.hit.selection
    );
    replaceSnapshot({
      ...snapshot,
      selection: next.entitySelection,
      notationSelection: next.notationSelection,
      caret: null,
      dragSelect: null,
    });
    return next.entitySelection;
  }

  const selection = applyFullScorePointerHit(
    snapshot.selection,
    entityHit,
    {
      additive: input.additive,
      detail: input.detail,
      shiftKey: input.shiftKey,
    },
    { universe: snapshot.rangeUniverse ?? undefined }
  );

  const merged = selectFullScoreEntityWithCanonicalClear(
    {
      notationSelection: snapshot.notationSelection,
      entitySelection: selection,
    },
    selection
  );

  let caret = snapshot.caret;
  if (entityHit) {
    if (
      entityHit.box.entityType === "note" ||
      entityHit.box.entityType === "rest" ||
      entityHit.box.entityType === "chord"
    ) {
      const entity =
        merged.entitySelection.selectedEntities[0] ??
        (entityHit.box.entityType === "note" &&
        entityHit.box.instrumentId &&
        entityHit.box.staffId &&
        entityHit.box.measureId
          ? {
              type: "note" as const,
              noteId: entityHit.box.entityId as never,
              instrumentId: entityHit.box.instrumentId,
              staffId: entityHit.box.staffId,
              measureId: entityHit.box.measureId,
              systemId: entityHit.box.systemId,
            }
          : null);
      if (entity) {
        caret = caretFromFullScoreEntity(
          entity,
          "nearest",
          snapshot.rangeUniverse
        );
      }
    } else if (
      entityHit.box.entityType === "staff" &&
      entityHit.box.instrumentId &&
      entityHit.box.staffId &&
      (canonical.allowsStaffCaret || isStaffBackgroundCanonicalHit(canonical.hit))
    ) {
      const locus = musicalPositionFromFullScoreHit(entityHit);
      if (locus) {
        caret = createVisibleFullScoreCaret({
          ...locus,
          affinity: "nearest",
        });
      } else {
        const measureId =
          entityHit.box.measureId ??
          entityHit.candidates.find((c) => c.measureId)?.measureId;
        if (measureId) {
          caret = createVisibleFullScoreCaret({
            instrumentId: entityHit.box.instrumentId,
            staffId: entityHit.box.staffId,
            measureId,
            systemId: entityHit.box.systemId,
            position: { numerator: 0, denominator: 1 },
            affinity: "nearest",
          });
        }
      }
    } else if (
      entityHit.box.entityType === "measure" &&
      merged.entitySelection.mode === "range" &&
      merged.entitySelection.range
    ) {
      caret = createVisibleFullScoreCaret({
        ...merged.entitySelection.range.start,
        affinity: "before",
      });
    }
  }

  replaceSnapshot({
    ...snapshot,
    selection: merged.entitySelection,
    notationSelection: merged.notationSelection,
    caret,
    dragSelect: null,
  });
  return merged.entitySelection;
}

function modifiersWouldSkipMark(input: {
  additive: boolean;
  shiftKey?: boolean;
}): boolean {
  return Boolean(input.additive || input.shiftKey);
}

export function beginFullScoreDragSelectAction(input: {
  pointerId: number;
  x: number;
  y: number;
  clientX: number;
  clientY: number;
}): void {
  const hit = hitTestFullScoreInteractionPoint(input.x, input.y);
  const dragSelect = beginFullScoreDragSelect({
    ...input,
    hit,
  });
  replaceSnapshot({ ...snapshot, dragSelect });
}

export function updateFullScoreDragSelectAction(input: {
  x: number;
  y: number;
  clientX: number;
  clientY: number;
}): void {
  if (!snapshot.dragSelect) return;
  const dragSelect = updateFullScoreDragSelect(snapshot.dragSelect, input);
  if (dragSelect === snapshot.dragSelect) return;
  replaceSnapshot({ ...snapshot, dragSelect });
}

export function commitFullScoreDragSelectAction(input: {
  x: number;
  y: number;
  additive: boolean;
  detail: number;
  shiftKey?: boolean;
}): FullScoreSelectionState {
  const session = snapshot.dragSelect;
  if (!session || !snapshot.rangeUniverse) {
    return applyFullScorePointerSelect(input);
  }
  const originHit = hitTestMountedFullScorePoint(
    snapshot.mountedHits,
    session.originX,
    session.originY
  );
  const focusHit = hitTestFullScoreInteractionPoint(input.x, input.y);
  const committed = commitFullScoreDragSelect({
    state: snapshot.selection,
    session,
    originHit,
    focusHit,
    universe: snapshot.rangeUniverse,
  });
  if (committed) {
    const caret = committed.range
      ? createVisibleFullScoreCaret({
          ...committed.range.end,
          affinity: "nearest",
        })
      : snapshot.caret;
    replaceSnapshot({
      ...snapshot,
      selection: committed,
      caret,
      dragSelect: null,
    });
    return committed;
  }
  // Below threshold — treat as click (note vs clear / caret).
  return applyFullScorePointerSelect(input);
}

export function cancelFullScoreDragSelectAction(): void {
  if (!snapshot.dragSelect) return;
  replaceSnapshot({ ...snapshot, dragSelect: null });
}

export function navigateFullScoreCaretAction(
  command: FullScoreCaretNavCommand,
  options: { shiftKey?: boolean } = {}
): void {
  if (!snapshot.rangeUniverse) return;
  const previousCaret = snapshot.caret;
  const seedEntity = snapshot.selection.selectedEntities[0];
  const activeCaret =
    previousCaret ??
    (seedEntity
      ? caretFromFullScoreEntity(seedEntity, "nearest", snapshot.rangeUniverse)
      : null);
  if (!activeCaret) return;

  const nav = navigateFullScoreCaret(
    activeCaret,
    command,
    snapshot.rangeUniverse
  );
  const selection = options.shiftKey
    ? extendRangeWithCaretNavigation(
        snapshot.selection,
        previousCaret ?? activeCaret,
        nav.caret,
        snapshot.rangeUniverse
      )
    : clearRangeExtensionFocus(snapshot.selection);
  replaceSnapshot({
    ...snapshot,
    caret: nav.caret,
    selection,
    scrollRequest: nav.scrollRequest,
  });
}

/** Select the semantic note/rest at the caret, or the first mounted event. */
export function selectFullScoreEventAtCaretAction(): boolean {
  const boxes = Object.values(snapshot.mountedHits.bySystemId)
    .flatMap((index) => index.boxes)
    .filter((box) => box.entityType === "note" || box.entityType === "rest")
    .filter(
      (box) =>
        !snapshot.caret ||
        (String(box.staffId) === String(snapshot.caret.staffId) &&
          String(box.measureId) === String(snapshot.caret.measureId))
    )
    .sort((a, b) => {
      const positionA = a.position ?? { numerator: 0, denominator: 1 };
      const positionB = b.position ?? { numerator: 0, denominator: 1 };
      const valueA = positionA.numerator / Math.max(1, positionA.denominator);
      const valueB = positionB.numerator / Math.max(1, positionB.denominator);
      return valueA - valueB || a.entityId.localeCompare(b.entityId);
    });
  const box =
    boxes.find((candidate) => {
      if (!snapshot.caret || !candidate.position) return false;
      return (
        candidate.position.numerator * snapshot.caret.position.denominator ===
        snapshot.caret.position.numerator * candidate.position.denominator
      );
    }) ?? boxes[0];
  if (!box) return false;
  applyFullScorePointerSelect({
    x: box.bounds.x + box.bounds.width / 2,
    y: box.bounds.y + box.bounds.height / 2,
    detail: 1,
    additive: false,
  });
  return true;
}

export function applyFullScoreEscapeAction(): void {
  // Phase 3C.6: exit limited input mode before clearing broader interaction.
  const snap = getFullScoreInputUiSnapshot();
  const escape = resolveFullScoreEscapeAction({
    interactionMode: snap.interactionMode,
    chordPreviewCount: snap.chordPreview.pitches.length,
  });
  if (escape === "exitInputMode") {
    exitFullScoreInputMode();
    return;
  }
  const result = applyFullScoreEscape(snapshot.selection, snapshot.caret);
  replaceSnapshot({
    ...snapshot,
    selection: result.selection,
    notationSelection: null,
    caret: result.caret,
  });
}

export function setFullScoreCaretAction(
  caret: FullScoreCaretState | null
): void {
  replaceSnapshot({ ...snapshot, caret });
}

/** Phase 3C.6 — Apply selection + caret after allowlisted insert (no history). */
export function applyFullScoreInputPostResultAction(input: {
  selection: FullScoreSelectionState;
  caret: FullScoreCaretState | null;
}): void {
  replaceSnapshot({
    ...snapshot,
    selection: input.selection,
    caret: input.caret,
  });
}

export function clearFullScoreScrollRequestAction(): void {
  if (!snapshot.scrollRequest) return;
  replaceSnapshot({ ...snapshot, scrollRequest: null });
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
