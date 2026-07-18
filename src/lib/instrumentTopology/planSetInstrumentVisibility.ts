/**
 * Phase 3H.8 — Pure planner for SET_INSTRUMENT_VISIBILITY_V1.
 * Full Score + Current Part stay synchronized; noteRouting unchanged.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type {
  InstrumentDefinition,
  StaffDefinition,
  StaffTrackMapping,
} from "@/types/orchestralScore";
import { normalizeTopologyChangeSet } from "./changeSet";
import type { SetInstrumentVisibilityPayloadV1 } from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnostic,
} from "./diagnostics";
import {
  cloneScoreTopologySnapshot,
  emptyScoreTopologySnapshot,
  type ScoreTopologySnapshot,
} from "./scoreTopologySnapshot";
import type { TopologyChangeSet } from "./types";

export type SetInstrumentVisibilityPlanDetails = {
  instrumentId: string;
  visible: boolean;
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
};

export type PlanSetInstrumentVisibilityResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: SetInstrumentVisibilityPlanDetails;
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
      instrumentTranspositionPolicies: [
        ...(doc.instrumentTranspositionPolicies ?? []),
      ],
      staffClefPolicies: [...(doc.staffClefPolicies ?? [])],
      staffTypePolicies: [...(doc.staffTypePolicies ?? [])],
    };
  }
  return emptyScoreTopologySnapshot();
}

export function planSetInstrumentVisibility(input: {
  state: CommandBusHistoryState;
  command: {
    payload: SetInstrumentVisibilityPayloadV1;
    expectedRevision?: number;
  };
  context: {
    currentRevision: number;
    scoreDocument?: Partial<ScoreTopologySnapshot> & {
      instruments?: readonly InstrumentDefinition[];
      staves?: readonly StaffDefinition[];
      staffTrackMappings?: readonly StaffTrackMapping[];
    };
  };
}): PlanSetInstrumentVisibilityResult {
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
        `Expected revision ${input.command.expectedRevision}, current ${input.context.currentRevision}`
      )
    );
    return { ok: false, diagnostics };
  }

  if (typeof payload.visible !== "boolean") {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_COMMAND_SCOPE_INVALID,
        "error",
        "Visibility payload requires a boolean visible flag"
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
        `Instrument ${String(payload.instrumentId)} not found`,
        [String(payload.instrumentId)]
      )
    );
    return { ok: false, diagnostics };
  }

  const nextInstruments = topology.instruments.map((inst) =>
    String(inst.id) === String(instrument.id)
      ? { ...inst, visible: payload.visible }
      : inst
  );
  const nextStaves = topology.staves.map((staff) =>
    String(staff.instrumentId) === String(instrument.id)
      ? { ...staff, visible: payload.visible }
      : staff
  );

  const nextTopology: ScoreTopologySnapshot = {
    ...topology,
    instruments: nextInstruments,
    staves: nextStaves,
  };

  const changeSet = normalizeTopologyChangeSet({
    affectedFamilyIds: [instrument.family],
  });

  return {
    ok: true,
    diagnostics,
    details: {
      instrumentId: String(instrument.id),
      visible: payload.visible,
      nextTopology,
      changeSet,
    },
    changeSet,
  };
}
