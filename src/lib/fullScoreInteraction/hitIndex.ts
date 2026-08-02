/**
 * Phase 3B.2 — Pure Full Score hit-test index helpers.
 *
 * System-local indexes. No engraving-cache writes. No DOM/VexFlow objects.
 */

import type { NoteId, SystemId } from "@/types/orchestralScore";
import { asSystemId } from "@/types/orchestralScore";
import {
  FULL_SCORE_HIT_DIAGNOSTIC_CODES,
  type FullScoreHitDiagnostic,
} from "./hitDiagnostics";
import type {
  FullScoreHitBox,
  FullScoreHitIndexMetrics,
  FullScoreHitTestResult,
  FullScoreLayoutRevisionInput,
  FullScoreMountedHitIndexes,
  FullScorePaintGeometryRecord,
  FullScoreSystemHitIndex,
  FullScoreViewMode,
  Rect,
} from "./hitTestTypes";

export const FULL_SCORE_HIT_PRIORITY = {
  note: 100,
  rest: 100,
  chord: 90,
  staff: 50,
  measure: 20,
  system: 10,
} as const;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isValidId(id: unknown): id is string {
  return typeof id === "string" && id.length > 0 && id.trim() === id;
}

export function isValidRect(bounds: Rect): boolean {
  return (
    isFiniteNumber(bounds.x) &&
    isFiniteNumber(bounds.y) &&
    isFiniteNumber(bounds.width) &&
    isFiniteNumber(bounds.height) &&
    bounds.width >= 0 &&
    bounds.height >= 0
  );
}

export function pointInRect(x: number, y: number, bounds: Rect): boolean {
  return (
    x >= bounds.x &&
    x <= bounds.x + bounds.width &&
    y >= bounds.y &&
    y <= bounds.y + bounds.height
  );
}

export function rectArea(bounds: Rect): number {
  return Math.max(0, bounds.width) * Math.max(0, bounds.height);
}

export function rectCenterY(bounds: Rect): number {
  return bounds.y + bounds.height / 2;
}

/**
 * Deterministic layout revision. Zoom and viewMode are included so CSS zoom
 * and Page/Continuous switches invalidate screen-space geometry without
 * touching engraving cache keys.
 */
export function buildFullScoreLayoutRevision(
  input: FullScoreLayoutRevisionInput
): string {
  const zoom = Number.isFinite(input.zoom) ? input.zoom : 1;
  const width = Number.isFinite(input.width) ? input.width : 0;
  return [
    "fs-hit-v1",
    input.systemId,
    input.contentHash ?? "",
    input.layoutHash ?? "",
    String(width),
    String(zoom),
    input.viewMode,
  ].join("|");
}

function defaultPriority(
  entityType: FullScoreHitBox["entityType"]
): number {
  return FULL_SCORE_HIT_PRIORITY[entityType];
}

function normalizeNoteIds(
  noteIds: readonly NoteId[] | undefined
): readonly NoteId[] | undefined {
  if (!noteIds || noteIds.length === 0) return undefined;
  const seen = new Set<string>();
  const out: NoteId[] = [];
  for (const id of noteIds) {
    if (!isValidId(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return Object.freeze(out);
}

/**
 * Convert renderer-owned paint geometry into a hit box (plain objects only).
 */
export function paintGeometryToHitBox(
  record: FullScorePaintGeometryRecord,
  priority?: number
): FullScoreHitBox {
  return Object.freeze({
    entityType: record.entityType,
    entityId: record.entityId,
    ...(record.eventId !== undefined ? { eventId: record.eventId } : {}),
    ...(record.noteIds
      ? { noteIds: normalizeNoteIds(record.noteIds) }
      : {}),
    ...(record.instrumentId !== undefined
      ? { instrumentId: record.instrumentId }
      : {}),
    ...(record.staffId !== undefined ? { staffId: record.staffId } : {}),
    ...(record.voiceId !== undefined ? { voiceId: record.voiceId } : {}),
    ...(record.measureId !== undefined ? { measureId: record.measureId } : {}),
    ...(record.position !== undefined
      ? { position: Object.freeze({ ...record.position }) }
      : {}),
    systemId: record.systemId,
    bounds: Object.freeze({ ...record.bounds }),
    priority: priority ?? defaultPriority(record.entityType),
  });
}

/**
 * Stable data-attribute map for a hit box (no DOM). Used when stamping a
 * transparent hit layer after artifact apply — never mutates cached SVG markup.
 */
export function fullScoreHitDataAttributes(
  box: FullScoreHitBox
): Readonly<Record<string, string>> {
  const attrs: Record<string, string> = {
    "data-system-id": String(box.systemId),
    "data-entity-type": box.entityType,
    "data-entity-id": box.entityId,
  };
  if (box.eventId !== undefined) {
    attrs["data-event-id"] = box.eventId;
  }
  if (box.instrumentId !== undefined) {
    attrs["data-instrument-id"] = String(box.instrumentId);
  }
  if (box.staffId !== undefined) {
    attrs["data-staff-id"] = String(box.staffId);
  }
  if (box.measureId !== undefined) {
    attrs["data-measure-id"] = String(box.measureId);
  }
  if (box.voiceId !== undefined) {
    attrs["data-voice-id"] = String(box.voiceId);
  }
  if (box.position !== undefined) {
    attrs["data-position"] = `${box.position.numerator}/${box.position.denominator}`;
  }
  if (box.noteIds && box.noteIds.length === 1) {
    attrs["data-note-id"] = String(box.noteIds[0]);
  } else if (box.entityType === "note" && isValidId(box.entityId)) {
    attrs["data-note-id"] = box.entityId;
  }
  return Object.freeze(attrs);
}

export type BuildFullScoreSystemHitIndexInput = {
  systemId: SystemId | string;
  layoutRevision: string;
  records: readonly FullScorePaintGeometryRecord[];
};

/**
 * Build one system-local hit index. Replaces (does not append) caller state.
 */
export function buildFullScoreSystemHitIndex(
  input: BuildFullScoreSystemHitIndexInput
): FullScoreSystemHitIndex {
  const systemId = asSystemId(String(input.systemId));
  const boxes = Object.freeze(
    input.records.map((record) =>
      paintGeometryToHitBox({
        ...record,
        systemId: record.systemId ?? systemId,
      })
    )
  );
  return Object.freeze({
    systemId,
    layoutRevision: input.layoutRevision,
    boxes,
  });
}

function compareHitCandidates(
  a: FullScoreHitBox,
  b: FullScoreHitBox,
  y: number
): number {
  if (a.priority !== b.priority) return b.priority - a.priority;
  const areaDelta = rectArea(a.bounds) - rectArea(b.bounds);
  if (areaDelta !== 0) return areaDelta;
  const dyA = Math.abs(rectCenterY(a.bounds) - y);
  const dyB = Math.abs(rectCenterY(b.bounds) - y);
  if (dyA !== dyB) return dyA - dyB;
  return a.entityId.localeCompare(b.entityId);
}

/**
 * Deterministic pointer lookup against one system index.
 * Does not mutate the index or render state.
 */
export function hitTestFullScorePoint(
  index: Readonly<FullScoreSystemHitIndex>,
  x: number,
  y: number,
  options: { expectedLayoutRevision?: string } = {}
): FullScoreHitTestResult | null {
  if (
    options.expectedLayoutRevision !== undefined &&
    options.expectedLayoutRevision !== index.layoutRevision
  ) {
    return null;
  }

  const candidates = index.boxes
    .filter((box) => pointInRect(x, y, box.bounds))
    .slice()
    .sort((a, b) => compareHitCandidates(a, b, y));

  if (candidates.length === 0) return null;
  return Object.freeze({
    box: candidates[0]!,
    candidates: Object.freeze(candidates),
  });
}

/**
 * Merge/replace mounted system indexes. Same systemId replaces prior boxes.
 */
export function mergeMountedSystemHitIndexes(
  mounted: Readonly<FullScoreMountedHitIndexes>,
  next: Readonly<FullScoreSystemHitIndex>,
  options: {
    viewMode?: FullScoreViewMode;
    zoom?: number;
    metrics?: FullScoreHitIndexMetrics;
  } = {}
): FullScoreMountedHitIndexes {
  const viewMode = options.viewMode ?? mounted.viewMode;
  const zoom = options.zoom ?? mounted.zoom;
  const prior = mounted.bySystemId[String(next.systemId)];
  const replaced =
    prior !== undefined && prior.layoutRevision !== next.layoutRevision;

  if (options.metrics && replaced) {
    options.metrics.staleIndexReplacementCount += 1;
  }

  const bySystemId: Record<string, FullScoreSystemHitIndex> = {
    ...mounted.bySystemId,
    [String(next.systemId)]: next,
  };

  if (options.metrics) {
    options.metrics.mountedHitBoxes = Object.values(bySystemId).reduce(
      (sum, index) => sum + index.boxes.length,
      0
    );
  }

  return Object.freeze({
    viewMode,
    zoom,
    bySystemId: Object.freeze(bySystemId),
  });
}

/**
 * Remove a virtualized/unmounted system's index entry.
 */
export function removeUnmountedSystemHitIndex(
  mounted: Readonly<FullScoreMountedHitIndexes>,
  systemId: SystemId | string,
  metrics?: FullScoreHitIndexMetrics
): FullScoreMountedHitIndexes {
  const key = String(systemId);
  if (!(key in mounted.bySystemId)) {
    return mounted as FullScoreMountedHitIndexes;
  }
  const bySystemId: Record<string, FullScoreSystemHitIndex> = {
    ...mounted.bySystemId,
  };
  delete bySystemId[key];

  if (metrics) {
    metrics.mountedHitBoxes = Object.values(bySystemId).reduce(
      (sum, index) => sum + index.boxes.length,
      0
    );
  }

  return Object.freeze({
    viewMode: mounted.viewMode,
    zoom: mounted.zoom,
    bySystemId: Object.freeze(bySystemId),
  });
}

export function createEmptyMountedHitIndexes(input: {
  viewMode: FullScoreViewMode;
  zoom: number;
}): FullScoreMountedHitIndexes {
  return Object.freeze({
    viewMode: input.viewMode,
    zoom: input.zoom,
    bySystemId: Object.freeze({}),
  });
}

export function createFullScoreHitIndexMetrics(): FullScoreHitIndexMetrics {
  return {
    mountedHitBoxes: 0,
    lastHitTestDurationMs: 0,
    staleIndexReplacementCount: 0,
  };
}

/**
 * Validate index integrity. Fail-safe diagnostics — never throws.
 */
export function validateFullScoreHitIndex(
  index: Readonly<FullScoreSystemHitIndex>,
  options: {
    expectedLayoutRevision?: string;
    allowEmpty?: boolean;
  } = {}
): FullScoreHitDiagnostic[] {
  const diagnostics: FullScoreHitDiagnostic[] = [];
  const systemId = String(index.systemId);

  if (!isValidId(index.systemId)) {
    diagnostics.push({
      code: FULL_SCORE_HIT_DIAGNOSTIC_CODES.FULL_SCORE_HIT_ENTITY_ID_MISSING,
      severity: "error",
      message: "systemId is missing",
      systemId,
    });
  }

  if (
    options.expectedLayoutRevision !== undefined &&
    options.expectedLayoutRevision !== index.layoutRevision
  ) {
    diagnostics.push({
      code: FULL_SCORE_HIT_DIAGNOSTIC_CODES.FULL_SCORE_HIT_LAYOUT_STALE,
      severity: "error",
      message: `layoutRevision mismatch: expected ${options.expectedLayoutRevision}, got ${index.layoutRevision}`,
      systemId,
    });
  }

  if (index.boxes.length === 0 && options.allowEmpty !== true) {
    diagnostics.push({
      code: FULL_SCORE_HIT_DIAGNOSTIC_CODES.FULL_SCORE_HIT_INDEX_EMPTY,
      severity: "warning",
      message: "Hit index has no boxes",
      systemId,
    });
  }

  const seen = new Set<string>();
  for (const box of index.boxes) {
    if (!isValidId(box.entityId)) {
      diagnostics.push({
        code: FULL_SCORE_HIT_DIAGNOSTIC_CODES.FULL_SCORE_HIT_ENTITY_ID_MISSING,
        severity: "error",
        message: "Hit box entityId is missing",
        systemId,
      });
    }
    if (!isValidRect(box.bounds)) {
      diagnostics.push({
        code: FULL_SCORE_HIT_DIAGNOSTIC_CODES.FULL_SCORE_HIT_GEOMETRY_INVALID,
        severity: "error",
        message: `Invalid bounds for ${box.entityId}`,
        entityId: box.entityId,
        systemId,
      });
    }
    const key = `${box.entityType}:${box.entityId}`;
    if (seen.has(key)) {
      diagnostics.push({
        code: FULL_SCORE_HIT_DIAGNOSTIC_CODES.FULL_SCORE_HIT_DUPLICATE_ENTITY,
        severity: "warning",
        message: `Duplicate hit entity ${key}`,
        entityId: box.entityId,
        systemId,
      });
    }
    seen.add(key);
    if (String(box.systemId) !== systemId) {
      diagnostics.push({
        code: FULL_SCORE_HIT_DIAGNOSTIC_CODES.FULL_SCORE_HIT_GEOMETRY_INVALID,
        severity: "error",
        message: `Box systemId ${box.systemId} does not match index ${systemId}`,
        entityId: box.entityId,
        systemId,
      });
    }
  }

  return diagnostics;
}

/**
 * Lookup across mounted systems. Prefer the system whose system box contains
 * the point; otherwise scan all (still system-local boxes, no full-doc query).
 */
export function hitTestMountedFullScorePoint(
  mounted: Readonly<FullScoreMountedHitIndexes>,
  x: number,
  y: number,
  options: {
    expectedLayoutRevisionBySystemId?: Readonly<Record<string, string>>;
    metrics?: FullScoreHitIndexMetrics;
  } = {}
): FullScoreHitTestResult | null {
  const started =
    typeof performance !== "undefined" && performance.now
      ? performance.now()
      : 0;

  let best: FullScoreHitTestResult | null = null;
  for (const index of Object.values(mounted.bySystemId)) {
    const expected =
      options.expectedLayoutRevisionBySystemId?.[String(index.systemId)];
    const hit = hitTestFullScorePoint(index, x, y, {
      expectedLayoutRevision: expected,
    });
    if (!hit) continue;
    if (
      !best ||
      compareHitCandidates(hit.box, best.box, y) < 0
    ) {
      best = hit;
    }
  }

  if (options.metrics && started) {
    options.metrics.lastHitTestDurationMs = Math.max(
      0,
      performance.now() - started
    );
  }

  return best;
}

export function unmountedSystemDiagnostic(
  systemId: SystemId | string
): FullScoreHitDiagnostic {
  return {
    code: FULL_SCORE_HIT_DIAGNOSTIC_CODES.FULL_SCORE_HIT_SYSTEM_UNMOUNTED,
    severity: "info",
    message: `System ${String(systemId)} hit index removed on unmount`,
    systemId: String(systemId),
  };
}
