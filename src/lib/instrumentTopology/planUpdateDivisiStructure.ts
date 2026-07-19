/**
 * Phase 3H.5 — Pure planner for UPDATE_DIVISI_STRUCTURE_V1.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type {
  InstrumentDefinition,
  StaffDefinition,
  StaffTrackMapping,
} from "@/types/orchestralScore";
import { normalizeTopologyChangeSet } from "./changeSet";
import type { UpdateDivisiStructurePayloadV1 } from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnostic,
} from "./diagnostics";
import {
  cloneDivisiStructure,
  compareScorePositionAnchors,
  divisionStaffCountForMode,
  divisiRangesOverlap,
  type DivisiMode,
  type DivisiStructureId,
} from "./divisiTypes";
import {
  cloneScoreTopologySnapshot,
  emptyScoreTopologySnapshot,
  listDivisiStructures,
  type ScoreTopologySnapshot,
} from "./scoreTopologySnapshot";
import type { TopologyChangeSet } from "./types";

export type UpdateDivisiStructurePlanDetails = {
  divisiStructureId: DivisiStructureId;
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
};

export type PlanUpdateDivisiStructureResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: UpdateDivisiStructurePlanDetails;
  changeSet?: TopologyChangeSet;
};

function bootstrapTopology(input: {
  stateTopology?: ScoreTopologySnapshot | null;
  contextDocument?: {
    instruments?: readonly InstrumentDefinition[];
    staves?: readonly StaffDefinition[];
    groups?: ScoreTopologySnapshot["groups"];
    staffTrackMappings?: readonly StaffTrackMapping[];
    divisiStructures?: ScoreTopologySnapshot["divisiStructures"];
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
      divisiStructures: [...(doc.divisiStructures ?? [])],
    };
  }
  return emptyScoreTopologySnapshot();
}

function staffCountForMode(mode: DivisiMode, existingCount: number): number | null {
  if (mode === "unis" || mode === "unison") return existingCount;
  return divisionStaffCountForMode(mode, existingCount);
}

export function planUpdateDivisiStructure(input: {
  state: CommandBusHistoryState;
  command: {
    payload: UpdateDivisiStructurePayloadV1;
    expectedRevision?: number;
  };
  context: {
    currentRevision: number;
    measureOrder?: ReadonlyMap<string, number>;
    scoreDocument?: {
      instruments?: readonly InstrumentDefinition[];
      staves?: readonly StaffDefinition[];
      groups?: ScoreTopologySnapshot["groups"];
      staffTrackMappings?: readonly StaffTrackMapping[];
      divisiStructures?: ScoreTopologySnapshot["divisiStructures"];
    };
  };
}): PlanUpdateDivisiStructureResult {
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

  const structures = listDivisiStructures(topology);
  const current = structures.find(
    (d) => String(d.id) === String(payload.divisiStructureId)
  );
  if (!current) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DIVISI_NOT_FOUND,
        "error",
        `Divisi structure not found: "${String(payload.divisiStructureId)}"`,
        [String(payload.divisiStructureId)]
      )
    );
    return { ok: false, diagnostics };
  }

  const next = cloneDivisiStructure(current);

  if (payload.mode !== undefined) {
    const nextCount = staffCountForMode(
      payload.mode,
      current.divisionStaffIds.length
    );
    if (
      nextCount === null ||
      nextCount !== current.divisionStaffIds.length
    ) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DIVISI_UPDATE_REJECTED,
          "error",
          `Mode "${payload.mode}" would change division staff count`,
          [String(current.id)]
        )
      );
      return { ok: false, diagnostics };
    }
    next.mode = payload.mode;
  }

  if (payload.labels !== undefined) {
    if (payload.labels.length !== current.divisionStaffIds.length) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DIVISI_UPDATE_REJECTED,
          "error",
          "labels length must match divisionStaffIds length",
          [String(current.id)]
        )
      );
      return { ok: false, diagnostics };
    }
    next.labels = [...payload.labels];
  }

  if (payload.end !== undefined) {
    if (payload.end === null) {
      delete next.end;
    } else {
      if (
        compareScorePositionAnchors(
          next.start,
          payload.end,
          input.context.measureOrder
        ) > 0
      ) {
        diagnostics.push(
          topologyDiagnostic(
            TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DIVISI_RANGE_INVALID,
            "error",
            "Divisi end must not precede start"
          )
        );
        return { ok: false, diagnostics };
      }
      next.end = {
        measureId: payload.end.measureId,
        position: { ...payload.end.position },
      };
    }
  }

  for (const other of structures) {
    if (String(other.id) === String(current.id)) continue;
    if (String(other.instrumentId) !== String(current.instrumentId)) continue;
    if (
      divisiRangesOverlap({
        aStart: next.start,
        aEnd: next.end,
        bStart: other.start,
        bEnd: other.end,
        measureOrder: input.context.measureOrder,
      })
    ) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DIVISI_OVERLAP,
          "error",
          `Updated range overlaps divisi "${String(other.id)}"`,
          [String(other.id)]
        )
      );
      return { ok: false, diagnostics };
    }
  }

  const instrument = topology.instruments.find(
    (i) => String(i.id) === String(current.instrumentId)
  );

  const nextTopology: ScoreTopologySnapshot = {
    ...topology,
    instruments: [...topology.instruments],
    staves: [...topology.staves],
    groups: [...topology.groups],
    staffTrackMappings: [...topology.staffTrackMappings],
    divisiStructures: structures.map((d) =>
      String(d.id) === String(current.id) ? next : cloneDivisiStructure(d)
    ),
  };

  const changeSet = normalizeTopologyChangeSet({
    reorderedStaffIds: current.divisionStaffIds,
    affectedFamilyIds: instrument ? [instrument.family] : [],
  });

  return {
    ok: true,
    diagnostics,
    details: {
      divisiStructureId: current.id,
      nextTopology,
      changeSet,
    },
    changeSet,
  };
}
