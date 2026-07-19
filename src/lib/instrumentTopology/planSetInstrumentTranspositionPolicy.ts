/**
 * Phase 3H.7 — Pure planner for SET_INSTRUMENT_TRANSPOSITION_POLICY_V1.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type {
  InstrumentDefinition,
  StaffDefinition,
  StaffTrackMapping,
} from "@/types/orchestralScore";
import { normalizeTopologyChangeSet } from "./changeSet";
import type { SetInstrumentTranspositionPolicyPayloadV1 } from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnostic,
} from "./diagnostics";
import {
  cloneScoreTopologySnapshot,
  emptyScoreTopologySnapshot,
  listInstrumentTranspositionPolicies,
  type ScoreTopologySnapshot,
} from "./scoreTopologySnapshot";
import {
  cloneInstrumentTranspositionPolicy,
  type InstrumentTranspositionPolicyRecord,
} from "./staffPolicyTypes";
import {
  isValidExplicitTranspositionPolicy,
  materializeInstrumentTransposition,
} from "./resolveTranspositionPolicy";
import type { TopologyChangeSet } from "./types";

export type SetInstrumentTranspositionPolicyPlanDetails = {
  instrumentId: string;
  cleared: boolean;
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
};

export type PlanSetInstrumentTranspositionPolicyResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: SetInstrumentTranspositionPolicyPlanDetails;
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

export function planSetInstrumentTranspositionPolicy(input: {
  state: CommandBusHistoryState;
  command: {
    payload: SetInstrumentTranspositionPolicyPayloadV1;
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
}): PlanSetInstrumentTranspositionPolicyResult {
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

  if (payload.policy?.source === "explicit") {
    if (!isValidExplicitTranspositionPolicy(payload.policy)) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_TRANSPOSITION_POLICY_INVALID,
          "error",
          "Invalid explicit transposition interval",
          [String(payload.instrumentId)]
        )
      );
      return { ok: false, diagnostics };
    }
  }

  if (payload.policy && payload.policy.source !== "registry" && payload.policy.source !== "explicit") {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_TRANSPOSITION_POLICY_INVALID,
        "error",
        "Transposition policy source must be registry or explicit",
        [String(payload.instrumentId)]
      )
    );
    return { ok: false, diagnostics };
  }

  const existing = listInstrumentTranspositionPolicies(topology).filter(
    (p) => String(p.instrumentId) !== String(payload.instrumentId)
  );

  let nextPolicies: InstrumentTranspositionPolicyRecord[] = existing;
  const cleared = payload.policy === null;
  if (payload.policy) {
    nextPolicies = [
      ...existing,
      {
        instrumentId: instrument.id,
        policy: cloneInstrumentTranspositionPolicy(payload.policy),
      },
    ];
  }

  const nextTransposition = materializeInstrumentTransposition(
    instrument,
    payload.policy
  );
  const nextInstruments = topology.instruments.map((inst) => {
    if (String(inst.id) !== String(instrument.id)) return inst;
    const next = { ...inst };
    if (nextTransposition === undefined) {
      delete next.transposition;
    } else {
      next.transposition = nextTransposition;
    }
    return next;
  });

  const nextTopology: ScoreTopologySnapshot = {
    ...topology,
    instruments: nextInstruments,
    instrumentTranspositionPolicies: nextPolicies,
  };

  const changeSet = normalizeTopologyChangeSet({
    affectedFamilyIds: [instrument.family],
    affectedTranspositionPolicyInstrumentIds: [String(instrument.id)],
    invalidation: {
      effectiveTranspositionChanged: true,
      pitchSpellingOrKeyChanged: true,
    },
  });

  return {
    ok: true,
    diagnostics,
    details: {
      instrumentId: String(instrument.id),
      cleared,
      nextTopology,
      changeSet,
    },
    changeSet,
  };
}