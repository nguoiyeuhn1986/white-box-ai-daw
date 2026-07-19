/**
 * Phase 4.4 — UPDATE / REMOVE section-mode span + SET_DIVISI_ASSIGNMENT planners.
 * Semantics-only mutations — never mint/delete staves or move notes.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type {
  InstrumentDefinition,
  StaffDefinition,
  StaffTrackMapping,
} from "@/types/orchestralScore";
import { normalizeTopologyChangeSet } from "./changeSet";
import type {
  RemoveSectionModeSpanPayloadV1,
  SetDivisiAssignmentPayloadV1,
  UpdateSectionModeSpanPayloadV1,
} from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnostic,
} from "./diagnostics";
import {
  cloneDivisiStructure,
  compareScorePositionAnchors,
  divisiRangesOverlap,
  toPersistedDivisiMode,
  type DivisiStructureId,
} from "./divisiTypes";
import { isSectionPlayingModeEligible } from "./registryDivisiCapabilities";
import {
  cloneScoreTopologySnapshot,
  emptyScoreTopologySnapshot,
  listDivisiStructures,
  type ScoreTopologySnapshot,
} from "./scoreTopologySnapshot";
import type { TopologyChangeSet } from "./types";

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

export type UpdateSectionModeSpanPlanDetails = {
  sectionModeSpanId: DivisiStructureId;
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
};

export type PlanUpdateSectionModeSpanResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: UpdateSectionModeSpanPlanDetails;
  changeSet?: TopologyChangeSet;
};

export function planUpdateSectionModeSpan(input: {
  state: CommandBusHistoryState;
  command: {
    payload: UpdateSectionModeSpanPayloadV1;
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
}): PlanUpdateSectionModeSpanResult {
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
        `expectedRevision mismatch`
      )
    );
    return { ok: false, diagnostics };
  }

  const topology = bootstrapTopology({
    stateTopology: input.state.scoreTopology,
    contextDocument: input.context.scoreDocument,
  });
  const structures = listDivisiStructures(topology);
  const index = structures.findIndex(
    (s) => String(s.id) === String(payload.sectionModeSpanId)
  );
  if (index < 0) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DIVISI_NOT_FOUND,
        "error",
        `Section mode span not found: "${String(payload.sectionModeSpanId)}"`,
        [String(payload.sectionModeSpanId)]
      )
    );
    return { ok: false, diagnostics };
  }

  const current = structures[index]!;
  if (!current.semanticsOnly) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DIVISI_UPDATE_REJECTED,
        "error",
        "UPDATE_SECTION_MODE_SPAN_V1 only applies to semantics-only spans",
        [String(current.id)]
      )
    );
    return { ok: false, diagnostics };
  }

  const next = cloneDivisiStructure(current);
  if (payload.end !== undefined) {
    next.end =
      payload.end === null
        ? undefined
        : {
            measureId: payload.end.measureId,
            position: {
              numerator: payload.end.position.numerator,
              denominator: payload.end.position.denominator,
            },
          };
  }
  if (
    next.end &&
    compareScorePositionAnchors(
      next.start,
      next.end,
      input.context.measureOrder
    ) >= 0
  ) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DIVISI_RANGE_INVALID,
        "error",
        "Section mode span start must precede end",
        [String(next.id)]
      )
    );
    return { ok: false, diagnostics };
  }

  if (payload.mode !== undefined) {
    const instrument = topology.instruments.find(
      (i) => String(i.id) === String(next.instrumentId)
    );
    if (
      !instrument ||
      !isSectionPlayingModeEligible({
        registryInstrumentId: instrument.templateKey,
        mode: payload.mode,
      })
    ) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DIVISI_UNSUPPORTED,
          "error",
          `Mode "${payload.mode}" unsupported for instrument`,
          [String(next.instrumentId)]
        )
      );
      return { ok: false, diagnostics };
    }
    next.mode = toPersistedDivisiMode(payload.mode);
  }

  if (payload.staffIds) {
    if (!payload.staffIds.length) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DIVISI_SOURCE_STAFF_INVALID,
          "error",
          "staffIds must include at least one staff",
          [String(next.id)]
        )
      );
      return { ok: false, diagnostics };
    }
    next.sourceStaffId = payload.staffIds[0]!;
    next.divisionStaffIds = payload.staffIds.slice(1);
  }

  if (payload.labels) next.labels = [...payload.labels];
  if (payload.labelPolicy !== undefined) {
    next.labelPolicy =
      payload.labelPolicy === null ? undefined : { ...payload.labelPolicy };
  }
  if (payload.assignment !== undefined) {
    next.assignment =
      payload.assignment === null
        ? undefined
        : {
            lanes: payload.assignment.lanes.map((lane) => ({
              laneId: lane.laneId,
              staffId: lane.staffId,
              voiceIds: lane.voiceIds ? [...lane.voiceIds] : undefined,
              label: lane.label,
            })),
          };
  }

  for (const other of structures) {
    if (String(other.id) === String(next.id)) continue;
    if (String(other.instrumentId) !== String(next.instrumentId)) continue;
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
          `Updated span overlaps "${String(other.id)}"`,
          [String(other.id)]
        )
      );
      return { ok: false, diagnostics };
    }
  }

  const nextTopology = cloneScoreTopologySnapshot(topology);
  const nextList = [...listDivisiStructures(nextTopology)];
  nextList[index] = next;
  nextTopology.divisiStructures = nextList;

  const changeSet = normalizeTopologyChangeSet({
    affectedFamilyIds: [],
    reorderedStaffIds: [next.sourceStaffId, ...next.divisionStaffIds],
  });

  return {
    ok: true,
    diagnostics,
    details: {
      sectionModeSpanId: next.id,
      nextTopology,
      changeSet,
    },
    changeSet,
  };
}

export type RemoveSectionModeSpanPlanDetails = {
  sectionModeSpanId: DivisiStructureId;
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
};

export type PlanRemoveSectionModeSpanResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: RemoveSectionModeSpanPlanDetails;
  changeSet?: TopologyChangeSet;
};

export function planRemoveSectionModeSpan(input: {
  state: CommandBusHistoryState;
  command: {
    payload: RemoveSectionModeSpanPayloadV1;
    expectedRevision?: number;
  };
  context: {
    currentRevision: number;
    scoreDocument?: {
      instruments?: readonly InstrumentDefinition[];
      staves?: readonly StaffDefinition[];
      groups?: ScoreTopologySnapshot["groups"];
      staffTrackMappings?: readonly StaffTrackMapping[];
      divisiStructures?: ScoreTopologySnapshot["divisiStructures"];
    };
  };
}): PlanRemoveSectionModeSpanResult {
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
        `expectedRevision mismatch`
      )
    );
    return { ok: false, diagnostics };
  }

  const topology = bootstrapTopology({
    stateTopology: input.state.scoreTopology,
    contextDocument: input.context.scoreDocument,
  });
  const structures = listDivisiStructures(topology);
  const found = structures.find(
    (s) => String(s.id) === String(payload.sectionModeSpanId)
  );
  if (!found) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DIVISI_NOT_FOUND,
        "error",
        `Section mode span not found: "${String(payload.sectionModeSpanId)}"`,
        [String(payload.sectionModeSpanId)]
      )
    );
    return { ok: false, diagnostics };
  }
  if (!found.semanticsOnly) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DIVISI_UPDATE_REJECTED,
        "error",
        "REMOVE_SECTION_MODE_SPAN_V1 only removes semantics-only spans",
        [String(found.id)]
      )
    );
    return { ok: false, diagnostics };
  }

  const nextTopology = cloneScoreTopologySnapshot(topology);
  nextTopology.divisiStructures = listDivisiStructures(nextTopology).filter(
    (s) => String(s.id) !== String(found.id)
  );

  const changeSet = normalizeTopologyChangeSet({
    affectedFamilyIds: [],
    reorderedStaffIds: [found.sourceStaffId, ...found.divisionStaffIds],
  });

  return {
    ok: true,
    diagnostics,
    details: {
      sectionModeSpanId: found.id,
      nextTopology,
      changeSet,
    },
    changeSet,
  };
}

export type SetDivisiAssignmentPlanDetails = {
  sectionModeSpanId: DivisiStructureId;
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
};

export type PlanSetDivisiAssignmentResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: SetDivisiAssignmentPlanDetails;
  changeSet?: TopologyChangeSet;
};

export function planSetDivisiAssignment(input: {
  state: CommandBusHistoryState;
  command: {
    payload: SetDivisiAssignmentPayloadV1;
    expectedRevision?: number;
  };
  context: {
    currentRevision: number;
    scoreDocument?: {
      instruments?: readonly InstrumentDefinition[];
      staves?: readonly StaffDefinition[];
      groups?: ScoreTopologySnapshot["groups"];
      staffTrackMappings?: readonly StaffTrackMapping[];
      divisiStructures?: ScoreTopologySnapshot["divisiStructures"];
    };
  };
}): PlanSetDivisiAssignmentResult {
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
        `expectedRevision mismatch`
      )
    );
    return { ok: false, diagnostics };
  }

  const topology = bootstrapTopology({
    stateTopology: input.state.scoreTopology,
    contextDocument: input.context.scoreDocument,
  });
  const structures = listDivisiStructures(topology);
  const index = structures.findIndex(
    (s) => String(s.id) === String(payload.sectionModeSpanId)
  );
  if (index < 0) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DIVISI_NOT_FOUND,
        "error",
        `Section mode span not found: "${String(payload.sectionModeSpanId)}"`,
        [String(payload.sectionModeSpanId)]
      )
    );
    return { ok: false, diagnostics };
  }

  const current = structures[index]!;
  const staffIdSet = new Set([
    String(current.sourceStaffId),
    ...current.divisionStaffIds.map(String),
  ]);
  if (payload.assignment) {
    for (const lane of payload.assignment.lanes) {
      if (lane.staffId && !staffIdSet.has(String(lane.staffId))) {
        diagnostics.push(
          topologyDiagnostic(
            TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DIVISI_VOICE_MAPPING_INVALID,
            "error",
            `Assignment lane staffId not in span staffIds`,
            [lane.laneId]
          )
        );
        return { ok: false, diagnostics };
      }
    }
  }

  const next = cloneDivisiStructure(current);
  next.assignment =
    payload.assignment === null
      ? undefined
      : {
          lanes: payload.assignment.lanes.map((lane) => ({
            laneId: lane.laneId,
            staffId: lane.staffId,
            voiceIds: lane.voiceIds ? [...lane.voiceIds] : undefined,
            label: lane.label,
          })),
        };

  const nextTopology = cloneScoreTopologySnapshot(topology);
  const nextList = [...listDivisiStructures(nextTopology)];
  nextList[index] = next;
  nextTopology.divisiStructures = nextList;

  const changeSet = normalizeTopologyChangeSet({
    affectedFamilyIds: [],
    reorderedStaffIds: [next.sourceStaffId, ...next.divisionStaffIds],
  });

  return {
    ok: true,
    diagnostics,
    details: {
      sectionModeSpanId: next.id,
      nextTopology,
      changeSet,
    },
    changeSet,
  };
}
