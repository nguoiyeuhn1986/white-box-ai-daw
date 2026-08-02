/**
 * Phase 3B.6 — Pure Full Score selection / caret overlay geometry.
 *
 * Resolves visual marks from semantic selection + mounted hit indexes.
 * Never mutates engraving cache, content hashes, or VexFlow SVG.
 */

import type { NoteId, SystemId } from "@/types/orchestralScore";
import type {
  FullScoreHitBox,
  FullScoreMountedHitIndexes,
  FullScoreViewMode,
  Rect,
} from "./hitTestTypes";
import type {
  FullScoreCaretState,
  FullScoreEntityRef,
  FullScoreSelectionState,
} from "./types";
import {
  createFullScoreOverlayMetrics,
  type FullScoreOverlayMetrics,
} from "./overlayMetrics";

export type FullScoreOverlayKind =
  | "note"
  | "rest"
  | "chord"
  | "range"
  | "caret"
  | "anchor"
  | "focus";

export type FullScoreOverlayItem = {
  kind: FullScoreOverlayKind;
  /** Stable key for React / dedupe. */
  key: string;
  systemId: SystemId;
  layoutRevision: string;
  bounds: Rect;
  /** Optional semantic tip / a11y. */
  entityId?: string;
};

export type ResolveFullScoreOverlayInput = {
  selection: Readonly<FullScoreSelectionState>;
  caret?: Readonly<FullScoreCaretState> | null;
  mountedHits: Readonly<FullScoreMountedHitIndexes>;
  /**
   * Expected zoom/viewMode. Mismatch discards all geometry (stale).
   * Prefer layout-stamped mountedHits over setState clears.
   */
  expectedZoom?: number;
  expectedViewMode?: FullScoreViewMode;
  metrics?: FullScoreOverlayMetrics;
};

export type FullScoreOverlayResolveResult = {
  items: readonly FullScoreOverlayItem[];
  /** True when mountedHits zoom/viewMode failed expected context. */
  discardedStale: boolean;
};

const CARET_WIDTH = 2;
const CARET_HEIGHT = 36;

function nowMs(): number {
  return typeof performance !== "undefined" && performance.now
    ? performance.now()
    : Date.now();
}

function freezeRect(bounds: Rect): Rect {
  return Object.freeze({ ...bounds });
}

function entityNoteIds(entity: FullScoreEntityRef): readonly string[] {
  if (entity.type === "note") return [String(entity.noteId)];
  if (entity.type === "rest") return entity.noteId ? [String(entity.noteId)] : [];
  return entity.noteIds.map(String);
}

function collectSelectedNoteIdSet(
  selection: Readonly<FullScoreSelectionState>
): Set<string> {
  const ids = new Set<string>();
  for (const entity of selection.selectedEntities) {
    for (const id of entityNoteIds(entity)) ids.add(id);
  }
  return ids;
}

function collectSelectedChordKeys(
  selection: Readonly<FullScoreSelectionState>
): Set<string> {
  const keys = new Set<string>();
  for (const entity of selection.selectedEntities) {
    if (entity.type !== "chord") continue;
    keys.add(entity.noteIds.map(String).slice().sort().join("+"));
  }
  return keys;
}

function boxNoteKey(box: FullScoreHitBox): string | null {
  if (box.entityType === "note") {
    if (box.noteIds?.[0]) return String(box.noteIds[0]);
    return String(box.entityId);
  }
  return null;
}

function boxChordKey(box: FullScoreHitBox): string | null {
  if (box.entityType !== "chord") return null;
  if (box.noteIds && box.noteIds.length >= 2) {
    return box.noteIds.map(String).slice().sort().join("+");
  }
  return String(box.entityId);
}

function flattenMountedBoxes(
  mountedHits: Readonly<FullScoreMountedHitIndexes>
): { box: FullScoreHitBox; layoutRevision: string }[] {
  const out: { box: FullScoreHitBox; layoutRevision: string }[] = [];
  for (const index of Object.values(mountedHits.bySystemId)) {
    for (const box of index.boxes) {
      out.push({ box, layoutRevision: index.layoutRevision });
    }
  }
  return out;
}

function caretBoundsFromMounted(
  caret: Readonly<FullScoreCaretState>,
  mountedHits: Readonly<FullScoreMountedHitIndexes>
): { bounds: Rect; systemId: SystemId; layoutRevision: string } | null {
  const systemIndex = mountedHits.bySystemId[String(caret.systemId)];
  if (!systemIndex) return null;

  // Prefer a note on the same staff/measure at matching onset if present.
  let bestNote: FullScoreHitBox | null = null;
  let bestStaff: FullScoreHitBox | null = null;
  let bestMeasure: FullScoreHitBox | null = null;

  for (const box of systemIndex.boxes) {
    if (
      box.entityType === "note" &&
      box.staffId !== undefined &&
      String(box.staffId) === String(caret.staffId) &&
      box.measureId !== undefined &&
      String(box.measureId) === String(caret.measureId)
    ) {
      bestNote = box;
    }
    if (
      box.entityType === "staff" &&
      box.staffId !== undefined &&
      String(box.staffId) === String(caret.staffId)
    ) {
      bestStaff = box;
    }
    if (
      box.entityType === "measure" &&
      box.measureId !== undefined &&
      String(box.measureId) === String(caret.measureId)
    ) {
      bestMeasure = box;
    }
  }

  if (bestNote) {
    return {
      bounds: freezeRect({
        x: bestNote.bounds.x + bestNote.bounds.width / 2 - CARET_WIDTH / 2,
        y: bestNote.bounds.y - 4,
        width: CARET_WIDTH,
        height: Math.max(CARET_HEIGHT, bestNote.bounds.height + 8),
      }),
      systemId: systemIndex.systemId,
      layoutRevision: systemIndex.layoutRevision,
    };
  }

  if (bestStaff && bestMeasure) {
    const x =
      bestMeasure.bounds.x +
      Math.min(0.95, Math.max(0, caret.position.numerator / Math.max(1, caret.position.denominator))) *
        bestMeasure.bounds.width;
    return {
      bounds: freezeRect({
        x: x - CARET_WIDTH / 2,
        y: bestStaff.bounds.y,
        width: CARET_WIDTH,
        height: bestStaff.bounds.height,
      }),
      systemId: systemIndex.systemId,
      layoutRevision: systemIndex.layoutRevision,
    };
  }

  if (bestStaff) {
    return {
      bounds: freezeRect({
        x: bestStaff.bounds.x + 8,
        y: bestStaff.bounds.y,
        width: CARET_WIDTH,
        height: bestStaff.bounds.height,
      }),
      systemId: systemIndex.systemId,
      layoutRevision: systemIndex.layoutRevision,
    };
  }

  return null;
}

/**
 * Resolve cache-independent overlay marks for currently mounted systems.
 * Unmounted selection stays semantic (no geometry items).
 */
export function resolveFullScoreSelectionOverlay(
  input: ResolveFullScoreOverlayInput
): FullScoreOverlayResolveResult {
  const started = nowMs();
  const metrics = input.metrics ?? createFullScoreOverlayMetrics();

  const zoomMismatch =
    input.expectedZoom !== undefined &&
    input.mountedHits.zoom !== input.expectedZoom;
  const viewMismatch =
    input.expectedViewMode !== undefined &&
    input.mountedHits.viewMode !== input.expectedViewMode;

  if (zoomMismatch || viewMismatch) {
    metrics.staleGeometryDiscardCount += 1;
    metrics.visibleOverlayItemCount = 0;
    metrics.lastResolveDurationMs = Math.max(0, nowMs() - started);
    return Object.freeze({
      items: Object.freeze([] as FullScoreOverlayItem[]),
      discardedStale: true,
    });
  }

  const selectedNotes = collectSelectedNoteIdSet(input.selection);
  const selectedChords = collectSelectedChordKeys(input.selection);
  const selectedRests = new Set(
    input.selection.selectedEntities
      .filter((entity) => entity.type === "rest")
      .map((entity) => entity.eventId)
  );
  const isRange = input.selection.mode === "range";
  const seen = new Set<string>();
  const items: FullScoreOverlayItem[] = [];

  const flat = flattenMountedBoxes(input.mountedHits);

  for (const { box, layoutRevision } of flat) {
    if (box.entityType === "rest") {
      const eventId = box.eventId ?? box.entityId;
      if (!selectedRests.has(eventId)) continue;
      const key = `rest:${box.systemId}:${eventId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      items.push(Object.freeze({
        kind: isRange ? ("range" as const) : ("rest" as const),
        key,
        systemId: box.systemId,
        layoutRevision,
        bounds: freezeRect(box.bounds),
        entityId: eventId,
      }));
      continue;
    }
    if (box.entityType === "note") {
      const noteKey = boxNoteKey(box);
      if (!noteKey || !selectedNotes.has(noteKey)) continue;
      const key = `note:${box.systemId}:${noteKey}`;
      if (seen.has(key)) continue;
      seen.add(key);
      items.push(
        Object.freeze({
          kind: isRange ? ("range" as const) : ("note" as const),
          key,
          systemId: box.systemId,
          layoutRevision,
          bounds: freezeRect(box.bounds),
          entityId: noteKey,
        })
      );
      continue;
    }

    if (box.entityType === "chord") {
      const chordKey = boxChordKey(box);
      if (!chordKey || !selectedChords.has(chordKey)) continue;
      const key = `chord:${box.systemId}:${chordKey}`;
      if (seen.has(key)) continue;
      seen.add(key);
      items.push(
        Object.freeze({
          kind: "chord",
          key,
          systemId: box.systemId,
          layoutRevision,
          bounds: freezeRect(box.bounds),
          entityId: chordKey,
        })
      );
    }
  }

  // Anchor / focus marks from selection (when they are entities with geometry).
  for (const role of ["anchor", "focus"] as const) {
    const value = input.selection[role];
    if (!value || !("type" in value)) continue;
    const noteIds = entityNoteIds(value);
    for (const { box, layoutRevision } of flat) {
      if (box.entityType !== "note") continue;
      const noteKey = boxNoteKey(box);
      if (!noteKey || !noteIds.includes(noteKey)) continue;
      const key = `${role}:${box.systemId}:${noteKey}`;
      if (seen.has(key)) continue;
      seen.add(key);
      items.push(
        Object.freeze({
          kind: role,
          key,
          systemId: box.systemId,
          layoutRevision,
          bounds: freezeRect(box.bounds),
          entityId: noteKey,
        })
      );
      break;
    }
  }

  if (input.caret?.visible) {
    const caretGeom = caretBoundsFromMounted(input.caret, input.mountedHits);
    if (caretGeom) {
      const key = `caret:${caretGeom.systemId}:${input.caret.staffId}:${input.caret.measureId}`;
      if (!seen.has(key)) {
        seen.add(key);
        items.push(
          Object.freeze({
            kind: "caret",
            key,
            systemId: caretGeom.systemId,
            layoutRevision: caretGeom.layoutRevision,
            bounds: caretGeom.bounds,
          })
        );
      }
    }
  }

  // Deterministic order: kind, systemId, key.
  items.sort((a, b) => {
    const kind = a.kind.localeCompare(b.kind);
    if (kind !== 0) return kind;
    const system = String(a.systemId).localeCompare(String(b.systemId));
    if (system !== 0) return system;
    return a.key.localeCompare(b.key);
  });

  metrics.visibleOverlayItemCount = items.length;
  metrics.lastResolveDurationMs = Math.max(0, nowMs() - started);

  return Object.freeze({
    items: Object.freeze(items),
    discardedStale: false,
  });
}

/**
 * Count selected semantic notes that have no mounted geometry (offscreen).
 */
export function countOffscreenSelectedNotes(
  selection: Readonly<FullScoreSelectionState>,
  mountedHits: Readonly<FullScoreMountedHitIndexes>
): number {
  const selected = collectSelectedNoteIdSet(selection);
  if (selected.size === 0) return 0;
  const mounted = new Set<string>();
  for (const { box } of flattenMountedBoxes(mountedHits)) {
    const key = boxNoteKey(box);
    if (key) mounted.add(key);
  }
  let missing = 0;
  for (const id of selected) {
    if (!mounted.has(id)) missing += 1;
  }
  return missing;
}

export type { NoteId };
