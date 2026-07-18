/**
 * Phase 3H.6 — Pure planner for REMOVE_INSTRUMENT_CHANGE_V1.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type {
  InstrumentDefinition,
  StaffDefinition,
  StaffTrackMapping,
} from "@/types/orchestralScore";
import { resolveCanonicalInstrumentId } from "@/lib/instrumentRegistry/canonicalInstruments";
import { normalizeTopologyChangeSet } from "./changeSet";
import type { RemoveInstrumentChangePayloadV1 } from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnostic,
} from "./diagnostics";
import {
  cloneInstrumentChangeEvent,
  cloneInstrumentDoublingDefinition,
  sortInstrumentChangeEvents,
  type InstrumentChangeEventId,
} from "./doublingChangeTypes";
import { asCanonicalInstrumentId } from "./types";
import {
  cloneScoreTopologySnapshot,
  emptyScoreTopologySnapshot,
  listInstrumentChanges,
  listInstrumentDoublings,
  type ScoreTopologySnapshot,
} from "./scoreTopologySnapshot";
import type { TopologyChangeSet } from "./types";

export type RemoveInstrumentChangePlanDetails = {
  removedChangeId: InstrumentChangeEventId;
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
};

export type PlanRemoveInstrumentChangeResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: RemoveInstrumentChangePlanDetails;
  changeSet?: TopologyChangeSet;
};

function bootstrapTopology(input: {
  stateTopology?: ScoreTopologySnapshot | null;
  contextDocument?: Partial<ScoreTopologySnapshot> & {
    instruments?: readonly InstrumentDefinition[];
    staves?: readonly StaffDefinition[];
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
      instrumentDoublings: [...(doc.instrumentDoublings ?? [])],
      instrumentChanges: [...(doc.instrumentChanges ?? [])],
    };
  }
  return emptyScoreTopologySnapshot();
}

export function planRemoveInstrumentChange(input: {
  state: CommandBusHistoryState;
  command: {
    payload: RemoveInstrumentChangePayloadV1;
    expectedRevision?: number;
  };
  context: {
    currentRevision: number;
    measureOrder?: ReadonlyMap<string, number>;
    scoreDocument?: Partial<ScoreTopologySnapshot> & {
      instruments?: readonly InstrumentDefinition[];
      staves?: readonly StaffDefinition[];
      staffTrackMappings?: readonly StaffTrackMapping[];
    };
  };
}): PlanRemoveInstrumentChangeResult {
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

  const existing = listInstrumentChanges(topology);
  const current = existing.find(
    (c) => String(c.id) === String(payload.instrumentChangeId)
  );
  if (!current) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_INSTRUMENT_CHANGE_NOT_FOUND,
        "error",
        `Instrument change not found: "${String(payload.instrumentChangeId)}"`,
        [String(payload.instrumentChangeId)]
      )
    );
    return { ok: false, diagnostics };
  }

  const instrument = topology.instruments.find(
    (i) => String(i.id) === String(current.projectInstrumentId)
  );

  const remainingRaw = existing
    .filter((c) => String(c.id) !== String(current.id))
    .map(cloneInstrumentChangeEvent);

  // Repair continuity: after removal, subsequent events' from must chain.
  const doubling = listInstrumentDoublings(topology).find(
    (d) => String(d.projectInstrumentId) === String(current.projectInstrumentId)
  );
  const primary = asCanonicalInstrumentId(
    resolveCanonicalInstrumentId(
      doubling?.primaryRegistryInstrumentId ??
        instrument?.templateKey ??
        current.fromRegistryInstrumentId
    )
  );

  const owned = sortInstrumentChangeEvents(
    remainingRaw.filter(
      (c) =>
        String(c.projectInstrumentId) === String(current.projectInstrumentId)
    ),
    input.context.measureOrder
  );

  let cursor = primary;
  const repairedOwned = owned.map((c) => {
    const next = cloneInstrumentChangeEvent(c);
    next.fromRegistryInstrumentId = cursor;
    cursor = next.toRegistryInstrumentId;
    return next;
  });

  const repairedIds = new Set(repairedOwned.map((c) => String(c.id)));
  const nextChanges = sortInstrumentChangeEvents(
    [
      ...remainingRaw.filter((c) => !repairedIds.has(String(c.id))),
      ...repairedOwned,
    ],
    input.context.measureOrder
  );

  const changeSet = normalizeTopologyChangeSet({
    reorderedInstrumentIds: instrument ? [instrument.id] : [],
    affectedFamilyIds: instrument ? [instrument.family] : [],
  });

  return {
    ok: true,
    diagnostics,
    details: {
      removedChangeId: current.id,
      nextTopology: {
        ...topology,
        instruments: [...topology.instruments],
        staves: [...topology.staves],
        groups: [...topology.groups],
        staffTrackMappings: [...topology.staffTrackMappings],
        divisiStructures: [...(topology.divisiStructures ?? [])],
        instrumentDoublings: listInstrumentDoublings(topology).map(
          cloneInstrumentDoublingDefinition
        ),
        instrumentChanges: nextChanges,
      },
      changeSet,
    },
    changeSet,
  };
}
