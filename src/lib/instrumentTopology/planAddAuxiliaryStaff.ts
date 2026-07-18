/**
 * Phase 3H.4 — Pure planner for ADD_AUXILIARY_STAFF_V1.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import type {
  InstrumentDefinition,
  InstrumentStaffTemplate,
  StaffDefinition,
  StaffId,
  StaffTrackMapping,
} from "@/types/orchestralScore";
import { normalizeTopologyChangeSet } from "./changeSet";
import type { AddAuxiliaryStaffPayloadV1 } from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnostic,
} from "./diagnostics";
import { isAuxiliaryStaffRoleEligible } from "./registryStaffCapabilities";
import { rebuildTopologyGroups } from "./rebuildTopologyGroups";
import type { TopologyChangeSet } from "./types";
import {
  cloneScoreTopologySnapshot,
  emptyScoreTopologySnapshot,
  type ScoreTopologySnapshot,
} from "./scoreTopologySnapshot";
import { createTopologyIdFactory } from "./topologyIdentity";

export type AddAuxiliaryStaffPlanDetails = {
  createdStaffId: StaffId;
  instrumentId: AddAuxiliaryStaffPayloadV1["instrumentId"];
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
};

export type PlanAddAuxiliaryStaffResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: AddAuxiliaryStaffPlanDetails;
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

function templateRoleFor(
  role: AddAuxiliaryStaffPayloadV1["role"]
): InstrumentStaffTemplate["role"] {
  if (role === "ossia") return "ossia";
  if (role === "percussion") return "percussion";
  return "auxiliary";
}

export function validateAddAuxiliaryStaffPlan(input: {
  state: { scoreTopology?: ScoreTopologySnapshot | null };
  command: {
    payload: AddAuxiliaryStaffPayloadV1;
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
}): PlanAddAuxiliaryStaffResult {
  return planAddAuxiliaryStaff({
    ...input,
    context: { ...input.context, idFactory: undefined },
  });
}

export function planAddAuxiliaryStaff(input: {
  state: { scoreTopology?: ScoreTopologySnapshot | null };
  command: {
    payload: AddAuxiliaryStaffPayloadV1;
    expectedRevision?: number;
  };
  context: {
    idFactory?: EditingIdFactory;
    currentRevision: number;
    projectId?: string;
    scoreDocument?: {
      instruments?: readonly InstrumentDefinition[];
      staves?: readonly StaffDefinition[];
      groups?: ScoreTopologySnapshot["groups"];
      staffTrackMappings?: readonly StaffTrackMapping[];
    };
  };
}): PlanAddAuxiliaryStaffResult {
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

  if (payload.ordinal < 0 || !Number.isInteger(payload.ordinal)) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_ORDER_INVALID,
        "error",
        `Invalid insertion ordinal: ${String(payload.ordinal)}`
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
    !isAuxiliaryStaffRoleEligible({
      registryInstrumentId: instrument.templateKey,
      role: payload.role,
    })
  ) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_AUXILIARY_STAFF_UNSUPPORTED,
        "error",
        `Registry instrument "${instrument.templateKey}" does not support role "${payload.role}"`,
        [String(instrument.id), instrument.templateKey, payload.role]
      )
    );
    return { ok: false, diagnostics };
  }

  if (payload.role === "percussion" && payload.staffType !== "percussion") {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_STAFF_TYPE_INCOMPATIBLE,
        "error",
        `Percussion auxiliary role requires staffType "percussion"`,
        [String(instrument.id)]
      )
    );
    return { ok: false, diagnostics };
  }

  // Validation-only path
  if (!input.context.idFactory) {
    return { ok: true, diagnostics };
  }

  const idFactory = createTopologyIdFactory(input.context.idFactory);
  const createdStaffId = idFactory.nextStaffId();

  const owned = topology.staves
    .filter((s) => String(s.instrumentId) === String(instrument.id))
    .sort((a, b) => a.staffIndex - b.staffIndex);

  const insertAt = Math.min(payload.ordinal, owned.length);
  const newStaff: StaffDefinition = {
    id: createdStaffId,
    instrumentId: instrument.id,
    staffIndex: insertAt,
    defaultClef: payload.clefPolicy,
    visible: payload.visible,
    showEmptyStaff: payload.visible,
  };

  const reindexedOwned: StaffDefinition[] = [];
  let inserted = false;
  for (const staff of owned) {
    if (!inserted && staff.staffIndex >= insertAt) {
      reindexedOwned.push(newStaff);
      inserted = true;
    }
    reindexedOwned.push({
      ...staff,
      staffIndex:
        staff.staffIndex >= insertAt ? staff.staffIndex + 1 : staff.staffIndex,
    });
  }
  if (!inserted) reindexedOwned.push(newStaff);

  const otherStaves = topology.staves.filter(
    (s) => String(s.instrumentId) !== String(instrument.id)
  );
  const nextStaves = [...otherStaves, ...reindexedOwned];

  const templateRole = templateRoleFor(payload.role);
  const nextTemplates: InstrumentStaffTemplate[] = reindexedOwned.map((s) => {
    if (String(s.id) === String(createdStaffId)) {
      return {
        staffIndex: s.staffIndex,
        defaultClef: payload.clefPolicy,
        role: templateRole,
      };
    }
    const prior = owned.find((o) => String(o.id) === String(s.id));
    const priorTemplate = prior
      ? (instrument.staffTemplates.find(
          (t) => t.staffIndex === prior.staffIndex
        ) ?? instrument.staffTemplates[prior.staffIndex])
      : undefined;
    return {
      staffIndex: s.staffIndex,
      defaultClef: priorTemplate?.defaultClef ?? s.defaultClef,
      role:
        priorTemplate?.role ?? (s.staffIndex === 0 ? "main" : "auxiliary"),
    };
  });

  const nextInstruments = topology.instruments.map((inst) =>
    String(inst.id) === String(instrument.id)
      ? { ...inst, staffTemplates: nextTemplates }
      : inst
  );

  const nextMappings: StaffTrackMapping[] = [
    ...topology.staffTrackMappings,
    {
      staffId: createdStaffId,
      instrumentId: instrument.id,
      legacyInstrumentId: instrument.legacyTrackId ?? instrument.templateKey,
    },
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
  };

  const changeSet = normalizeTopologyChangeSet({
    createdStaffIds: [createdStaffId],
    reorderedStaffIds: owned.map((s) => s.id),
    affectedFamilyIds: [instrument.family],
  });

  return {
    ok: true,
    diagnostics,
    details: {
      createdStaffId,
      instrumentId: instrument.id,
      nextTopology,
      changeSet,
    },
    changeSet,
  };
}
