/**
 * Phase 3H.4 — Pure planner for REMOVE_AUXILIARY_STAFF_V1.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type {
  InstrumentDefinition,
  InstrumentStaffTemplate,
  StaffDefinition,
  StaffId,
  StaffTrackMapping,
} from "@/types/orchestralScore";
import { analyzeAuxiliaryStaffRemoval } from "./analyzeAuxiliaryStaffRemoval";
import { normalizeTopologyChangeSet } from "./changeSet";
import type { RemoveAuxiliaryStaffPayloadV1 } from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnostic,
} from "./diagnostics";
import { rebuildTopologyGroups } from "./rebuildTopologyGroups";
import {
  cloneScoreTopologySnapshot,
  emptyScoreTopologySnapshot,
  type ScoreTopologySnapshot,
} from "./scoreTopologySnapshot";
import type { TopologyChangeSet } from "./types";

export type RemoveAuxiliaryStaffPlanDetails = {
  removedStaffId: StaffId;
  destinationStaffId?: StaffId;
  contentPolicy: RemoveAuxiliaryStaffPayloadV1["contentPolicy"];
  ownedNoteIds: readonly string[];
  remappedNoteIds: readonly string[];
  remappedMarkIds: readonly string[];
  relationIds: readonly string[];
  engravingMarkIds: readonly string[];
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
};

export type PlanRemoveAuxiliaryStaffResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: RemoveAuxiliaryStaffPlanDetails;
  changeSet?: TopologyChangeSet;
};

function bootstrapTopology(input: {
  stateTopology?: ScoreTopologySnapshot | null;
  contextDocument?: {
    instruments?: readonly InstrumentDefinition[];
    staves?: readonly StaffDefinition[];
    groups?: ScoreTopologySnapshot["groups"];
    staffTrackMappings?: readonly StaffTrackMapping[];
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

function clefCompatible(
  source: StaffDefinition,
  destination: StaffDefinition
): boolean {
  const srcPerc = source.defaultClef === "percussion";
  const dstPerc = destination.defaultClef === "percussion";
  return srcPerc === dstPerc;
}

export function planRemoveAuxiliaryStaff(input: {
  state: CommandBusHistoryState;
  command: {
    payload: RemoveAuxiliaryStaffPayloadV1;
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
    };
  };
}): PlanRemoveAuxiliaryStaffResult {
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

  const analysis = analyzeAuxiliaryStaffRemoval({
    topology,
    state: input.state,
    staffId: payload.staffId,
  });
  if (!analysis) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_STAFF_NOT_FOUND,
        "error",
        `Staff not found: "${String(payload.staffId)}"`,
        [String(payload.staffId)]
      )
    );
    return { ok: false, diagnostics };
  }

  if (!analysis.isRemovableAuxiliary) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_CANNOT_REMOVE_PRIMARY_STAFF,
        "error",
        `Cannot remove primary/non-auxiliary staff "${String(payload.staffId)}"`,
        [String(payload.staffId)]
      )
    );
    return { ok: false, diagnostics };
  }

  if (payload.contentPolicy === "requireEmpty") {
    if (analysis.hasCanonicalContent || analysis.hasStaffScopedMarks) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_CONTENT_NOT_EMPTY,
          "error",
          `requireEmpty rejected: staff "${String(payload.staffId)}" still has notes or staff-scoped marks`,
          [
            String(payload.staffId),
            ...analysis.ownedNoteIds.slice(0, 8),
            ...analysis.staffScopedMarkIds.slice(0, 8),
          ]
        )
      );
      return { ok: false, diagnostics };
    }
  }

  let destination: StaffDefinition | undefined;
  if (payload.contentPolicy === "moveToStaff") {
    if (!payload.destinationStaffId) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_MOVE_DESTINATION_INVALID,
          "error",
          "moveToStaff requires destinationStaffId"
        )
      );
      return { ok: false, diagnostics };
    }
    destination = topology.staves.find(
      (s) => String(s.id) === String(payload.destinationStaffId)
    );
    if (!destination) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_MOVE_DESTINATION_INVALID,
          "error",
          `Destination staff not found: "${String(payload.destinationStaffId)}"`,
          [String(payload.destinationStaffId)]
        )
      );
      return { ok: false, diagnostics };
    }
    if (
      String(destination.instrumentId) !== String(analysis.instrument.id) ||
      String(destination.id) === String(analysis.staff.id)
    ) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_MOVE_DESTINATION_INVALID,
          "error",
          "Destination staff must belong to the same instrument and differ from source",
          [String(destination.id), String(analysis.instrument.id)]
        )
      );
      return { ok: false, diagnostics };
    }
    if (!clefCompatible(analysis.staff, destination)) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_STAFF_TYPE_INCOMPATIBLE,
          "error",
          "Source and destination staff clef/type are incompatible for move",
          [String(analysis.staff.id), String(destination.id)]
        )
      );
      return { ok: false, diagnostics };
    }
    if (analysis.hasUnsafeCrossStaffRelations) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_CROSS_STAFF_RELATION_UNSAFE,
          "error",
          `Unsafe cross-staff relations prevent move from staff "${String(payload.staffId)}"`,
          analysis.relationConflictIds.slice(0, 8)
        )
      );
      return { ok: false, diagnostics };
    }
  }

  const removedKey = String(analysis.staff.id);
  const owned = topology.staves
    .filter((s) => String(s.instrumentId) === String(analysis.instrument.id))
    .sort((a, b) => a.staffIndex - b.staffIndex);

  const remainingOwnedRaw = owned.filter((s) => String(s.id) !== removedKey);
  const roleByStaffId = new Map<string, InstrumentStaffTemplate["role"]>();
  for (const s of owned) {
    const tmpl =
      analysis.instrument.staffTemplates.find(
        (t) => t.staffIndex === s.staffIndex
      ) ?? analysis.instrument.staffTemplates[s.staffIndex];
    if (tmpl?.role) roleByStaffId.set(String(s.id), tmpl.role);
  }

  const remainingOwned: StaffDefinition[] = remainingOwnedRaw.map((s, i) => ({
    ...s,
    staffIndex: i,
  }));

  const nextTemplates: InstrumentStaffTemplate[] = remainingOwned.map((s) => ({
    staffIndex: s.staffIndex,
    defaultClef: s.defaultClef,
    role: roleByStaffId.get(String(s.id)) ?? (s.staffIndex === 0 ? "main" : "auxiliary"),
  }));

  const nextInstruments = topology.instruments.map((inst) =>
    String(inst.id) === String(analysis.instrument.id)
      ? { ...inst, staffTemplates: nextTemplates }
      : inst
  );

  const otherStaves = topology.staves.filter(
    (s) => String(s.instrumentId) !== String(analysis.instrument.id)
  );
  const nextStaves = [...otherStaves, ...remainingOwned];
  const nextMappings = topology.staffTrackMappings.filter(
    (m) => String(m.staffId) !== removedKey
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
  };

  const changeSet = normalizeTopologyChangeSet({
    removedStaffIds: [analysis.staff.id],
    reorderedStaffIds: remainingOwned.map((s) => s.id),
    affectedFamilyIds: [analysis.instrument.family],
  });

  const ownedNoteIds =
    payload.contentPolicy === "deleteContents" ? analysis.ownedNoteIds : [];
  const remappedNoteIds =
    payload.contentPolicy === "moveToStaff" ? analysis.ownedNoteIds : [];
  const remappedMarkIds =
    payload.contentPolicy === "moveToStaff" ? analysis.staffScopedMarkIds : [];
  const engravingMarkIds =
    payload.contentPolicy === "deleteContents"
      ? analysis.staffScopedMarkIds
      : [];
  const relationIds =
    payload.contentPolicy === "deleteContents"
      ? analysis.relationConflictIds
      : [];

  return {
    ok: true,
    diagnostics,
    details: {
      removedStaffId: analysis.staff.id,
      destinationStaffId: destination?.id,
      contentPolicy: payload.contentPolicy,
      ownedNoteIds,
      remappedNoteIds,
      remappedMarkIds,
      relationIds,
      engravingMarkIds,
      nextTopology,
      changeSet,
    },
    changeSet,
  };
}
