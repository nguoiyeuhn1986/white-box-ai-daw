/**
 * Phase 3G.1 — Deterministic notation hit priority.
 *
 * Higher wins. Never use DOM paint order as semantic priority.
 */

import type { ExpressiveMarkType } from "@/types/expressiveMarkHit";
import type { PerformanceMarkType } from "@/types/performanceMarkHit";
import type { CanonicalNotationSelection } from "./types";

export const NOTATION_HIT_PRIORITY = {
  notehead: 100,
  stemOrChord: 90,
  noteAttachedMark: 80,
  relation: 60,
  dynamicOrExpressionText: 50,
  spanLineMark: 40,
  staffCaret: 20,
  systemBackground: 10,
} as const;

export function priorityForExpressiveMarkType(
  markType: ExpressiveMarkType
): number {
  if (markType === "articulation") return NOTATION_HIT_PRIORITY.noteAttachedMark;
  if (markType === "dynamic" || markType === "expressionText") {
    return NOTATION_HIT_PRIORITY.dynamicOrExpressionText;
  }
  return NOTATION_HIT_PRIORITY.spanLineMark;
}

export function priorityForPerformanceMarkType(
  markType: PerformanceMarkType
): number {
  if (markType === "tremolo") return NOTATION_HIT_PRIORITY.noteAttachedMark;
  return NOTATION_HIT_PRIORITY.spanLineMark;
}

export function priorityForCanonicalSelection(
  selection: CanonicalNotationSelection
): number {
  switch (selection.type) {
    case "note":
      return NOTATION_HIT_PRIORITY.notehead;
    case "chord":
      return NOTATION_HIT_PRIORITY.stemOrChord;
    case "range":
      return NOTATION_HIT_PRIORITY.staffCaret;
    case "relation":
      return NOTATION_HIT_PRIORITY.relation;
    case "expressiveMark":
      return priorityForExpressiveMarkType(selection.markType);
    case "performanceMark":
      return priorityForPerformanceMarkType(selection.markType);
    default:
      return 0;
  }
}

export function compareCanonicalHitPriority(
  a: { priority: number; visualBounds: { width: number; height: number } },
  b: { priority: number; visualBounds: { width: number; height: number } }
): number {
  if (a.priority !== b.priority) return b.priority - a.priority;
  const areaA = a.visualBounds.width * a.visualBounds.height;
  const areaB = b.visualBounds.width * b.visualBounds.height;
  return areaA - areaB;
}
