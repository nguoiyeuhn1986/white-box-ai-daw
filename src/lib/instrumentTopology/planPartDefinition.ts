/**
 * Phase 4.6 — Pure planners for CREATE / UPDATE / REMOVE part definitions.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type {
  InstrumentDefinition,
  StaffDefinition,
  StaffTrackMapping,
} from "@/types/orchestralScore";
import { asPartDescriptorId } from "./partDescriptorTypes";
import { normalizeTopologyChangeSet } from "./changeSet";
import type {
  CreatePartDefinitionPayloadV1,
  UpdatePartDefinitionPayloadV1,
  RemovePartDefinitionPayloadV1,
} from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnostic,
} from "./diagnostics";
import {
  clonePartDefinition,
  defaultLayoutProfileIdForPart,
  DEFAULT_PART_LAYOUT_PROFILE_OWNERSHIP,
  type PartDefinition,
  type PartLayoutProfileOwnership,
} from "./partDefinitionTypes";
import { validatePartDefinition } from "./validatePartDefinition";
import {
  cloneScoreTopologySnapshot,
  emptyScoreTopologySnapshot,
  type ScoreTopologySnapshot,
} from "./scoreTopologySnapshot";
import type { TopologyChangeSet } from "./types";
import { buildDefaultPartDefinitions } from "./resolvePartDefinition";

function listPartDefinitions(
  topology: ScoreTopologySnapshot
): PartDefinition[] {
  return [...(topology.partDefinitions ?? [])].map(clonePartDefinition);
}

function bootstrapTopology(input: {
  stateTopology?: ScoreTopologySnapshot | null;
  contextDocument?: {
    instruments?: readonly InstrumentDefinition[];
    staves?: readonly StaffDefinition[];
    groups?: ScoreTopologySnapshot["groups"];
    staffTrackMappings?: readonly StaffTrackMapping[];
    instrumentDoublings?: ScoreTopologySnapshot["instrumentDoublings"];
    partDefinitions?: ScoreTopologySnapshot["partDefinitions"];
    cueDirectives?: ScoreTopologySnapshot["cueDirectives"];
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
      instrumentDoublings: [...(doc.instrumentDoublings ?? [])],
      partDefinitions: [...(doc.partDefinitions ?? [])],
      cueDirectives: [...(doc.cueDirectives ?? [])],
    };
  }
  return emptyScoreTopologySnapshot();
}

export type CreatePartDefinitionPlanDetails = {
  createdPartDefinitionId: string;
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
};

export type PlanCreatePartDefinitionResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: CreatePartDefinitionPlanDetails;
  changeSet?: TopologyChangeSet;
};

export function planCreatePartDefinition(input: {
  state: CommandBusHistoryState;
  command: {
    payload: CreatePartDefinitionPayloadV1;
    expectedRevision?: number;
  };
  context: {
    idFactory?: EditingIdFactory;
    currentRevision: number;
    scoreDocument?: {
      instruments?: readonly InstrumentDefinition[];
      staves?: readonly StaffDefinition[];
      groups?: ScoreTopologySnapshot["groups"];
      staffTrackMappings?: readonly StaffTrackMapping[];
      instrumentDoublings?: ScoreTopologySnapshot["instrumentDoublings"];
      partDefinitions?: ScoreTopologySnapshot["partDefinitions"];
    };
  };
}): PlanCreatePartDefinitionResult {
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

  const existing = listPartDefinitions(topology);
  const primaryInstrumentId = payload.instrumentIds[0];
  const partId = payload.id
    ? String(payload.id)
    : primaryInstrumentId
      ? String(
          asPartDescriptorId(
            `part:${String(primaryInstrumentId)}`
          )
        )
      : input.context.idFactory
        ? `part:custom-${String(input.context.idFactory.nextCommandId())}`
        : "part:pending";

  const draft: PartDefinition = {
    id: asPartDescriptorId(partId) as unknown as PartDefinition["id"],
    name: payload.name,
    shortName: payload.shortName,
    playerId: payload.playerId,
    instrumentIds: [...payload.instrumentIds],
    staffSelection: payload.staffSelection ?? { kind: "allOwned" },
    pitchMode: payload.pitchMode ?? "written",
    layoutProfileId:
      payload.layoutProfileId ??
      defaultLayoutProfileIdForPart(primaryInstrumentId ?? partId),
    cuePolicy: payload.cuePolicy ?? { enabled: true, showLabels: true },
    multimeasureRestPolicy: payload.multimeasureRestPolicy ?? {
      enabled: true,
    },
    instrumentChangePolicy: payload.instrumentChangePolicy ?? {
      showLabels: true,
      showCautionary: true,
    },
    ordering:
      payload.ordering ??
      (existing.length + 1) * 10,
  };

  const validated = validatePartDefinition({
    part: draft,
    instruments: topology.instruments,
    staves: topology.staves,
    existingParts: existing,
  });
  diagnostics.push(...validated.diagnostics);
  if (!validated.ok) {
    return { ok: false, diagnostics };
  }

  if (!input.context.idFactory && !payload.id) {
    return { ok: true, diagnostics };
  }

  const nextTopology = cloneScoreTopologySnapshot(topology);
  nextTopology.partDefinitions = [
    ...listPartDefinitions(nextTopology),
    clonePartDefinition(draft),
  ];

  const changeSet = normalizeTopologyChangeSet({
    affectedFamilyIds: [],
    affectedPartDefinitionIds: [String(draft.id)],
    invalidation: { partProjectionChanged: true },
  });

  return {
    ok: true,
    diagnostics,
    details: {
      createdPartDefinitionId: String(draft.id),
      nextTopology,
      changeSet,
    },
    changeSet,
  };
}

export type UpdatePartDefinitionPlanDetails = {
  partDefinitionId: string;
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
};

export type PlanUpdatePartDefinitionResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: UpdatePartDefinitionPlanDetails;
  changeSet?: TopologyChangeSet;
};

export function planUpdatePartDefinition(input: {
  state: CommandBusHistoryState;
  command: {
    payload: UpdatePartDefinitionPayloadV1;
    expectedRevision?: number;
  };
  context: {
    currentRevision: number;
    scoreDocument?: {
      instruments?: readonly InstrumentDefinition[];
      staves?: readonly StaffDefinition[];
      partDefinitions?: ScoreTopologySnapshot["partDefinitions"];
    };
  };
}): PlanUpdatePartDefinitionResult {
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

  const existing = listPartDefinitions(topology);
  const index = existing.findIndex(
    (p) => String(p.id) === String(payload.partDefinitionId)
  );
  if (index < 0) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PART_NOT_FOUND,
        "error",
        `PartDefinition not found: ${String(payload.partDefinitionId)}`,
        [String(payload.partDefinitionId)]
      )
    );
    return { ok: false, diagnostics };
  }

  const prev = existing[index]!;
  const next: PartDefinition = clonePartDefinition({
    ...prev,
    name: payload.name ?? prev.name,
    shortName:
      payload.shortName === null
        ? undefined
        : (payload.shortName ?? prev.shortName),
    playerId:
      payload.playerId === null
        ? undefined
        : (payload.playerId ?? prev.playerId),
    instrumentIds: payload.instrumentIds
      ? [...payload.instrumentIds]
      : prev.instrumentIds,
    staffSelection: payload.staffSelection ?? prev.staffSelection,
    pitchMode: payload.pitchMode ?? prev.pitchMode,
    layoutProfileId: payload.layoutProfileId ?? prev.layoutProfileId,
    cuePolicy: payload.cuePolicy
      ? { ...prev.cuePolicy, ...payload.cuePolicy }
      : prev.cuePolicy,
    multimeasureRestPolicy: payload.multimeasureRestPolicy
      ? { ...prev.multimeasureRestPolicy, ...payload.multimeasureRestPolicy }
      : prev.multimeasureRestPolicy,
    instrumentChangePolicy: payload.instrumentChangePolicy
      ? {
          ...prev.instrumentChangePolicy,
          ...payload.instrumentChangePolicy,
        }
      : prev.instrumentChangePolicy,
    ordering: payload.ordering ?? prev.ordering,
  });

  const validated = validatePartDefinition({
    part: next,
    instruments: topology.instruments,
    staves: topology.staves,
    existingParts: existing,
    excludePartId: String(prev.id),
  });
  diagnostics.push(...validated.diagnostics);
  if (!validated.ok) {
    return { ok: false, diagnostics };
  }

  const nextTopology = cloneScoreTopologySnapshot(topology);
  const nextParts = listPartDefinitions(nextTopology);
  nextParts[index] = next;
  nextTopology.partDefinitions = nextParts;

  const changeSet = normalizeTopologyChangeSet({
    affectedFamilyIds: [],
    affectedPartDefinitionIds: [String(next.id)],
    invalidation: { partProjectionChanged: true },
  });

  return {
    ok: true,
    diagnostics,
    details: {
      partDefinitionId: String(next.id),
      nextTopology,
      changeSet,
    },
    changeSet,
  };
}

export type RemovePartDefinitionPlanDetails = {
  removedPartDefinitionId: string;
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
  /** Explicit ownership — referenceOnly never deletes layout profiles. */
  layoutProfileOwnership: PartLayoutProfileOwnership;
};

export type PlanRemovePartDefinitionResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: RemovePartDefinitionPlanDetails;
  changeSet?: TopologyChangeSet;
};

export function planRemovePartDefinition(input: {
  state: CommandBusHistoryState;
  command: {
    payload: RemovePartDefinitionPayloadV1;
    expectedRevision?: number;
  };
  context: {
    currentRevision: number;
    scoreDocument?: {
      instruments?: readonly InstrumentDefinition[];
      staves?: readonly StaffDefinition[];
      partDefinitions?: ScoreTopologySnapshot["partDefinitions"];
    };
  };
}): PlanRemovePartDefinitionResult {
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

  const existing = listPartDefinitions(topology);
  const found = existing.find(
    (p) => String(p.id) === String(payload.partDefinitionId)
  );
  if (!found) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PART_NOT_FOUND,
        "error",
        `PartDefinition not found: ${String(payload.partDefinitionId)}`,
        [String(payload.partDefinitionId)]
      )
    );
    return { ok: false, diagnostics };
  }

  const nextTopology = cloneScoreTopologySnapshot(topology);
  nextTopology.partDefinitions = listPartDefinitions(nextTopology).filter(
    (p) => String(p.id) !== String(payload.partDefinitionId)
  );
  // Musical content (instruments, staves, tracks) is intentionally untouched.

  const changeSet = normalizeTopologyChangeSet({
    affectedFamilyIds: [],
    affectedPartDefinitionIds: [String(payload.partDefinitionId)],
    invalidation: { partProjectionChanged: true },
  });

  return {
    ok: true,
    diagnostics,
    details: {
      removedPartDefinitionId: String(payload.partDefinitionId),
      nextTopology,
      changeSet,
      layoutProfileOwnership: DEFAULT_PART_LAYOUT_PROFILE_OWNERSHIP,
    },
    changeSet,
  };
}

/** Ensure defaults exist after ADD_INSTRUMENT without reminting existing IDs. */
export function ensureDefaultPartForInstrument(input: {
  topology: ScoreTopologySnapshot;
  instrumentId: string;
}): ScoreTopologySnapshot {
  const next = cloneScoreTopologySnapshot(input.topology);
  const defaults = buildDefaultPartDefinitions({
    instruments: next.instruments,
    staves: next.staves,
    instrumentDoublings: next.instrumentDoublings,
    partDefinitions: next.partDefinitions,
  });
  const existing = listPartDefinitions(next);
  const byId = new Map(existing.map((p) => [String(p.id), p] as const));
  for (const def of defaults) {
    if (!byId.has(String(def.id))) {
      byId.set(String(def.id), def);
    }
  }
  next.partDefinitions = [...byId.values()].sort((a, b) => {
    if (a.ordering !== b.ordering) return a.ordering - b.ordering;
    return String(a.id).localeCompare(String(b.id));
  });
  return next;
}
