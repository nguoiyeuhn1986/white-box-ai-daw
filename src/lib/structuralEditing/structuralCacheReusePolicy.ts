/**
 * Phase 3F.8 — Topology cache reuse policy after structural edits (pure).
 *
 * Default remains conservative: systems at/after the earliest affected order
 * must not be reused. Systems strictly before the boundary may remain reusable
 * when membership hashes prove safety.
 */

import type { MeasureId } from "@/types/orchestralScore";
import type { StructuralEditChangeSet } from "./types";
import {
  STRUCTURAL_HARDENING_DIAGNOSTIC_CODES,
} from "./structuralHardeningDiagnostics";
import {
  structuralDiagnostic,
  type StructuralEditDiagnostic,
} from "./diagnostics";

export type StructuralSystemCacheEntry = {
  systemId: string;
  /** Inclusive start order in the pre-edit topology. */
  startOrder: number;
  /** Inclusive end order in the pre-edit topology. */
  endOrder: number;
  /** Opaque membership fingerprint (measure IDs + content). */
  membershipHash: string;
};

export type StructuralCacheReusePlan = {
  earliestAffectedOrder: number;
  reusableSystemIds: readonly string[];
  invalidatedSystemIds: readonly string[];
  invalidateTopology: true;
  invalidateAllSystems: boolean;
};

function orderByMeasureId(
  orderedMeasureIds: readonly MeasureId[],
  measureId: MeasureId
): number {
  return orderedMeasureIds.findIndex(
    (id) => String(id) === String(measureId)
  );
}

/**
 * Earliest measure order touched by a structural ChangeSet.
 * Falls back to 0 when the affected range cannot be resolved.
 */
export function resolveEarliestAffectedMeasureOrder(input: {
  changeSet: Pick<
    StructuralEditChangeSet,
    "affectedMeasureRange" | "createdMeasureIds" | "removedMeasureIds" | "reorderedMeasureIds"
  >;
  /** Pre-edit ordered measure IDs (ascending order). */
  previousOrderedMeasureIds: readonly MeasureId[];
  /** Post-edit ordered measure IDs (used for created measures). */
  nextOrderedMeasureIds?: readonly MeasureId[];
}): number {
  const candidates: number[] = [];
  const prev = input.previousOrderedMeasureIds;
  const next = input.nextOrderedMeasureIds ?? prev;

  const consider = (id: MeasureId | undefined) => {
    if (!id) return;
    const prevOrder = orderByMeasureId(prev, id);
    if (prevOrder >= 0) candidates.push(prevOrder);
    const nextOrder = orderByMeasureId(next, id);
    if (nextOrder >= 0) candidates.push(nextOrder);
  };

  for (const id of input.changeSet.affectedMeasureRange) consider(id);
  for (const id of input.changeSet.createdMeasureIds) consider(id);
  for (const id of input.changeSet.removedMeasureIds) consider(id);
  for (const id of input.changeSet.reorderedMeasureIds) consider(id);

  if (candidates.length === 0) return 0;
  return Math.min(...candidates);
}

/**
 * Decide which cached systems may be reused after a structural edit.
 *
 * Rules:
 * - systems with endOrder < earliestAffectedOrder may reuse when membershipHash
 *   still matches the pre-boundary slice
 * - systems overlapping or after the boundary must invalidate
 * - when `forceInvalidateAll` is true (default for unknown mapping), all invalidate
 */
export function planStructuralSystemCacheReuse(input: {
  earliestAffectedOrder: number;
  cachedSystems: readonly StructuralSystemCacheEntry[];
  /**
   * Pre-edit membership hashes for systems strictly before the boundary,
   * keyed by systemId. Missing hash ⇒ unsafe reuse.
   */
  verifiedPreBoundaryHashes?: Readonly<Record<string, string>>;
  forceInvalidateAll?: boolean;
}): StructuralCacheReusePlan {
  const forceAll = input.forceInvalidateAll === true;
  const reusable: string[] = [];
  const invalidated: string[] = [];

  for (const system of input.cachedSystems) {
    const strictlyBefore =
      system.endOrder < input.earliestAffectedOrder &&
      system.startOrder < input.earliestAffectedOrder;
    if (forceAll || !strictlyBefore) {
      invalidated.push(system.systemId);
      continue;
    }
    const verified =
      input.verifiedPreBoundaryHashes?.[system.systemId] ?? null;
    if (verified != null && verified === system.membershipHash) {
      reusable.push(system.systemId);
    } else {
      invalidated.push(system.systemId);
    }
  }

  return Object.freeze({
    earliestAffectedOrder: input.earliestAffectedOrder,
    reusableSystemIds: Object.freeze([...reusable].sort()),
    invalidatedSystemIds: Object.freeze([...invalidated].sort()),
    invalidateTopology: true as const,
    invalidateAllSystems: forceAll || reusable.length === 0,
  });
}

export function diagnoseUnsafeSystemReuse(input: {
  reusedSystemIds: readonly string[];
  reusableSystemIds: readonly string[];
}): {
  ok: boolean;
  diagnostics: readonly StructuralEditDiagnostic[];
} {
  const allowed = new Set(input.reusableSystemIds);
  const diagnostics: StructuralEditDiagnostic[] = [];
  for (const id of input.reusedSystemIds) {
    if (!allowed.has(id)) {
      diagnostics.push(
        structuralDiagnostic(
          STRUCTURAL_HARDENING_DIAGNOSTIC_CODES.STRUCTURAL_CACHE_REUSE_UNSAFE,
          "error",
          `System cache "${id}" reused across a changed structural topology`,
          [id]
        )
      );
    }
  }
  return {
    ok: diagnostics.length === 0,
    diagnostics: Object.freeze([...diagnostics]),
  };
}

/**
 * Rebuild a minimal continuous system plan descriptor after topology change.
 * Pure — does not touch engraving caches.
 */
export function rebuildContinuousSystemPlanDescriptor(input: {
  measureCount: number;
  measuresPerSystem?: number;
}): {
  systemCount: number;
  systems: readonly { systemId: string; startOrder: number; endOrder: number }[];
} {
  const per = Math.max(1, input.measuresPerSystem ?? 2);
  const systems: { systemId: string; startOrder: number; endOrder: number }[] =
    [];
  for (let start = 0; start < input.measureCount; start += per) {
    const end = Math.min(input.measureCount - 1, start + per - 1);
    systems.push({
      systemId: `sys-m${start}-${end}`,
      startOrder: start,
      endOrder: end,
    });
  }
  return Object.freeze({
    systemCount: systems.length,
    systems: Object.freeze(systems.map((s) => Object.freeze({ ...s }))),
  });
}

/**
 * Rebuild a minimal page plan descriptor (systems per page).
 */
export function rebuildPagePlanDescriptor(input: {
  systemCount: number;
  systemsPerPage?: number;
}): {
  pageCount: number;
  pages: readonly { pageIndex: number; systemCount: number }[];
} {
  const per = Math.max(1, input.systemsPerPage ?? 2);
  const pages: { pageIndex: number; systemCount: number }[] = [];
  for (let i = 0; i < input.systemCount; i += per) {
    pages.push({
      pageIndex: pages.length,
      systemCount: Math.min(per, input.systemCount - i),
    });
  }
  if (pages.length === 0) {
    pages.push({ pageIndex: 0, systemCount: 0 });
  }
  return Object.freeze({
    pageCount: pages.length,
    pages: Object.freeze(pages.map((p) => Object.freeze({ ...p }))),
  });
}
