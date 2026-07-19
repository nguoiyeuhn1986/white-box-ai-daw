/**
 * Phase 3H.3 — Pure planner for REORDER_INSTRUMENT_V1.
 */

import type {
  InstrumentDefinition,
  InstrumentId,
} from "@/types/orchestralScore";
import { normalizeTopologyChangeSet } from "./changeSet";
import type {
  InstrumentReorderFamilyPolicy,
  ReorderInstrumentDestination,
  ReorderInstrumentPayloadV1,
} from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnostic,
} from "./diagnostics";
import { rebuildTopologyGroups } from "./rebuildTopologyGroups";
import type { ScoreFamily, TopologyChangeSet } from "./types";
import {
  cloneScoreTopologySnapshot,
  emptyScoreTopologySnapshot,
  orderedInstruments,
  reindexInstrumentScoreOrders,
  type ScoreTopologySnapshot,
} from "./scoreTopologySnapshot";

export type ReorderInstrumentPlanDetails = {
  instrumentId: InstrumentId;
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
  previousFamily: ScoreFamily;
  nextFamily: ScoreFamily;
  familyMembershipChanged: boolean;
};

export type PlanReorderInstrumentResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: ReorderInstrumentPlanDetails;
  changeSet?: TopologyChangeSet;
};

function bootstrapTopology(input: {
  stateTopology?: ScoreTopologySnapshot | null;
  contextDocument?: {
    instruments?: readonly InstrumentDefinition[];
    staves?: ScoreTopologySnapshot["staves"];
    groups?: ScoreTopologySnapshot["groups"];
    staffTrackMappings?: ScoreTopologySnapshot["staffTrackMappings"];
  };
}): ScoreTopologySnapshot {
  if (input.stateTopology) {
    return cloneScoreTopologySnapshot(input.stateTopology);
  }
  const doc = input.contextDocument;
  if (doc?.instruments && doc.staves) {
    return {
      instruments: [...doc.instruments],
      staves: [...doc.staves],
      groups: [...(doc.groups ?? [])],
      staffTrackMappings: [...(doc.staffTrackMappings ?? [])],
    };
  }
  return emptyScoreTopologySnapshot();
}

/**
 * Resolve destination to an insertion index in the list *after* the moved
 * instrument has been removed.
 */
function resolveReorderDestinationIndex(input: {
  remaining: readonly InstrumentDefinition[];
  destination: ReorderInstrumentDestination;
  movingFamily: ScoreFamily;
}): { ok: true; index: number; destinationFamily: ScoreFamily } | {
  ok: false;
  diagnostics: TopologyDiagnostic[];
} {
  const { remaining, destination } = input;

  if ("beforeInstrumentId" in destination) {
    const idx = remaining.findIndex(
      (i) => String(i.id) === String(destination.beforeInstrumentId)
    );
    if (idx < 0) {
      return {
        ok: false,
        diagnostics: [
          topologyDiagnostic(
            TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DESTINATION_INVALID,
            "error",
            `beforeInstrumentId not found: "${String(destination.beforeInstrumentId)}"`,
            [String(destination.beforeInstrumentId)]
          ),
        ],
      };
    }
    return {
      ok: true,
      index: idx,
      destinationFamily: remaining[idx]!.family,
    };
  }

  if ("afterInstrumentId" in destination) {
    const idx = remaining.findIndex(
      (i) => String(i.id) === String(destination.afterInstrumentId)
    );
    if (idx < 0) {
      return {
        ok: false,
        diagnostics: [
          topologyDiagnostic(
            TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DESTINATION_INVALID,
            "error",
            `afterInstrumentId not found: "${String(destination.afterInstrumentId)}"`,
            [String(destination.afterInstrumentId)]
          ),
        ],
      };
    }
    return {
      ok: true,
      index: idx + 1,
      destinationFamily: remaining[idx]!.family,
    };
  }

  if ("familyStart" in destination) {
    const family = destination.familyStart;
    const first = remaining.findIndex((i) => i.family === family);
    if (first < 0) {
      // Empty destination family → append at end (or keep moving family region).
      return {
        ok: true,
        index: remaining.length,
        destinationFamily: family,
      };
    }
    return { ok: true, index: first, destinationFamily: family };
  }

  if ("familyEnd" in destination) {
    const family = destination.familyEnd;
    let last = -1;
    for (let i = 0; i < remaining.length; i++) {
      if (remaining[i]!.family === family) last = i;
    }
    if (last < 0) {
      return {
        ok: true,
        index: remaining.length,
        destinationFamily: family,
      };
    }
    return { ok: true, index: last + 1, destinationFamily: family };
  }

  return {
    ok: false,
    diagnostics: [
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DESTINATION_INVALID,
        "error",
        "Unrecognized reorder destination"
      ),
    ],
  };
}

function wouldCrossFamily(
  previousFamily: ScoreFamily,
  destinationFamily: ScoreFamily,
  familyPolicy: InstrumentReorderFamilyPolicy
): boolean {
  if (previousFamily === destinationFamily) return false;
  return familyPolicy === "preserveFamily";
}

export function planReorderInstrument(input: {
  state: { scoreTopology?: ScoreTopologySnapshot | null };
  command: {
    payload: ReorderInstrumentPayloadV1;
    expectedRevision?: number;
  };
  context: {
    currentRevision: number;
    projectId?: string;
    scoreDocument?: {
      instruments?: readonly InstrumentDefinition[];
      staves?: ScoreTopologySnapshot["staves"];
      groups?: ScoreTopologySnapshot["groups"];
      staffTrackMappings?: ScoreTopologySnapshot["staffTrackMappings"];
    };
  };
}): PlanReorderInstrumentResult {
  const diagnostics: TopologyDiagnostic[] = [];
  const payload = input.command.payload;

  if (
    input.command.expectedRevision !== undefined &&
    input.command.expectedRevision !== input.context.currentRevision
  ) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_REVISION_CONFLICT,
        "error",
        `expectedRevision ${String(input.command.expectedRevision)} does not match current revision ${String(input.context.currentRevision)}`
      )
    );
    return { ok: false, diagnostics };
  }

  const topology = bootstrapTopology({
    stateTopology: input.state.scoreTopology,
    contextDocument: input.context.scoreDocument,
  });

  const ordered = orderedInstruments(topology);
  const movingIndex = ordered.findIndex(
    (i) => String(i.id) === String(payload.instrumentId)
  );
  if (movingIndex < 0) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_INSTRUMENT_NOT_FOUND,
        "error",
        `Instrument not found: "${String(payload.instrumentId)}"`,
        [String(payload.instrumentId)]
      )
    );
    return { ok: false, diagnostics };
  }

  const moving = ordered[movingIndex]!;
  const previousFamily = moving.family;
  const remaining = ordered.filter(
    (i) => String(i.id) !== String(payload.instrumentId)
  );

  const resolved = resolveReorderDestinationIndex({
    remaining,
    destination: payload.destination,
    movingFamily: previousFamily,
  });
  if (!resolved.ok) {
    return { ok: false, diagnostics: resolved.diagnostics };
  }

  if (
    wouldCrossFamily(
      previousFamily,
      resolved.destinationFamily,
      payload.familyPolicy
    )
  ) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_FAMILY_MOVE_REJECTED,
        "error",
        `preserveFamily rejects cross-family move from "${previousFamily}" to "${resolved.destinationFamily}"`,
        [String(payload.instrumentId), previousFamily, resolved.destinationFamily]
      )
    );
    return { ok: false, diagnostics };
  }

  const nextFamily =
    payload.familyPolicy === "allowFamilyMove" &&
    resolved.destinationFamily !== previousFamily
      ? resolved.destinationFamily
      : previousFamily;

  const familyMembershipChanged = nextFamily !== previousFamily;
  const moved: InstrumentDefinition = familyMembershipChanged
    ? { ...moving, family: nextFamily }
    : { ...moving };

  const nextOrdered = [...remaining];
  nextOrdered.splice(resolved.index, 0, moved);
  const reindexed = reindexInstrumentScoreOrders(nextOrdered);

  const beforeIds = ordered.map((i) => String(i.id));
  const afterIds = reindexed.map((i) => String(i.id));
  const orderUnchanged =
    beforeIds.join("|") === afterIds.join("|") && !familyMembershipChanged;
  if (orderUnchanged) {
    return {
      ok: true,
      diagnostics: [
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_REORDER_NOOP,
          "info",
          "Reorder produced no order or family change"
        ),
      ],
    };
  }

  const nextTopology = cloneScoreTopologySnapshot(topology);
  nextTopology.instruments = reindexed;
  nextTopology.staves = [...topology.staves];
  nextTopology.staffTrackMappings = [...topology.staffTrackMappings];
  nextTopology.groups = rebuildTopologyGroups({
    projectId: String(input.context.projectId ?? "project-topology"),
    instruments: reindexed,
    staves: topology.staves,
    previousGroups: topology.groups,
  });

  const changeSet = normalizeTopologyChangeSet({
    reorderedInstrumentIds: [payload.instrumentId],
    affectedFamilyIds: familyMembershipChanged
      ? [previousFamily, nextFamily]
      : [previousFamily],
  });

  return {
    ok: true,
    diagnostics,
    details: {
      instrumentId: payload.instrumentId,
      nextTopology,
      changeSet,
      previousFamily,
      nextFamily,
      familyMembershipChanged,
    },
    changeSet,
  };
}
