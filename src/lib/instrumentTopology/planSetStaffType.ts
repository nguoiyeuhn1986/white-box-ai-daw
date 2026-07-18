/**
 * Phase 3H.7 — Pure planner for SET_STAFF_TYPE_V1.
 * Validates existing content; rejects unsafe pitched ↔ unpitched conversion.
 */

import type { CommandBusHistoryState } from "@/lib/editing/commandBus";
import type {
  InstrumentDefinition,
  StaffDefinition,
  StaffTrackMapping,
} from "@/types/orchestralScore";
import { analyzeAuxiliaryStaffRemoval } from "./analyzeAuxiliaryStaffRemoval";
import { normalizeTopologyChangeSet } from "./changeSet";
import type { SetStaffTypePayloadV1 } from "./commands";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnostic,
} from "./diagnostics";
import {
  inferStaffType,
  isStaffTypeSupported,
} from "./resolveStaffTypePolicy";
import {
  cloneScoreTopologySnapshot,
  emptyScoreTopologySnapshot,
  listStaffTypePolicies,
  type ScoreTopologySnapshot,
} from "./scoreTopologySnapshot";
import {
  isUnsafeStaffTypeConversion,
  type StaffTypePolicyRecord,
} from "./staffPolicyTypes";
import type { TopologyChangeSet } from "./types";

export type SetStaffTypePlanDetails = {
  staffId: string;
  staffType: StaffDefinition["staffType"];
  nextTopology: ScoreTopologySnapshot;
  changeSet: TopologyChangeSet;
};

export type PlanSetStaffTypeResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
  details?: SetStaffTypePlanDetails;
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

export function planSetStaffType(input: {
  state: CommandBusHistoryState;
  command: {
    payload: SetStaffTypePayloadV1;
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
}): PlanSetStaffTypeResult {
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

  if (!isStaffTypeSupported(payload.staffType)) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_STAFF_TYPE_INCOMPATIBLE,
        "error",
        `Staff type "${payload.staffType}" is not supported`,
        [String(staff.id)]
      )
    );
    return { ok: false, diagnostics };
  }

  const currentType = inferStaffType({ staff, instrument });
  const analysis = analyzeAuxiliaryStaffRemoval({
    topology,
    state: input.state,
    staffId: staff.id,
  });
  const hasContent = analysis?.hasCanonicalContent ?? false;

  if (
    hasContent &&
    isUnsafeStaffTypeConversion(currentType, payload.staffType)
  ) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_STAFF_TYPE_UNSAFE_CONVERSION,
        "error",
        `Unsafe staff type conversion ${currentType} → ${payload.staffType} with existing content`,
        [String(staff.id)]
      )
    );
    return { ok: false, diagnostics };
  }

  const policyRecord: StaffTypePolicyRecord = {
    staffId: staff.id,
    staffType: payload.staffType,
  };

  const nextPolicies = [
    ...listStaffTypePolicies(topology).filter(
      (p) => String(p.staffId) !== String(staff.id)
    ),
    policyRecord,
  ];

  const nextStaves = topology.staves.map((s) =>
    String(s.id) === String(staff.id)
      ? { ...s, staffType: payload.staffType }
      : s
  );

  const nextTopology: ScoreTopologySnapshot = {
    ...topology,
    staves: nextStaves,
    staffTypePolicies: nextPolicies,
  };

  const changeSet = normalizeTopologyChangeSet({
    affectedFamilyIds: [instrument.family],
  });

  return {
    ok: true,
    diagnostics,
    details: {
      staffId: String(staff.id),
      staffType: payload.staffType,
      nextTopology,
      changeSet,
    },
    changeSet,
  };
}
