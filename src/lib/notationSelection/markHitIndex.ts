/**
 * Phase 3G.1 — Full Score relation/mark hit index (system-local, plain objects).
 */

import type { SystemId } from "@/types/orchestralScore";
import { asSystemId } from "@/types/orchestralScore";
import type { RelationRect } from "@/types/notationRelationHit";
import { pointInRelationRect } from "@/types/notationRelationHit";
import type { FullScoreViewMode } from "@/lib/fullScoreInteraction/hitTestTypes";
import { buildFullScoreLayoutRevision } from "@/lib/fullScoreInteraction/hitIndex";
import {
  compareCanonicalHitPriority,
  priorityForCanonicalSelection,
} from "./priority";
import type {
  CanonicalNotationHitResult,
  CanonicalNotationSelection,
  NotationSelectionSurface,
} from "./types";
import {
  NOTATION_SELECTION_DIAGNOSTIC_CODES,
  type NotationSelectionDiagnostic,
} from "./diagnostics";

export type NotationMarkPaintRecord = {
  selection: Exclude<
    CanonicalNotationSelection,
    { type: "note" } | { type: "chord" } | { type: "range" }
  >;
  systemId: SystemId;
  measureId?: string;
  visualFragmentId: string;
  bounds: RelationRect;
};

export type NotationMarkSystemHitIndex = {
  systemId: SystemId;
  layoutRevision: string;
  fragments: readonly CanonicalNotationHitResult[];
};

export type MountedNotationMarkHitIndexes = {
  viewMode: FullScoreViewMode;
  zoom: number;
  bySystemId: Readonly<Record<string, NotationMarkSystemHitIndex>>;
};

let fragmentCounter = 0;

export function resetNotationMarkFragmentCounterForTests(): void {
  fragmentCounter = 0;
}

function nextFragmentId(systemId: string, canonicalKey: string): string {
  fragmentCounter += 1;
  return `${systemId}:${canonicalKey}:f${fragmentCounter}`;
}

function isValidId(id: unknown): id is string {
  return typeof id === "string" && id.length > 0 && id.trim() === id;
}

function isValidRect(bounds: RelationRect): boolean {
  return (
    Number.isFinite(bounds.x) &&
    Number.isFinite(bounds.y) &&
    Number.isFinite(bounds.width) &&
    Number.isFinite(bounds.height) &&
    bounds.width > 0 &&
    bounds.height > 0
  );
}

export function buildNotationMarkSystemHitIndex(input: {
  systemId: SystemId | string;
  layoutRevision: string;
  records: readonly NotationMarkPaintRecord[];
  surface?: NotationSelectionSurface;
}): NotationMarkSystemHitIndex {
  const systemId = asSystemId(String(input.systemId));
  const surface = input.surface ?? "fullScore";
  const fragments: CanonicalNotationHitResult[] = [];

  for (const record of input.records) {
    if (!isValidRect(record.bounds)) continue;
    if (!isValidId(record.visualFragmentId) && !record.selection) continue;
    const priority = priorityForCanonicalSelection(record.selection);
    fragments.push(
      Object.freeze({
        selection: record.selection,
        surface,
        systemId,
        ...(record.measureId ? { measureId: record.measureId as never } : {}),
        visualFragmentId:
          record.visualFragmentId ||
          nextFragmentId(String(systemId), `${record.selection.type}`),
        visualBounds: record.bounds,
        priority,
      })
    );
  }

  return Object.freeze({
    systemId,
    layoutRevision: input.layoutRevision,
    fragments: Object.freeze(fragments),
  });
}

export function buildLayoutRevisionForMarkSystem(input: {
  systemId: string;
  contentHash?: string;
  layoutHash?: string;
  width: number;
  zoom: number;
  viewMode: FullScoreViewMode;
}): string {
  return `${buildFullScoreLayoutRevision(input)}|marks-v1`;
}

export function createEmptyMountedMarkHitIndexes(input: {
  viewMode: FullScoreViewMode;
  zoom: number;
}): MountedNotationMarkHitIndexes {
  return Object.freeze({
    viewMode: input.viewMode,
    zoom: input.zoom,
    bySystemId: Object.freeze({}),
  });
}

export function mergeMountedMarkSystemHitIndex(
  mounted: Readonly<MountedNotationMarkHitIndexes>,
  next: Readonly<NotationMarkSystemHitIndex>,
  options: {
    viewMode?: FullScoreViewMode;
    zoom?: number;
  } = {}
): MountedNotationMarkHitIndexes {
  const viewMode = options.viewMode ?? mounted.viewMode;
  const zoom = options.zoom ?? mounted.zoom;
  const bySystemId: Record<string, NotationMarkSystemHitIndex> = {
    ...mounted.bySystemId,
    [String(next.systemId)]: next,
  };
  return Object.freeze({
    viewMode,
    zoom,
    bySystemId: Object.freeze(bySystemId),
  });
}

export function removeUnmountedMarkSystemHitIndex(
  mounted: Readonly<MountedNotationMarkHitIndexes>,
  systemId: SystemId | string
): MountedNotationMarkHitIndexes {
  const key = String(systemId);
  if (!(key in mounted.bySystemId)) {
    return mounted as MountedNotationMarkHitIndexes;
  }
  const bySystemId: Record<string, NotationMarkSystemHitIndex> = {
    ...mounted.bySystemId,
  };
  delete bySystemId[key];
  return Object.freeze({
    viewMode: mounted.viewMode,
    zoom: mounted.zoom,
    bySystemId: Object.freeze(bySystemId),
  });
}

export function hitTestMountedNotationMarkPoint(
  mounted: Readonly<MountedNotationMarkHitIndexes>,
  x: number,
  y: number,
  options: {
    expectedLayoutRevisionBySystem?: Readonly<Record<string, string>>;
  } = {}
): {
  hit: CanonicalNotationHitResult | null;
  candidates: readonly CanonicalNotationHitResult[];
  diagnostics: NotationSelectionDiagnostic[];
} {
  const diagnostics: NotationSelectionDiagnostic[] = [];
  const containing: CanonicalNotationHitResult[] = [];

  for (const index of Object.values(mounted.bySystemId)) {
    const expected = options.expectedLayoutRevisionBySystem?.[String(index.systemId)];
    if (expected !== undefined && expected !== index.layoutRevision) {
      diagnostics.push({
        code: NOTATION_SELECTION_DIAGNOSTIC_CODES.NOTATION_HIT_FRAGMENT_STALE,
        severity: "warning",
        message: "Mark hit index layout revision is stale",
        systemId: String(index.systemId),
      });
      continue;
    }

    for (const fragment of index.fragments) {
      if (!pointInRelationRect(x, y, fragment.visualBounds)) continue;
      containing.push(fragment);
    }
  }

  if (containing.length === 0) {
    return { hit: null, candidates: Object.freeze([]), diagnostics };
  }

  containing.sort(compareCanonicalHitPriority);
  const winner = containing[0]!;
  const tied = containing.filter((c) => c.priority === winner.priority);
  if (tied.length > 1) {
    diagnostics.push({
      code: NOTATION_SELECTION_DIAGNOSTIC_CODES.NOTATION_HIT_PRIORITY_CONFLICT,
      severity: "info",
      message: "Multiple mark fragments share the same priority tier",
      selectionType: winner.selection.type,
    });
  }

  return {
    hit: winner,
    candidates: Object.freeze(containing.slice()),
    diagnostics,
  };
}

export function collectMarkFragmentsForCanonicalId(
  mounted: Readonly<MountedNotationMarkHitIndexes>,
  canonicalId: string
): readonly CanonicalNotationHitResult[] {
  const out: CanonicalNotationHitResult[] = [];
  for (const index of Object.values(mounted.bySystemId)) {
    for (const fragment of index.fragments) {
      const selection = fragment.selection;
      const id =
        selection.type === "relation"
          ? selection.relationId
          : selection.type === "expressiveMark" || selection.type === "performanceMark"
            ? selection.markId
            : null;
      if (id === canonicalId) out.push(fragment);
    }
  }
  return Object.freeze(out);
}

export function markPaintRecord(input: {
  selection: NotationMarkPaintRecord["selection"];
  systemId: SystemId | string;
  bounds: RelationRect;
  measureId?: string;
  visualFragmentId?: string;
}): NotationMarkPaintRecord {
  return {
    selection: input.selection,
    systemId: asSystemId(String(input.systemId)),
    bounds: input.bounds,
    ...(input.measureId ? { measureId: input.measureId } : {}),
    visualFragmentId:
      input.visualFragmentId ??
      nextFragmentId(String(input.systemId), `${input.selection.type}`),
  };
}
