/**
 * Phase 3H.3 — Canonical default scoreFamily order + pure restore planner.
 *
 * Project order may override this. Never auto-restores after edits.
 * Does not use storageFamily.
 */

import type { InstrumentDefinition } from "@/types/orchestralScore";
import { asProjectId } from "@/types/orchestralScore";
import { normalizeTopologyChangeSet } from "./changeSet";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnostic,
} from "./diagnostics";
import type { ScoreFamily, TopologyChangeSet } from "./types";
import {
  cloneScoreTopologySnapshot,
  orderedInstruments,
  reindexInstrumentScoreOrders,
  type ScoreTopologySnapshot,
} from "./scoreTopologySnapshot";
import { rebuildTopologyGroups } from "./rebuildTopologyGroups";

/**
 * Top-to-bottom Full Score family order (semantic).
 * Independent of SCORE_FAMILIES catalog listing order.
 */
export const CANONICAL_SCORE_FAMILY_ORDER: readonly ScoreFamily[] =
  Object.freeze([
    "woodwinds",
    "brass",
    "percussion",
    "choir",
    "keyboard",
    "strings",
    "other",
  ]);

export function canonicalFamilyRank(family: ScoreFamily): number {
  const idx = CANONICAL_SCORE_FAMILY_ORDER.indexOf(family);
  return idx >= 0 ? idx : CANONICAL_SCORE_FAMILY_ORDER.length;
}

/**
 * Partition instruments into family blocks by first-seen family order.
 * Relative order within each family is preserved.
 */
export function partitionInstrumentsByScoreFamily(
  instruments: readonly InstrumentDefinition[]
): { family: ScoreFamily; instruments: InstrumentDefinition[] }[] {
  const buckets = new Map<ScoreFamily, InstrumentDefinition[]>();
  const familyOrder: ScoreFamily[] = [];
  for (const instrument of instruments) {
    const family = instrument.family;
    if (!buckets.has(family)) {
      buckets.set(family, []);
      familyOrder.push(family);
    }
    buckets.get(family)!.push(instrument);
  }
  return familyOrder.map((family) => ({
    family,
    instruments: buckets.get(family)!,
  }));
}

export type RestoreCanonicalOrderPlanDetails = {
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
  reorderedInstrumentIds: readonly string[];
};

export type PlanRestoreCanonicalOrderResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: RestoreCanonicalOrderPlanDetails;
  changeSet?: TopologyChangeSet;
};

/**
 * Pure planner: reorder family blocks to CANONICAL_SCORE_FAMILY_ORDER.
 * Preserves relative instrument order within each family.
 * Does not mint IDs; does not mutate notes/routing.
 */
export function planRestoreCanonicalInstrumentOrder(input: {
  topology: Readonly<ScoreTopologySnapshot>;
  projectId?: string;
}): PlanRestoreCanonicalOrderResult {
  const ordered = orderedInstruments(input.topology);
  const blocks = partitionInstrumentsByScoreFamily(ordered);
  const sortedBlocks = [...blocks].sort(
    (a, b) => canonicalFamilyRank(a.family) - canonicalFamilyRank(b.family)
  );
  const nextOrdered = reindexInstrumentScoreOrders(
    sortedBlocks.flatMap((b) => b.instruments)
  );

  const beforeIds = ordered.map((i) => String(i.id));
  const afterIds = nextOrdered.map((i) => String(i.id));
  if (beforeIds.join("|") === afterIds.join("|")) {
    return {
      ok: true,
      diagnostics: [
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_REORDER_NOOP,
          "info",
          "Instrument order already matches canonical family order"
        ),
      ],
    };
  }

  const nextTopology: ScoreTopologySnapshot = {
    instruments: nextOrdered,
    staves: [...input.topology.staves],
    staffTrackMappings: [...input.topology.staffTrackMappings],
    groups: rebuildTopologyGroups({
      projectId: String(input.projectId ?? "project-topology"),
      instruments: nextOrdered,
      staves: input.topology.staves,
      previousGroups: input.topology.groups,
    }),
  };

  const reorderedInstrumentIds = afterIds.filter(
    (id, index) => beforeIds[index] !== id
  );
  const changeSet = normalizeTopologyChangeSet({
    reorderedInstrumentIds: reorderedInstrumentIds as never,
    affectedFamilyIds: sortedBlocks.map((b) => b.family),
  });

  return {
    ok: true,
    diagnostics: [],
    details: {
      nextTopology: cloneScoreTopologySnapshot(nextTopology),
      changeSet,
      reorderedInstrumentIds,
    },
    changeSet,
  };
}

/** Convenience: apply restore plan details onto a topology snapshot. */
export function applyRestoreCanonicalInstrumentOrderPlan(
  topology: Readonly<ScoreTopologySnapshot>,
  details: RestoreCanonicalOrderPlanDetails
): ScoreTopologySnapshot {
  void topology;
  return cloneScoreTopologySnapshot(details.nextTopology);
}

export function asCanonicalProjectId(projectId?: string) {
  return asProjectId(projectId ?? "project-topology");
}
