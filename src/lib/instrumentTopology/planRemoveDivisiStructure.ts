/**
 * Phase 3H.5 — Pure planner for REMOVE_DIVISI_STRUCTURE_V1.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type {
  InstrumentDefinition,
  InstrumentStaffTemplate,
  StaffDefinition,
  StaffId,
  StaffTrackMapping,
} from "@/types/orchestralScore";
import { normalizeTopologyChangeSet } from "./changeSet";
import type { RemoveDivisiStructurePayloadV1 } from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnostic,
} from "./diagnostics";
import {
  cloneDivisiStructure,
  type DivisiStructureId,
} from "./divisiTypes";
import { rebuildTopologyGroups } from "./rebuildTopologyGroups";
import {
  cloneScoreTopologySnapshot,
  emptyScoreTopologySnapshot,
  listDivisiStructures,
  type ScoreTopologySnapshot,
} from "./scoreTopologySnapshot";
import type { TopologyChangeSet } from "./types";

export type RemoveDivisiStructurePlanDetails = {
  divisiStructureId: DivisiStructureId;
  removedStaffIds: readonly StaffId[];
  ownedNoteIds: readonly string[];
  remappedNoteIds: readonly string[];
  routingUpdates: readonly { noteId: string; staffId: StaffId }[];
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
};

export type PlanRemoveDivisiStructureResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: RemoveDivisiStructurePlanDetails;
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

function notesOnStaves(
  state: CommandBusHistoryState,
  staffIds: readonly StaffId[]
): string[] {
  const staffSet = new Set(staffIds.map(String));
  const ids: string[] = [];
  for (const [noteId, assignment] of Object.entries(
    state.noteRouting?.assignments ?? {}
  )) {
    if (assignment && staffSet.has(String(assignment.staffId))) {
      ids.push(noteId);
    }
  }
  return ids;
}

export function planRemoveDivisiStructure(input: {
  state: CommandBusHistoryState;
  command: {
    payload: RemoveDivisiStructurePayloadV1;
    expectedRevision?: number;
  };
  context: {
    currentRevision: number;
    projectId?: string;
    scoreDocument?: {
      instruments?: readonly InstrumentDefinition[];
      staves?: readonly StaffDefinition[];
      groups?: ScoreTopologySnapshot["groups"];
      staffTrackMappings?: readonly StaffTrackMapping[];
      divisiStructures?: ScoreTopologySnapshot["divisiStructures"];
    };
  };
}): PlanRemoveDivisiStructureResult {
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

  const populated = notesOnStaves(input.state, current.divisionStaffIds);

  if (payload.contentPolicy === "requireEmpty" && populated.length > 0) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_CONTENT_NOT_EMPTY,
        "error",
        "requireEmpty rejected: division staves still have notes",
        populated.slice(0, 8)
      )
    );
    return { ok: false, diagnostics };
  }

  const routingUpdates: { noteId: string; staffId: StaffId }[] = [];
  if (payload.contentPolicy === "mapToSource") {
    for (const noteId of populated) {
      routingUpdates.push({
        noteId,
        staffId: current.sourceStaffId,
      });
    }
  }

  const ownedNoteIds =
    payload.contentPolicy === "deleteContents" ? populated : [];

  const removeSet = new Set(current.divisionStaffIds.map(String));
  const instrument = topology.instruments.find(
    (i) => String(i.id) === String(current.instrumentId)
  );
  if (!instrument) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_INSTRUMENT_NOT_FOUND,
        "error",
        `Instrument not found for divisi: "${String(current.instrumentId)}"`,
        [String(current.instrumentId)]
      )
    );
    return { ok: false, diagnostics };
  }

  const remainingOwned = topology.staves
    .filter(
      (s) =>
        String(s.instrumentId) === String(instrument.id) &&
        !removeSet.has(String(s.id))
    )
    .sort((a, b) => a.staffIndex - b.staffIndex)
    .map((s, i) => ({ ...s, staffIndex: i }));

  const roleByStaffId = new Map<string, InstrumentStaffTemplate["role"]>();
  for (const s of topology.staves.filter(
    (st) => String(st.instrumentId) === String(instrument.id)
  )) {
    const tmpl =
      instrument.staffTemplates.find((t) => t.staffIndex === s.staffIndex) ??
      instrument.staffTemplates[s.staffIndex];
    if (tmpl?.role) roleByStaffId.set(String(s.id), tmpl.role);
  }

  const nextTemplates: InstrumentStaffTemplate[] = remainingOwned.map((s) => ({
    staffIndex: s.staffIndex,
    defaultClef: s.defaultClef,
    role:
      roleByStaffId.get(String(s.id)) === "divisi"
        ? "main"
        : (roleByStaffId.get(String(s.id)) ??
          (s.staffIndex === 0 ? "main" : "auxiliary")),
  }));

  // Preserve non-divisi roles from prior templates by staff id.
  for (let i = 0; i < remainingOwned.length; i += 1) {
    const sid = String(remainingOwned[i]!.id);
    const prior = roleByStaffId.get(sid);
    if (prior && prior !== "divisi") {
      nextTemplates[i] = {
        ...nextTemplates[i]!,
        role: prior,
      };
    }
  }

  const remainingDivisi = structures
    .filter((d) => String(d.id) !== String(current.id))
    .map(cloneDivisiStructure);
  const stillHasDivisi = remainingDivisi.some(
    (d) => String(d.instrumentId) === String(instrument.id)
  );

  const nextInstruments = topology.instruments.map((inst) =>
    String(inst.id) === String(instrument.id)
      ? {
          ...inst,
          staffTemplates: nextTemplates,
          supportsDivisi: stillHasDivisi ? true : inst.supportsDivisi,
        }
      : inst
  );

  const otherStaves = topology.staves.filter(
    (s) => String(s.instrumentId) !== String(instrument.id)
  );
  const nextStaves = [...otherStaves, ...remainingOwned];
  const nextMappings = topology.staffTrackMappings.filter(
    (m) => !removeSet.has(String(m.staffId))
  );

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
    divisiStructures: remainingDivisi,
  };

  const changeSet = normalizeTopologyChangeSet({
    removedStaffIds: current.divisionStaffIds,
    reorderedStaffIds: remainingOwned.map((s) => s.id),
    affectedFamilyIds: [instrument.family],
  });

  return {
    ok: true,
    diagnostics,
    details: {
      divisiStructureId: current.id,
      removedStaffIds: current.divisionStaffIds,
      ownedNoteIds,
      remappedNoteIds: routingUpdates.map((u) => u.noteId),
      routingUpdates,
      nextTopology,
      changeSet,
    },
    changeSet,
  };
}
