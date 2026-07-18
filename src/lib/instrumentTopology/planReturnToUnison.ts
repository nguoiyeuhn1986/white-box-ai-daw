/**
 * Phase 3H.5 — Pure planner for RETURN_TO_UNISON_V1.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type {
  InstrumentDefinition,
  StaffDefinition,
  StaffId,
  StaffTrackMapping,
} from "@/types/orchestralScore";
import { normalizeTopologyChangeSet } from "./changeSet";
import type { ReturnToUnisonPayloadV1 } from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnostic,
} from "./diagnostics";
import {
  cloneDivisiStructure,
  compareScorePositionAnchors,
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

export type ReturnToUnisonPlanDetails = {
  divisiStructureId: DivisiStructureId;
  remappedNoteIds: readonly string[];
  routingUpdates: readonly { noteId: string; staffId: StaffId }[];
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
};

export type PlanReturnToUnisonResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: ReturnToUnisonPlanDetails;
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

function notesOnDivisionStaves(
  state: CommandBusHistoryState,
  divisionStaffIds: readonly StaffId[]
): string[] {
  const staffSet = new Set(divisionStaffIds.map(String));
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

export function planReturnToUnison(input: {
  state: CommandBusHistoryState;
  command: {
    payload: ReturnToUnisonPayloadV1;
    expectedRevision?: number;
  };
  context: {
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
}): PlanReturnToUnisonResult {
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

  if (
    compareScorePositionAnchors(
      current.start,
      payload.end,
      input.context.measureOrder
    ) > 0
  ) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DIVISI_RANGE_INVALID,
        "error",
        "Return-to-unison end must not precede divisi start"
      )
    );
    return { ok: false, diagnostics };
  }

  const populated = notesOnDivisionStaves(
    input.state,
    current.divisionStaffIds
  );

  if (
    payload.contentPolicy === "requireEmptyDivisionStaves" &&
    populated.length > 0
  ) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_CONTENT_NOT_EMPTY,
        "error",
        "requireEmptyDivisionStaves rejected: division staves still have notes",
        populated.slice(0, 8)
      )
    );
    return { ok: false, diagnostics };
  }

  const next = cloneDivisiStructure(current);
  next.end = {
    measureId: payload.end.measureId,
    position: { ...payload.end.position },
  };
  next.mode = "unis";

  const routingUpdates: { noteId: string; staffId: StaffId }[] = [];
  if (payload.contentPolicy === "mapDivisionStavesToSource") {
    for (const noteId of populated) {
      routingUpdates.push({
        noteId,
        staffId: current.sourceStaffId,
      });
    }
  }

  let nextStaves = [...topology.staves];
  if (
    payload.contentPolicy === "keepDivisionStavesHidden" ||
    payload.contentPolicy === "requireEmptyDivisionStaves" ||
    payload.contentPolicy === "mapDivisionStavesToSource"
  ) {
    const hide = new Set(current.divisionStaffIds.map(String));
    nextStaves = nextStaves.map((s) =>
      hide.has(String(s.id))
        ? { ...s, visible: false, showEmptyStaff: false }
        : s
    );
  }

  const instrument = topology.instruments.find(
    (i) => String(i.id) === String(current.instrumentId)
  );

  const nextTopology: ScoreTopologySnapshot = {
    instruments: [...topology.instruments],
    staves: nextStaves,
    staffTrackMappings: [...topology.staffTrackMappings],
    groups: rebuildTopologyGroups({
      projectId: String(input.context.projectId ?? "project-topology"),
      instruments: topology.instruments,
      staves: nextStaves,
      previousGroups: topology.groups,
    }),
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
      remappedNoteIds: routingUpdates.map((u) => u.noteId),
      routingUpdates,
      nextTopology,
      changeSet,
    },
    changeSet,
  };
}
