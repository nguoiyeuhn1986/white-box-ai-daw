/**
 * Phase 3G.1 — Unified pointer resolution for notation marks and relations.
 */

import type { FullScoreHitTestResult } from "@/lib/fullScoreInteraction/hitTestTypes";
import type { RelationHitResult } from "@/types/notationRelationHit";
import type { ExpressiveMarkHitResult } from "@/types/expressiveMarkHit";
import type { PerformanceMarkHitResult } from "@/types/performanceMarkHit";
import { relationHitToCanonical } from "./converters";
import {
  compareCanonicalHitPriority,
  NOTATION_HIT_PRIORITY,
  priorityForExpressiveMarkType,
  priorityForPerformanceMarkType,
} from "./priority";
import type {
  CanonicalNotationHitResult,
  CanonicalNotationSelection,
  NotationSelectionSurface,
} from "./types";
import type { MountedNotationMarkHitIndexes } from "./markHitIndex";
import { hitTestMountedNotationMarkPoint } from "./markHitIndex";

function relationHitToResult(
  hit: RelationHitResult,
  surface: NotationSelectionSurface
): CanonicalNotationHitResult {
  return {
    selection: relationHitToCanonical({
      relationType: hit.relationType,
      relationId: hit.relationId,
      instrumentId: hit.instrumentId,
      voiceId: String(hit.voiceId),
    }),
    surface,
    ...(hit.systemId ? { systemId: hit.systemId as never } : {}),
    ...(hit.measureId ? { measureId: hit.measureId as never } : {}),
    visualBounds: hit.visualBounds,
    priority: NOTATION_HIT_PRIORITY.relation,
  };
}

function expressiveHitToResult(
  hit: ExpressiveMarkHitResult,
  surface: NotationSelectionSurface
): CanonicalNotationHitResult {
  return {
    selection: {
      type: "expressiveMark",
      markType: hit.markType,
      markId: hit.markId,
      instrumentId: hit.instrumentId,
      staffId: hit.staffId,
    },
    surface,
    ...(hit.systemId ? { systemId: hit.systemId as never } : {}),
    ...(hit.measureId ? { measureId: hit.measureId as never } : {}),
    visualBounds: hit.visualBounds,
    priority: priorityForExpressiveMarkType(hit.markType),
  };
}

function performanceHitToResult(
  hit: PerformanceMarkHitResult,
  surface: NotationSelectionSurface
): CanonicalNotationHitResult {
  return {
    selection: {
      type: "performanceMark",
      markType: hit.markType,
      markId: hit.markId,
      instrumentId: hit.instrumentId,
      staffId: hit.staffId,
    },
    surface,
    ...(hit.systemId ? { systemId: hit.systemId as never } : {}),
    ...(hit.measureId ? { measureId: hit.measureId as never } : {}),
    visualBounds: hit.visualBounds,
    priority: priorityForPerformanceMarkType(hit.markType),
  };
}

function fullScoreEntityHitToResult(
  hit: FullScoreHitTestResult
): CanonicalNotationHitResult | null {
  const box = hit.box;
  if (box.entityType !== "note" && box.entityType !== "chord") return null;
  if (
    box.instrumentId === undefined ||
    box.staffId === undefined ||
    box.measureId === undefined
  ) {
    return null;
  }
  if (box.entityType === "note") {
    return {
      selection: {
        type: "note",
        noteId: box.entityId as never,
        instrumentId: box.instrumentId,
        staffId: box.staffId,
        measureId: box.measureId,
        systemId: box.systemId,
        ...(box.voiceId !== undefined ? { voiceId: box.voiceId } : {}),
      },
      surface: "fullScore",
      systemId: box.systemId,
      measureId: box.measureId,
      visualBounds: box.bounds,
      priority: NOTATION_HIT_PRIORITY.notehead,
    };
  }
  const noteIds =
    box.noteIds && box.noteIds.length > 0
      ? box.noteIds
      : ([box.entityId] as never);
  return {
    selection: {
      type: "chord",
      noteIds,
      instrumentId: box.instrumentId,
      staffId: box.staffId,
      measureId: box.measureId,
      systemId: box.systemId,
    },
    surface: "fullScore",
    systemId: box.systemId,
    measureId: box.measureId,
    visualBounds: box.bounds,
    priority: NOTATION_HIT_PRIORITY.stemOrChord,
  };
}

/**
 * Resolve Current Part pointer layers into one canonical winner.
 */
export function resolvePartCanonicalPointerHit(input: {
  notehead: { noteId: string } | null;
  expressive: ExpressiveMarkHitResult | null;
  performance: PerformanceMarkHitResult | null;
  relation: RelationHitResult | null;
}): CanonicalNotationHitResult | null {
  const candidates: CanonicalNotationHitResult[] = [];
  if (input.notehead) {
    candidates.push({
      selection: {
        type: "note",
        noteId: input.notehead.noteId as never,
        instrumentId: "" as never,
        staffId: "" as never,
        measureId: "" as never,
        systemId: "" as never,
      },
      surface: "currentPart",
      visualBounds: { x: 0, y: 0, width: 0, height: 0 },
      priority: NOTATION_HIT_PRIORITY.notehead,
    });
  }
  if (input.expressive) {
    candidates.push(expressiveHitToResult(input.expressive, "currentPart"));
  }
  if (input.performance) {
    candidates.push(performanceHitToResult(input.performance, "currentPart"));
  }
  if (input.relation) {
    candidates.push(relationHitToResult(input.relation, "currentPart"));
  }
  if (candidates.length === 0) return null;
  candidates.sort(compareCanonicalHitPriority);
  return candidates[0] ?? null;
}

/**
 * Resolve Full Score entity + mark layers with deterministic priority.
 * Note/chord hits from the entity index beat mark/relation hits.
 * Staff/system hits never produce canonical mark/relation selections.
 */
export function resolveFullScoreCanonicalPointerHit(input: {
  entityHit: FullScoreHitTestResult | null;
  mountedMarkHits: Readonly<MountedNotationMarkHitIndexes>;
  x: number;
  y: number;
}): {
  hit: CanonicalNotationHitResult | null;
  markDiagnostics: ReturnType<typeof hitTestMountedNotationMarkPoint>["diagnostics"];
  allowsStaffCaret: boolean;
} {
  const markTest = hitTestMountedNotationMarkPoint(
    input.mountedMarkHits,
    input.x,
    input.y
  );

  const candidates: CanonicalNotationHitResult[] = [];
  if (input.entityHit) {
    const entityCanonical = fullScoreEntityHitToResult(input.entityHit);
    if (entityCanonical) candidates.push(entityCanonical);
  }
  if (markTest.hit) candidates.push(markTest.hit);

  const isStaffBackground =
    input.entityHit?.box.entityType === "staff" ||
    input.entityHit?.box.entityType === "measure" ||
    input.entityHit?.box.entityType === "system";

  if (candidates.length === 0) {
    return {
      hit: null,
      markDiagnostics: markTest.diagnostics,
      allowsStaffCaret: isStaffBackground,
    };
  }

  candidates.sort(compareCanonicalHitPriority);
  const winner = candidates[0]!;

  const noteEntityWins =
    input.entityHit?.box.entityType === "note" &&
    winner.selection.type === "note" &&
    winner.priority >= NOTATION_HIT_PRIORITY.notehead;

  const markBlocksCaret =
    markTest.hit !== null &&
    !noteEntityWins &&
    markTest.hit.priority > NOTATION_HIT_PRIORITY.staffCaret;

  return {
    hit: winner,
    markDiagnostics: markTest.diagnostics,
    allowsStaffCaret: isStaffBackground && !markBlocksCaret,
  };
}

export function canonicalHitToNotationSelection(
  hit: CanonicalNotationHitResult | null
): CanonicalNotationSelection | null {
  return hit?.selection ?? null;
}

export function isStaffBackgroundCanonicalHit(
  hit: CanonicalNotationHitResult | null
): boolean {
  if (!hit) return false;
  return hit.priority <= NOTATION_HIT_PRIORITY.staffCaret;
}
