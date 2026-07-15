/**
 * Phase 3B.4 — Drag-select session (temporary viewport input → semantic range).
 *
 * Movement threshold prevents pan/scroll from accidentally starting selection.
 * Canonical selection never stores the drag rectangle.
 */

import type { FullScoreHitTestResult } from "./hitTestTypes";
import type { FullScoreMusicalPosition, FullScoreSelectionState } from "./types";
import type { FullScoreRangeUniverse } from "./rangeSelection";
import {
  buildFullScoreRangeFromEndpoints,
  normalizeFullScoreRangeSelection,
} from "./rangeSelection";
import type { NoteId } from "@/types/orchestralScore";

export const FULL_SCORE_DRAG_SELECT_THRESHOLD_PX = 4;

export type FullScoreDragSelectSession = {
  pointerId: number;
  originX: number;
  originY: number;
  currentX: number;
  currentY: number;
  pastThreshold: boolean;
  startedOnNote: boolean;
  /** Client coords at pointer-down — used to ignore scroll-originated moves. */
  originClientX: number;
  originClientY: number;
};

export function beginFullScoreDragSelect(input: {
  pointerId: number;
  x: number;
  y: number;
  clientX: number;
  clientY: number;
  hit: FullScoreHitTestResult | null;
}): FullScoreDragSelectSession {
  const startedOnNote =
    input.hit?.box.entityType === "note" ||
    input.hit?.box.entityType === "chord";
  return {
    pointerId: input.pointerId,
    originX: input.x,
    originY: input.y,
    currentX: input.x,
    currentY: input.y,
    pastThreshold: false,
    startedOnNote,
    originClientX: input.clientX,
    originClientY: input.clientY,
  };
}

export function updateFullScoreDragSelect(
  session: Readonly<FullScoreDragSelectSession>,
  input: { x: number; y: number; clientX: number; clientY: number }
): FullScoreDragSelectSession {
  const dx = input.x - session.originX;
  const dy = input.y - session.originY;
  const distance = Math.hypot(dx, dy);
  return {
    ...session,
    currentX: input.x,
    currentY: input.y,
    pastThreshold:
      session.pastThreshold ||
      distance >= FULL_SCORE_DRAG_SELECT_THRESHOLD_PX,
  };
}

export function dragSelectContentRect(
  session: Readonly<FullScoreDragSelectSession>
): { x: number; y: number; width: number; height: number } {
  const x = Math.min(session.originX, session.currentX);
  const y = Math.min(session.originY, session.currentY);
  return {
    x,
    y,
    width: Math.abs(session.currentX - session.originX),
    height: Math.abs(session.currentY - session.originY),
  };
}

/**
 * Map a hit (or staff/measure background) to a musical position.
 */
export function musicalPositionFromFullScoreHit(
  hit: FullScoreHitTestResult | null
): FullScoreMusicalPosition | null {
  if (!hit) return null;
  const box = hit.box;
  if (
    box.instrumentId === undefined ||
    box.staffId === undefined ||
    box.measureId === undefined
  ) {
    // Prefer a candidate that carries locus.
    for (const candidate of hit.candidates) {
      if (
        candidate.instrumentId !== undefined &&
        candidate.staffId !== undefined &&
        candidate.measureId !== undefined
      ) {
        return {
          instrumentId: candidate.instrumentId,
          staffId: candidate.staffId,
          measureId: candidate.measureId,
          systemId: candidate.systemId,
          position: { numerator: 0, denominator: 1 },
        };
      }
    }
    return null;
  }
  return {
    instrumentId: box.instrumentId,
    staffId: box.staffId,
    measureId: box.measureId,
    systemId: box.systemId,
    position: { numerator: 0, denominator: 1 },
  };
}

/**
 * Commit drag session into a semantic range selection.
 * Returns null when the drag never passed the movement threshold
 * (caller should fall back to click selection).
 */
export function commitFullScoreDragSelect(input: {
  state: Readonly<FullScoreSelectionState>;
  session: Readonly<FullScoreDragSelectSession>;
  originHit: FullScoreHitTestResult | null;
  focusHit: FullScoreHitTestResult | null;
  universe: FullScoreRangeUniverse;
}): FullScoreSelectionState | null {
  if (!input.session.pastThreshold) return null;
  const start = musicalPositionFromFullScoreHit(input.originHit);
  const end = musicalPositionFromFullScoreHit(input.focusHit);
  if (!start || !end) return null;
  const range = buildFullScoreRangeFromEndpoints(start, end, input.universe);
  return normalizeFullScoreRangeSelection(input.state, range, input.universe);
}

/** Whether pan / middle-button should block drag-select. */
export function shouldBlockFullScoreDragSelect(input: {
  button: number;
  spaceHeld: boolean;
}): boolean {
  return input.button === 1 || (input.button === 0 && input.spaceHeld);
}

export type { NoteId };
