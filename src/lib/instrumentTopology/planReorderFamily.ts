/**
 * Phase 3H.3 — Pure planner for REORDER_FAMILY_V1.
 */

import type { InstrumentDefinition } from "@/types/orchestralScore";
import { normalizeTopologyChangeSet } from "./changeSet";
import type { ReorderFamilyPayloadV1 } from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnostic,
} from "./diagnostics";
import {
  partitionInstrumentsByScoreFamily,
} from "./canonicalFamilyOrder";
import { rebuildTopologyGroups } from "./rebuildTopologyGroups";
import type { ScoreFamily, TopologyChangeSet } from "./types";
import {
  cloneScoreTopologySnapshot,
  emptyScoreTopologySnapshot,
  orderedInstruments,
  reindexInstrumentScoreOrders,
  type ScoreTopologySnapshot,
} from "./scoreTopologySnapshot";

export type ReorderFamilyPlanDetails = {
  familyId: ScoreFamily;
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
};

export type PlanReorderFamilyResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: ReorderFamilyPlanDetails;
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

export function planReorderFamily(input: {
  state: { scoreTopology?: ScoreTopologySnapshot | null };
  command: {
    payload: ReorderFamilyPayloadV1;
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
}): PlanReorderFamilyResult {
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
  const blocks = partitionInstrumentsByScoreFamily(ordered);
  const movingIdx = blocks.findIndex((b) => b.family === payload.familyId);
  if (movingIdx < 0) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_FAMILY_NOT_FOUND,
        "error",
        `Family block not found: "${payload.familyId}"`,
        [payload.familyId]
      )
    );
    return { ok: false, diagnostics };
  }

  const anchorFamily =
    "beforeFamilyId" in payload && payload.beforeFamilyId !== undefined
      ? payload.beforeFamilyId
      : payload.afterFamilyId;

  if (anchorFamily === undefined) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DESTINATION_INVALID,
        "error",
        "Reorder family requires beforeFamilyId or afterFamilyId"
      )
    );
    return { ok: false, diagnostics };
  }

  if (anchorFamily === payload.familyId) {
    return {
      ok: true,
      diagnostics: [
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_REORDER_NOOP,
          "info",
          "Family destination equals moving family"
        ),
      ],
    };
  }

  const remaining = blocks.filter((b) => b.family !== payload.familyId);
  const anchorIdx = remaining.findIndex((b) => b.family === anchorFamily);
  if (anchorIdx < 0) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_FAMILY_NOT_FOUND,
        "error",
        `Destination family not found: "${anchorFamily}"`,
        [anchorFamily]
      )
    );
    return { ok: false, diagnostics };
  }

  const insertAt =
    "beforeFamilyId" in payload && payload.beforeFamilyId !== undefined
      ? anchorIdx
      : anchorIdx + 1;

  const moving = blocks[movingIdx]!;
  const nextBlocks = [...remaining];
  nextBlocks.splice(insertAt, 0, moving);

  const nextOrdered = reindexInstrumentScoreOrders(
    nextBlocks.flatMap((b) => b.instruments)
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
          "Family reorder produced no order change"
        ),
      ],
    };
  }

  const nextTopology: ScoreTopologySnapshot = {
    instruments: nextOrdered,
    staves: [...topology.staves],
    staffTrackMappings: [...topology.staffTrackMappings],
    groups: rebuildTopologyGroups({
      projectId: String(input.context.projectId ?? "project-topology"),
      instruments: nextOrdered,
      staves: topology.staves,
      previousGroups: topology.groups,
    }),
  };

  const changeSet = normalizeTopologyChangeSet({
    reorderedInstrumentIds: moving.instruments.map((i) => i.id),
    affectedFamilyIds: [payload.familyId, anchorFamily],
  });

  return {
    ok: true,
    diagnostics,
    details: {
      familyId: payload.familyId,
      nextTopology,
      changeSet,
    },
    changeSet,
  };
}
