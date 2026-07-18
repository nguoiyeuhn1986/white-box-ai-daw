/**
 * Phase 3H.6 — Pure planner for SET_INSTRUMENT_DOUBLING_V1.
 */

import type { EditingIdFactory } from "@/lib/editing/commandBus";
import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type {
  InstrumentDefinition,
  StaffDefinition,
  StaffTrackMapping,
} from "@/types/orchestralScore";
import { resolveCanonicalInstrumentId } from "@/lib/instrumentRegistry/canonicalInstruments";
import { normalizeTopologyChangeSet } from "./changeSet";
import type { SetInstrumentDoublingPayloadV1 } from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnostic,
} from "./diagnostics";
import {
  cloneInstrumentChangeEvent,
  cloneInstrumentDoublingDefinition,
  type InstrumentDoublingDefinition,
  type InstrumentDoublingId,
} from "./doublingChangeTypes";
import {
  isDoublingSetEligible,
  normalizeDoublingRegistryIds,
} from "./registryDoublingCapabilities";
import {
  asCanonicalInstrumentId,
} from "./types";
import {
  cloneScoreTopologySnapshot,
  emptyScoreTopologySnapshot,
  listInstrumentChanges,
  listInstrumentDoublings,
  type ScoreTopologySnapshot,
} from "./scoreTopologySnapshot";
import { createTopologyIdFactory } from "./topologyIdentity";
import type { TopologyChangeSet } from "./types";

export type SetInstrumentDoublingPlanDetails = {
  doublingId: InstrumentDoublingId | null;
  cleared: boolean;
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
};

export type PlanSetInstrumentDoublingResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: SetInstrumentDoublingPlanDetails;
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

export function planSetInstrumentDoubling(input: {
  state: CommandBusHistoryState;
  command: {
    payload: SetInstrumentDoublingPayloadV1;
    expectedRevision?: number;
  };
  context: {
    idFactory?: EditingIdFactory;
    currentRevision: number;
    scoreDocument?: Partial<ScoreTopologySnapshot> & {
      instruments?: readonly InstrumentDefinition[];
      staves?: readonly StaffDefinition[];
      staffTrackMappings?: readonly StaffTrackMapping[];
    };
  };
}): PlanSetInstrumentDoublingResult {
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

  const primary = asCanonicalInstrumentId(
    resolveCanonicalInstrumentId(
      payload.primaryRegistryInstrumentId ?? instrument.templateKey
    )
  );

  const available = normalizeDoublingRegistryIds(
    payload.availableRegistryInstrumentIds.length > 0
      ? payload.availableRegistryInstrumentIds
      : []
  );

  // Clear doubling when empty available set.
  if (available.length === 0) {
    const remaining = listInstrumentDoublings(topology).filter(
      (d) => String(d.projectInstrumentId) !== String(instrument.id)
    );
    const changeSet = normalizeTopologyChangeSet({
      reorderedInstrumentIds: [instrument.id],
      affectedFamilyIds: [instrument.family],
    });
    return {
      ok: true,
      diagnostics,
      details: {
        doublingId: null,
        cleared: true,
        nextTopology: {
          ...topology,
          instruments: [...topology.instruments],
          staves: [...topology.staves],
          groups: [...topology.groups],
          staffTrackMappings: [...topology.staffTrackMappings],
          divisiStructures: [...(topology.divisiStructures ?? [])],
          instrumentDoublings: remaining,
          instrumentChanges: listInstrumentChanges(topology).map(
            cloneInstrumentChangeEvent
          ),
        },
        changeSet,
      },
      changeSet,
    };
  }

  // Ensure primary is included in available set.
  const availableWithPrimary = normalizeDoublingRegistryIds([
    primary,
    ...available,
  ]);

  if (
    !isDoublingSetEligible({
      primaryRegistryInstrumentId: primary,
      availableRegistryInstrumentIds: availableWithPrimary,
    })
  ) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DOUBLING_UNSUPPORTED,
        "error",
        `Doubling set is not registry-compatible for primary "${primary}"`,
        [String(instrument.id), primary, ...availableWithPrimary.map(String)]
      )
    );
    return { ok: false, diagnostics };
  }

  if (!input.context.idFactory) {
    return { ok: true, diagnostics };
  }

  const existing = listInstrumentDoublings(topology).find(
    (d) => String(d.projectInstrumentId) === String(instrument.id)
  );
  const idFactory = createTopologyIdFactory(input.context.idFactory);
  const doublingId = existing?.id ?? idFactory.nextInstrumentDoublingId();

  const definition: InstrumentDoublingDefinition = {
    id: doublingId,
    projectInstrumentId: instrument.id,
    availableRegistryInstrumentIds: availableWithPrimary,
    primaryRegistryInstrumentId: primary,
  };

  const others = listInstrumentDoublings(topology)
    .filter((d) => String(d.projectInstrumentId) !== String(instrument.id))
    .map(cloneInstrumentDoublingDefinition);

  const changeSet = normalizeTopologyChangeSet({
    reorderedInstrumentIds: [instrument.id],
    affectedFamilyIds: [instrument.family],
  });

  return {
    ok: true,
    diagnostics,
    details: {
      doublingId,
      cleared: false,
      nextTopology: {
        ...topology,
        instruments: [...topology.instruments],
        staves: [...topology.staves],
        groups: [...topology.groups],
        staffTrackMappings: [...topology.staffTrackMappings],
        divisiStructures: [...(topology.divisiStructures ?? [])],
        instrumentDoublings: [...others, definition],
        instrumentChanges: listInstrumentChanges(topology).map(
          cloneInstrumentChangeEvent
        ),
      },
      changeSet,
    },
    changeSet,
  };
}
