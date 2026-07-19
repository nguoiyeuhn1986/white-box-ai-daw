/**
 * Phase 4.4 — Pure planner for CREATE_SECTION_MODE_SPAN_V1.
 * Semantics-only: no staff creation, no note redistribution.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type {
  InstrumentDefinition,
  StaffDefinition,
  StaffId,
  StaffTrackMapping,
} from "@/types/orchestralScore";
import { normalizeTopologyChangeSet } from "./changeSet";
import type { CreateSectionModeSpanPayloadV1 } from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnostic,
} from "./diagnostics";
import {
  compareScorePositionAnchors,
  defaultDivisiLabels,
  divisiRangesOverlap,
  toPersistedDivisiMode,
  type DivisiStructure,
  type DivisiStructureId,
} from "./divisiTypes";
import { isSectionPlayingModeEligible } from "./registryDivisiCapabilities";
import {
  cloneScoreTopologySnapshot,
  emptyScoreTopologySnapshot,
  listDivisiStructures,
  type ScoreTopologySnapshot,
} from "./scoreTopologySnapshot";
import { createTopologyIdFactory } from "./topologyIdentity";
import type { TopologyChangeSet } from "./types";

export type CreateSectionModeSpanPlanDetails = {
  createdSectionModeSpanId: DivisiStructureId;
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
};

export type PlanCreateSectionModeSpanResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: CreateSectionModeSpanPlanDetails;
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

export function planCreateSectionModeSpan(input: {
  state: CommandBusHistoryState;
  command: {
    payload: CreateSectionModeSpanPayloadV1;
    expectedRevision?: number;
  };
  context: {
    idFactory?: EditingIdFactory;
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
}): PlanCreateSectionModeSpanResult {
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

  const instrument = topology.instruments.find(
    (i) => String(i.id) === String(payload.instrumentId)
  );
  if (!instrument) {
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

  if (
    !isSectionPlayingModeEligible({
      registryInstrumentId: instrument.templateKey,
      mode: payload.mode,
    })
  ) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DIVISI_UNSUPPORTED,
        "error",
        `Registry instrument "${instrument.templateKey}" does not support section mode "${payload.mode}"`,
        [String(instrument.id), instrument.templateKey, payload.mode]
      )
    );
    return { ok: false, diagnostics };
  }

  if (!payload.staffIds.length) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DIVISI_SOURCE_STAFF_INVALID,
        "error",
        "staffIds must include at least one existing staff",
        [String(instrument.id)]
      )
    );
    return { ok: false, diagnostics };
  }

  const ownedStaffIds = new Set(
    topology.staves
      .filter((s) => String(s.instrumentId) === String(instrument.id))
      .map((s) => String(s.id))
  );
  for (const staffId of payload.staffIds) {
    if (!ownedStaffIds.has(String(staffId))) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DIVISI_SOURCE_STAFF_INVALID,
          "error",
          `staffId "${String(staffId)}" must belong to instrument "${String(instrument.id)}"`,
          [String(staffId)]
        )
      );
      return { ok: false, diagnostics };
    }
  }

  if (
    payload.end &&
    compareScorePositionAnchors(
      payload.start,
      payload.end,
      input.context.measureOrder
    ) >= 0
  ) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DIVISI_RANGE_INVALID,
        "error",
        "Section mode span start must precede end",
        [String(instrument.id)]
      )
    );
    return { ok: false, diagnostics };
  }

  for (const existing of listDivisiStructures(topology)) {
    if (String(existing.instrumentId) !== String(instrument.id)) continue;
    if (
      divisiRangesOverlap({
        aStart: payload.start,
        aEnd: payload.end,
        bStart: existing.start,
        bEnd: existing.end,
        measureOrder: input.context.measureOrder,
      })
    ) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DIVISI_OVERLAP,
          "error",
          `Section mode span overlaps existing structure "${String(existing.id)}"`,
          [String(existing.id)]
        )
      );
      return { ok: false, diagnostics };
    }
  }

  if (payload.assignment) {
    for (const lane of payload.assignment.lanes) {
      if (
        lane.staffId &&
        !payload.staffIds.some((id) => String(id) === String(lane.staffId))
      ) {
        diagnostics.push(
          topologyDiagnostic(
            TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DIVISI_VOICE_MAPPING_INVALID,
            "error",
            `Assignment lane staffId "${String(lane.staffId)}" is not in staffIds`,
            [lane.laneId]
          )
        );
        return { ok: false, diagnostics };
      }
    }
  }

  if (!input.context.idFactory) {
    return { ok: true, diagnostics };
  }

  const ids = createTopologyIdFactory(input.context.idFactory);
  const spanId = ids.nextDivisiStructureId();
  const sourceStaffId = payload.staffIds[0] as StaffId;
  const divisionStaffIds = payload.staffIds.slice(1);
  const persistedMode = toPersistedDivisiMode(payload.mode);
  const labels =
    payload.labels ??
    (payload.mode === "unison"
      ? ["unis."]
      : defaultDivisiLabels(payload.mode, Math.max(2, payload.staffIds.length)));

  const structure: DivisiStructure = {
    id: spanId,
    instrumentId: instrument.id,
    start: {
      measureId: payload.start.measureId,
      position: {
        numerator: payload.start.position.numerator,
        denominator: payload.start.position.denominator,
      },
    },
    end: payload.end
      ? {
          measureId: payload.end.measureId,
          position: {
            numerator: payload.end.position.numerator,
            denominator: payload.end.position.denominator,
          },
        }
      : undefined,
    sourceStaffId,
    divisionStaffIds: [...divisionStaffIds],
    labels: [...labels],
    mode: persistedMode,
    assignment: payload.assignment
      ? {
          lanes: payload.assignment.lanes.map((lane) => ({
            laneId: lane.laneId,
            staffId: lane.staffId,
            voiceIds: lane.voiceIds ? [...lane.voiceIds] : undefined,
            label: lane.label,
          })),
        }
      : undefined,
    labelPolicy: payload.labelPolicy
      ? { ...payload.labelPolicy }
      : undefined,
    semanticsOnly: true,
  };

  const nextTopology = cloneScoreTopologySnapshot(topology);
  nextTopology.divisiStructures = [
    ...listDivisiStructures(nextTopology),
    structure,
  ];

  const changeSet = normalizeTopologyChangeSet({
    affectedFamilyIds: [instrument.family],
    reorderedStaffIds: payload.staffIds,
    affectedDivisiStructureIds: [String(spanId)],
    invalidation: { sectionDivisiSpansChanged: true },
  });

  return {
    ok: true,
    diagnostics,
    details: {
      createdSectionModeSpanId: spanId,
      nextTopology,
      changeSet,
    },
    changeSet,
  };
}