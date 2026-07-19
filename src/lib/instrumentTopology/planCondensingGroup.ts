/**
 * Phase 4.7 — CREATE / UPDATE / REMOVE condensing group planners.
 * Groups are definitions only — never create condensed notes.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type {
  InstrumentDefinition,
  StaffDefinition,
  StaffTrackMapping,
} from "@/types/orchestralScore";
import { asCondensingGroupId } from "@/lib/orchestralSemantics/types";
import { normalizeTopologyChangeSet } from "./changeSet";
import type {
  CreateCondensingGroupPayloadV1,
  UpdateCondensingGroupPayloadV1,
  RemoveCondensingGroupPayloadV1,
} from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnostic,
} from "./diagnostics";
import {
  cloneCondensingGroup,
  type CondensingGroup,
} from "./condensingTypes";
import { validateCondensingGroup } from "./planCondensingEligibility";
import {
  cloneScoreTopologySnapshot,
  emptyScoreTopologySnapshot,
  type ScoreTopologySnapshot,
} from "./scoreTopologySnapshot";
import type { TopologyChangeSet } from "./types";

function listGroups(topology: ScoreTopologySnapshot): CondensingGroup[] {
  return [...(topology.condensingGroups ?? [])].map(cloneCondensingGroup);
}

function bootstrapTopology(input: {
  stateTopology?: ScoreTopologySnapshot | null;
  contextDocument?: {
    instruments?: readonly InstrumentDefinition[];
    staves?: readonly StaffDefinition[];
    groups?: ScoreTopologySnapshot["groups"];
    staffTrackMappings?: readonly StaffTrackMapping[];
    condensingGroups?: ScoreTopologySnapshot["condensingGroups"];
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
      condensingGroups: [...(doc.condensingGroups ?? [])],
    };
  }
  return emptyScoreTopologySnapshot();
}

export type CreateCondensingGroupPlanDetails = {
  createdCondensingGroupId: string;
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
};

export type PlanCreateCondensingGroupResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: CreateCondensingGroupPlanDetails;
  changeSet?: TopologyChangeSet;
};

export function planCreateCondensingGroup(input: {
  state: CommandBusHistoryState;
  command: {
    payload: CreateCondensingGroupPayloadV1;
    expectedRevision?: number;
  };
  context: {
    idFactory?: EditingIdFactory;
    currentRevision: number;
    scoreDocument?: {
      instruments?: readonly InstrumentDefinition[];
      staves?: readonly StaffDefinition[];
      condensingGroups?: ScoreTopologySnapshot["condensingGroups"];
    };
  };
}): PlanCreateCondensingGroupResult {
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
        "expectedRevision mismatch"
      )
    );
    return { ok: false, diagnostics };
  }

  const topology = bootstrapTopology({
    stateTopology: input.state.scoreTopology,
    contextDocument: input.context.scoreDocument,
  });

  const existing = listGroups(topology);
  const groupId = payload.id
    ? String(payload.id)
    : input.context.idFactory
      ? `condensing-group-${String(input.context.idFactory.nextCommandId())}`
      : "condensing-group:pending";

  const draft: CondensingGroup = {
    id: asCondensingGroupId(groupId),
    instrumentIds: [...payload.instrumentIds],
    family: payload.family,
    policy: payload.policy ?? { mode: "conservative" },
    labelPolicy: payload.labelPolicy ?? { style: "playerNumbers" },
  };

  const validated = validateCondensingGroup({
    group: draft,
    instruments: topology.instruments,
    existingGroups: existing,
  });
  for (const b of validated.blockers) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_CONDENSING_INVALID,
        "error",
        b.message,
        b.entityIds ? [...b.entityIds] : undefined
      )
    );
  }
  if (!validated.ok) {
    return { ok: false, diagnostics };
  }

  if (!input.context.idFactory && !payload.id) {
    return { ok: true, diagnostics };
  }

  const nextTopology = cloneScoreTopologySnapshot(topology);
  nextTopology.condensingGroups = [
    ...listGroups(nextTopology),
    cloneCondensingGroup(draft),
  ];

  const changeSet = normalizeTopologyChangeSet({
    affectedFamilyIds: [payload.family],
    affectedCondensingGroupIds: [String(draft.id)],
    invalidation: { condensingEligibilityChanged: true },
  });
  return {
    ok: true,
    diagnostics,
    details: {
      createdCondensingGroupId: String(draft.id),
      nextTopology,
      changeSet,
    },
    changeSet,
  };
}

export type UpdateCondensingGroupPlanDetails = {
  condensingGroupId: string;
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
};

export type PlanUpdateCondensingGroupResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: UpdateCondensingGroupPlanDetails;
  changeSet?: TopologyChangeSet;
};

export function planUpdateCondensingGroup(input: {
  state: CommandBusHistoryState;
  command: {
    payload: UpdateCondensingGroupPayloadV1;
    expectedRevision?: number;
  };
  context: {
    currentRevision: number;
    scoreDocument?: {
      instruments?: readonly InstrumentDefinition[];
      staves?: readonly StaffDefinition[];
      condensingGroups?: ScoreTopologySnapshot["condensingGroups"];
    };
  };
}): PlanUpdateCondensingGroupResult {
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
        "expectedRevision mismatch"
      )
    );
    return { ok: false, diagnostics };
  }

  const topology = bootstrapTopology({
    stateTopology: input.state.scoreTopology,
    contextDocument: input.context.scoreDocument,
  });
  const existing = listGroups(topology);
  const index = existing.findIndex(
    (g) => String(g.id) === String(payload.condensingGroupId)
  );
  if (index < 0) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_CONDENSING_NOT_FOUND,
        "error",
        `CondensingGroup not found: ${String(payload.condensingGroupId)}`,
        [String(payload.condensingGroupId)]
      )
    );
    return { ok: false, diagnostics };
  }

  const prev = existing[index]!;
  const next: CondensingGroup = cloneCondensingGroup({
    ...prev,
    instrumentIds: payload.instrumentIds
      ? [...payload.instrumentIds]
      : prev.instrumentIds,
    family: payload.family ?? prev.family,
    policy: payload.policy ?? prev.policy,
    labelPolicy: payload.labelPolicy ?? prev.labelPolicy,
  });

  const validated = validateCondensingGroup({
    group: next,
    instruments: topology.instruments,
    existingGroups: existing,
    excludeGroupId: String(prev.id),
  });
  for (const b of validated.blockers) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_CONDENSING_INVALID,
        "error",
        b.message,
        b.entityIds ? [...b.entityIds] : undefined
      )
    );
  }
  if (!validated.ok) {
    return { ok: false, diagnostics };
  }

  const nextTopology = cloneScoreTopologySnapshot(topology);
  const nextGroups = listGroups(nextTopology);
  nextGroups[index] = next;
  nextTopology.condensingGroups = nextGroups;

  const changeSet = normalizeTopologyChangeSet({
    affectedFamilyIds: [next.family],
    affectedCondensingGroupIds: [String(next.id)],
    invalidation: { condensingEligibilityChanged: true },
  });
  return {
    ok: true,
    diagnostics,
    details: {
      condensingGroupId: String(next.id),
      nextTopology,
      changeSet,
    },
    changeSet,
  };
}

export type RemoveCondensingGroupPlanDetails = {
  removedCondensingGroupId: string;
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
};

export type PlanRemoveCondensingGroupResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: RemoveCondensingGroupPlanDetails;
  changeSet?: TopologyChangeSet;
};

export function planRemoveCondensingGroup(input: {
  state: CommandBusHistoryState;
  command: {
    payload: RemoveCondensingGroupPayloadV1;
    expectedRevision?: number;
  };
  context: {
    currentRevision: number;
    scoreDocument?: {
      instruments?: readonly InstrumentDefinition[];
      condensingGroups?: ScoreTopologySnapshot["condensingGroups"];
    };
  };
}): PlanRemoveCondensingGroupResult {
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
        "expectedRevision mismatch"
      )
    );
    return { ok: false, diagnostics };
  }

  const topology = bootstrapTopology({
    stateTopology: input.state.scoreTopology,
    contextDocument: input.context.scoreDocument,
  });
  const found = listGroups(topology).find(
    (g) => String(g.id) === String(payload.condensingGroupId)
  );
  if (!found) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_CONDENSING_NOT_FOUND,
        "error",
        `CondensingGroup not found: ${String(payload.condensingGroupId)}`,
        [String(payload.condensingGroupId)]
      )
    );
    return { ok: false, diagnostics };
  }

  const nextTopology = cloneScoreTopologySnapshot(topology);
  nextTopology.condensingGroups = listGroups(nextTopology).filter(
    (g) => String(g.id) !== String(payload.condensingGroupId)
  );
  // Canonical music untouched.

  const changeSet = normalizeTopologyChangeSet({
    affectedFamilyIds: [found.family],
    affectedCondensingGroupIds: [String(found.id)],
    invalidation: { condensingEligibilityChanged: true },
  });
  return {
    ok: true,
    diagnostics,
    details: {
      removedCondensingGroupId: String(payload.condensingGroupId),
      nextTopology,
      changeSet,
    },
    changeSet,
  };
}

export function cleanupCondensingGroupsForRemovedInstruments(input: {
  groups: readonly CondensingGroup[];
  removedInstrumentIds: readonly string[];
}): {
  nextGroups: CondensingGroup[];
  removedGroupIds: string[];
} {
  const removed = new Set(input.removedInstrumentIds.map(String));
  const removedGroupIds: string[] = [];
  const nextGroups: CondensingGroup[] = [];
  for (const group of input.groups) {
    const kept = group.instrumentIds.filter((id) => !removed.has(String(id)));
    if (kept.length < 2) {
      removedGroupIds.push(String(group.id));
      continue;
    }
    if (kept.length !== group.instrumentIds.length) {
      nextGroups.push(
        cloneCondensingGroup({ ...group, instrumentIds: kept })
      );
      continue;
    }
    nextGroups.push(cloneCondensingGroup(group));
  }
  return { nextGroups, removedGroupIds };
}
