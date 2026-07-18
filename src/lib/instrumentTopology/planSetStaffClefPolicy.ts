/**
 * Phase 3H.7 — Pure planner for SET_STAFF_CLEF_POLICY_V1.
 * Updates staff default clef / policy only — never moves notes or routing.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type {
  InstrumentDefinition,
  StaffDefinition,
  StaffTrackMapping,
} from "@/types/orchestralScore";
import { normalizeTopologyChangeSet } from "./changeSet";
import type { SetStaffClefPolicyPayloadV1 } from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnostic,
} from "./diagnostics";
import { registryDefaultClefForStaff } from "./resolveClefPolicy";
import {
  cloneScoreTopologySnapshot,
  emptyScoreTopologySnapshot,
  listStaffClefPolicies,
  type ScoreTopologySnapshot,
} from "./scoreTopologySnapshot";
import type { StaffClefPolicyRecord } from "./staffPolicyTypes";
import type { TopologyChangeSet } from "./types";

export type SetStaffClefPolicyPlanDetails = {
  staffId: string;
  defaultClef: StaffDefinition["defaultClef"];
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
};

export type PlanSetStaffClefPolicyResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: SetStaffClefPolicyPlanDetails;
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

const VALID_CLEFS = new Set([
  "treble",
  "bass",
  "alto",
  "tenor",
  "percussion",
]);

export function planSetStaffClefPolicy(input: {
  state: CommandBusHistoryState;
  command: {
    payload: SetStaffClefPolicyPayloadV1;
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
}): PlanSetStaffClefPolicyResult {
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

  const staff = topology.staves.find(
    (s) => String(s.id) === String(payload.staffId)
  );
  if (!staff) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_STAFF_NOT_FOUND,
        "error",
        `Staff ${String(payload.staffId)} not found`,
        [String(payload.staffId)]
      )
    );
    return { ok: false, diagnostics };
  }

  const instrument = topology.instruments.find(
    (i) => String(i.id) === String(staff.instrumentId)
  );
  if (!instrument) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_INSTRUMENT_NOT_FOUND,
        "error",
        `Owner instrument for staff ${String(staff.id)} not found`,
        [String(staff.instrumentId)]
      )
    );
    return { ok: false, diagnostics };
  }

  const source = payload.policy.source;
  if (
    source !== "registry" &&
    source !== "explicit" &&
    source !== "instrumentChange"
  ) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_CLEF_POLICY_INVALID,
        "error",
        "Clef policy source must be registry, explicit, or instrumentChange",
        [String(staff.id)]
      )
    );
    return { ok: false, diagnostics };
  }

  let resolvedClef = staff.defaultClef;
  if (source === "explicit") {
    if (!payload.policy.defaultClef || !VALID_CLEFS.has(payload.policy.defaultClef)) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_CLEF_POLICY_INVALID,
          "error",
          "Explicit clef policy requires a valid defaultClef",
          [String(staff.id)]
        )
      );
      return { ok: false, diagnostics };
    }
    resolvedClef = payload.policy.defaultClef;
  } else {
    resolvedClef = registryDefaultClefForStaff({ instrument, staff });
  }

  const policyRecord: StaffClefPolicyRecord = {
    staffId: staff.id,
    policy: {
      source,
      defaultClef: resolvedClef,
    },
  };

  const nextPolicies = [
    ...listStaffClefPolicies(topology).filter(
      (p) => String(p.staffId) !== String(staff.id)
    ),
    policyRecord,
  ];

  const nextStaves = topology.staves.map((s) =>
    String(s.id) === String(staff.id)
      ? { ...s, defaultClef: resolvedClef }
      : s
  );

  const nextInstruments = topology.instruments.map((inst) => {
    if (String(inst.id) !== String(instrument.id)) return inst;
    const nextTemplates = inst.staffTemplates.map((t) =>
      t.staffIndex === staff.staffIndex
        ? { ...t, defaultClef: resolvedClef }
        : t
    );
    return { ...inst, staffTemplates: nextTemplates };
  });

  const nextTopology: ScoreTopologySnapshot = {
    ...topology,
    instruments: nextInstruments,
    staves: nextStaves,
    staffClefPolicies: nextPolicies,
  };

  const changeSet = normalizeTopologyChangeSet({
    affectedFamilyIds: [instrument.family],
  });

  return {
    ok: true,
    diagnostics,
    details: {
      staffId: String(staff.id),
      defaultClef: resolvedClef,
      nextTopology,
      changeSet,
    },
    changeSet,
  };
}
