/**
 * Phase 3H.5 — Pure planner for CREATE_DIVISI_STRUCTURE_V1.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type {
  InstrumentDefinition,
  InstrumentStaffTemplate,
  StaffDefinition,
  StaffId,
  StaffTrackMapping,
} from "@/types/orchestralScore";
import { normalizeTopologyChangeSet } from "./changeSet";
import type { CreateDivisiStructurePayloadV1 } from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnostic,
} from "./diagnostics";
import {
  compareScorePositionAnchors,
  defaultDivisiLabels,
  divisionStaffCountForMode,
  divisiRangesOverlap,
  type DivisiStructure,
  type DivisiStructureId,
} from "./divisiTypes";
import { isDivisiModeEligible } from "./registryDivisiCapabilities";
import { rebuildTopologyGroups } from "./rebuildTopologyGroups";
import {
  cloneScoreTopologySnapshot,
  emptyScoreTopologySnapshot,
  listDivisiStructures,
  type ScoreTopologySnapshot,
} from "./scoreTopologySnapshot";
import { createTopologyIdFactory } from "./topologyIdentity";
import type { TopologyChangeSet } from "./types";

export type CreateDivisiStructurePlanDetails = {
  createdDivisiStructureId: DivisiStructureId;
  createdStaffIds: readonly StaffId[];
  remappedNoteIds: readonly string[];
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
  /** Staff routing updates: noteId → division staffId (voice preserved). */
  routingUpdates: readonly { noteId: string; staffId: StaffId }[];
};

export type PlanCreateDivisiStructureResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: CreateDivisiStructurePlanDetails;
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

export function planCreateDivisiStructure(input: {
  state: CommandBusHistoryState;
  command: {
    payload: CreateDivisiStructurePayloadV1;
    expectedRevision?: number;
  };
  context: {
    idFactory?: EditingIdFactory;
    currentRevision: number;
    projectId?: string;
    measureOrder?: ReadonlyMap<string, number>;
    scoreDocument?: {
      instruments?: readonly InstrumentDefinition[];
      staves?: readonly StaffDefinition[];
      groups?: ScoreTopologySnapshot["groups"];
      staffTrackMappings?: readonly StaffTrackMapping[];
      divisiStructures?: ScoreTopologySnapshot["divisiStructures"];
    };
  };
}): PlanCreateDivisiStructureResult {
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
    !isDivisiModeEligible({
      registryInstrumentId: instrument.templateKey,
      mode: payload.mode,
    })
  ) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DIVISI_UNSUPPORTED,
        "error",
        `Registry instrument "${instrument.templateKey}" does not support divisi mode "${payload.mode}"`,
        [String(instrument.id), instrument.templateKey, payload.mode]
      )
    );
    return { ok: false, diagnostics };
  }

  const sourceStaff = topology.staves.find(
    (s) => String(s.id) === String(payload.sourceStaffId)
  );
  if (
    !sourceStaff ||
    String(sourceStaff.instrumentId) !== String(instrument.id)
  ) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DIVISI_SOURCE_STAFF_INVALID,
        "error",
        `sourceStaffId must belong to instrument "${String(instrument.id)}"`,
        [String(payload.sourceStaffId)]
      )
    );
    return { ok: false, diagnostics };
  }

  const count = divisionStaffCountForMode(payload.mode, payload.divisiCount);
  if (count === null) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DIVISI_RANGE_INVALID,
        "error",
        `Invalid division staff count for mode "${payload.mode}"`,
        [String(instrument.id)]
      )
    );
    return { ok: false, diagnostics };
  }

  if (
    payload.end &&
    compareScorePositionAnchors(
      payload.start,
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

  const existing = listDivisiStructures(topology).filter(
    (d) => String(d.instrumentId) === String(instrument.id)
  );
  for (const other of existing) {
    if (
      divisiRangesOverlap({
        aStart: payload.start,
        aEnd: payload.end,
        bStart: other.start,
        bEnd: other.end,
        measureOrder: input.context.measureOrder,
      })
    ) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DIVISI_OVERLAP,
          "error",
          `Overlapping incompatible divisi with "${String(other.id)}"`,
          [String(other.id)]
        )
      );
      return { ok: false, diagnostics };
    }
  }

  // Validate voice mapping (all-or-nothing) before minting IDs.
  const routingUpdates: { noteId: string; staffId: StaffId }[] = [];
  if (payload.noteDistribution.kind === "mapSelectedVoicesToDivisionStaves") {
    const mapping = payload.noteDistribution.voiceToStaffMapping;
    if (mapping.length === 0) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DIVISI_VOICE_MAPPING_INVALID,
          "error",
          "mapSelectedVoicesToDivisionStaves requires at least one voice mapping"
        )
      );
      return { ok: false, diagnostics };
    }
    for (const entry of mapping) {
      if (
        entry.divisionStaffIndex < 0 ||
        entry.divisionStaffIndex >= count ||
        !Number.isInteger(entry.divisionStaffIndex)
      ) {
        diagnostics.push(
          topologyDiagnostic(
            TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DIVISI_VOICE_MAPPING_INVALID,
            "error",
            `Invalid divisionStaffIndex ${String(entry.divisionStaffIndex)} for voice "${String(entry.voiceId)}"`,
            [String(entry.voiceId)]
          )
        );
        return { ok: false, diagnostics };
      }
    }
  }

  if (!input.context.idFactory) {
    return { ok: true, diagnostics };
  }

  const idFactory = createTopologyIdFactory(input.context.idFactory);
  const structureId = idFactory.nextDivisiStructureId();
  const createdStaffIds: StaffId[] = [];
  for (let i = 0; i < count; i += 1) {
    createdStaffIds.push(idFactory.nextStaffId());
  }

  if (payload.noteDistribution.kind === "mapSelectedVoicesToDivisionStaves") {
    const voiceToIndex = new Map(
      payload.noteDistribution.voiceToStaffMapping.map((m) => [
        String(m.voiceId),
        m.divisionStaffIndex,
      ])
    );
    for (const [noteId, assignment] of Object.entries(
      input.state.noteRouting?.assignments ?? {}
    )) {
      if (!assignment) continue;
      if (String(assignment.staffId) !== String(sourceStaff.id)) continue;
      const voiceKey = assignment.voiceId ? String(assignment.voiceId) : "";
      if (!voiceKey || !voiceToIndex.has(voiceKey)) continue;
      const idx = voiceToIndex.get(voiceKey)!;
      routingUpdates.push({
        noteId,
        staffId: createdStaffIds[idx]!,
      });
    }
  }

  const labels =
    payload.labels && payload.labels.length === count
      ? [...payload.labels]
      : defaultDivisiLabels(payload.mode, count);

  const structure: DivisiStructure = {
    id: structureId,
    instrumentId: instrument.id,
    start: {
      measureId: payload.start.measureId,
      position: { ...payload.start.position },
    },
    end: payload.end
      ? {
          measureId: payload.end.measureId,
          position: { ...payload.end.position },
        }
      : undefined,
    sourceStaffId: sourceStaff.id,
    divisionStaffIds: createdStaffIds,
    labels,
    mode: payload.mode,
  };

  const owned = topology.staves
    .filter((s) => String(s.instrumentId) === String(instrument.id))
    .sort((a, b) => a.staffIndex - b.staffIndex);
  const insertAt = owned.length;
  const newStaves: StaffDefinition[] = createdStaffIds.map((id, i) => ({
    id,
    instrumentId: instrument.id,
    staffIndex: insertAt + i,
    defaultClef: sourceStaff.defaultClef,
    visible: true,
    showEmptyStaff: true,
  }));

  const nextTemplates: InstrumentStaffTemplate[] = [
    ...instrument.staffTemplates.map((t) => ({ ...t })),
    ...newStaves.map((s) => ({
      staffIndex: s.staffIndex,
      defaultClef: s.defaultClef,
      role: "divisi" as const,
    })),
  ];

  const nextInstruments = topology.instruments.map((inst) =>
    String(inst.id) === String(instrument.id)
      ? {
          ...inst,
          staffTemplates: nextTemplates,
          supportsDivisi: true,
        }
      : inst
  );

  const nextStaves = [...topology.staves, ...newStaves];
  const nextMappings: StaffTrackMapping[] = [
    ...topology.staffTrackMappings,
    ...createdStaffIds.map((staffId) => ({
      staffId,
      instrumentId: instrument.id,
      legacyInstrumentId: instrument.legacyTrackId ?? instrument.templateKey,
    })),
  ];

  const nextTopology: ScoreTopologySnapshot = {
    instruments: nextInstruments,
    staves: nextStaves,
    staffTrackMappings: nextMappings,
    groups: rebuildTopologyGroups({
      projectId: String(input.context.projectId ?? "project-topology"),
      instruments: nextInstruments,
      staves: nextStaves,
      previousGroups: topology.groups,
    }),
    divisiStructures: [...listDivisiStructures(topology), structure],
  };

  const changeSet = normalizeTopologyChangeSet({
    createdStaffIds,
    reorderedStaffIds: owned.map((s) => s.id),
    affectedFamilyIds: [instrument.family],
    affectedDivisiStructureIds: [String(structureId)],
    invalidation: {
      sectionDivisiSpansChanged: true,
      scoreGeometryChanged: true,
    },
  });

  return {
    ok: true,
    diagnostics,
    details: {
      createdDivisiStructureId: structureId,
      createdStaffIds,
      remappedNoteIds: routingUpdates.map((u) => u.noteId),
      nextTopology,
      changeSet,
      routingUpdates,
    },
    changeSet,
  };
}
