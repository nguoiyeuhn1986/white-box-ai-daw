/**
 * Phase 3H.1 — Pure topology validation helpers.
 */

import {
  getCanonicalInstrument,
  resolveCanonicalInstrumentId,
} from "@/lib/instrumentRegistry/canonicalInstruments";
import type { InstrumentId, StaffId } from "@/types/orchestralScore";
import {
  TOPOLOGY_DIAGNOSTIC_CODES,
  topologyDiagnostic,
  type TopologyDiagnostic,
} from "./diagnostics";
import {
  SCORE_FAMILIES,
  type InstrumentTopologyState,
  type ProjectInstrumentInstance,
  type ProjectStaffDefinition,
  type ScoreFamily,
  type TopologyCommandScope,
} from "./types";

export type TopologyValidationResult = {
  ok: boolean;
  diagnostics: readonly TopologyDiagnostic[];
};

function freezeResult(
  diagnostics: TopologyDiagnostic[]
): TopologyValidationResult {
  return Object.freeze({
    ok: diagnostics.every((d) => d.severity !== "error"),
    diagnostics: Object.freeze([...diagnostics]),
  });
}

function isScoreFamily(value: string): value is ScoreFamily {
  return (SCORE_FAMILIES as readonly string[]).includes(value);
}

/**
 * Validate full topology integrity: uniqueness, ownership, primary staff,
 * order completeness, registry keys, and scoreFamily.
 */
export function validateInstrumentTopology(
  state: Readonly<InstrumentTopologyState>
): TopologyValidationResult {
  const diagnostics: TopologyDiagnostic[] = [];
  const instrumentIds = Object.keys(state.instruments);
  const staffIds = Object.keys(state.staves);

  // Duplicate keys cannot exist in a Record, but catch order-list duplicates.
  const seenOrder = new Set<string>();
  for (const id of state.instrumentOrder) {
    const key = String(id);
    if (seenOrder.has(key)) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DUPLICATE_INSTRUMENT_ID,
          "error",
          `Duplicate instrument id in instrumentOrder: "${key}"`,
          [key]
        )
      );
    }
    seenOrder.add(key);
  }

  for (const id of state.instrumentOrder) {
    if (!state.instruments[String(id)]) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_INSTRUMENT_NOT_FOUND,
          "error",
          `instrumentOrder references missing instrument "${String(id)}"`,
          [String(id)]
        )
      );
    }
  }

  for (const id of instrumentIds) {
    if (!state.instrumentOrder.some((x) => String(x) === id)) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_ORDER_INVALID,
          "error",
          `Instrument "${id}" missing from instrumentOrder`,
          [id]
        )
      );
    }
  }

  const staffSeen = new Set<string>();
  for (const staffId of staffIds) {
    if (staffSeen.has(staffId)) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DUPLICATE_STAFF_ID,
          "error",
          `Duplicate staff id "${staffId}"`,
          [staffId]
        )
      );
    }
    staffSeen.add(staffId);
  }

  for (const instrument of Object.values(state.instruments)) {
    diagnostics.push(
      ...validateOneInstrument(state, instrument).diagnostics.filter(
        (d) => d.severity === "error" || d.severity === "warning"
      )
    );
  }

  for (const staff of Object.values(state.staves)) {
    diagnostics.push(...validateOneStaff(state, staff).diagnostics);
  }

  return freezeResult(diagnostics);
}

function validateOneInstrument(
  state: Readonly<InstrumentTopologyState>,
  instrument: ProjectInstrumentInstance
): TopologyValidationResult {
  const diagnostics: TopologyDiagnostic[] = [];
  const id = String(instrument.id);

  if (!isScoreFamily(instrument.scoreFamily)) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_SCORE_FAMILY_INVALID,
        "error",
        `Invalid scoreFamily "${String(instrument.scoreFamily)}" on "${id}"`,
        [id]
      )
    );
  }

  const registryKey = resolveCanonicalInstrumentId(
    String(instrument.registryInstrumentId)
  );
  if (!getCanonicalInstrument(registryKey)) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_REGISTRY_INSTRUMENT_UNKNOWN,
        "error",
        `Unknown registry instrument "${registryKey}" on project instance "${id}"`,
        [id, registryKey]
      )
    );
  }

  const ownership = validateInstrumentStaffOwnership({
    instrumentId: instrument.id,
    staffIds: instrument.staffIds,
    staves: state.staves,
  });
  diagnostics.push(...ownership.diagnostics);

  const hasPrimary = instrument.staffIds.some((staffId) => {
    const staff = state.staves[String(staffId)];
    return staff?.role === "primary";
  });
  if (instrument.staffIds.length === 0 || !hasPrimary) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PRIMARY_STAFF_MISSING,
        "error",
        `Instrument "${id}" requires a primary staff`,
        [id]
      )
    );
  }

  return freezeResult(diagnostics);
}

function validateOneStaff(
  state: Readonly<InstrumentTopologyState>,
  staff: ProjectStaffDefinition
): TopologyValidationResult {
  const diagnostics: TopologyDiagnostic[] = [];
  const staffKey = String(staff.id);
  const owner = state.instruments[String(staff.instrumentId)];
  if (!owner) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_INSTRUMENT_NOT_FOUND,
        "error",
        `Staff "${staffKey}" references missing instrument "${String(staff.instrumentId)}"`,
        [staffKey, String(staff.instrumentId)]
      )
    );
    return freezeResult(diagnostics);
  }
  if (!owner.staffIds.some((id) => String(id) === staffKey)) {
    diagnostics.push(
      topologyDiagnostic(
        TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_STAFF_OWNERSHIP_INVALID,
        "error",
        `Staff "${staffKey}" not listed on owning instrument staffIds`,
        [staffKey, String(owner.id)]
      )
    );
  }
  return freezeResult(diagnostics);
}

/**
 * Staff IDs claimed by an instrument must exist and point back to that instrument.
 */
export function validateInstrumentStaffOwnership(input: {
  instrumentId: InstrumentId;
  staffIds: readonly StaffId[];
  staves: Readonly<Record<string, ProjectStaffDefinition>>;
}): TopologyValidationResult {
  const diagnostics: TopologyDiagnostic[] = [];
  const seen = new Set<string>();
  for (const staffId of input.staffIds) {
    const key = String(staffId);
    if (seen.has(key)) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DUPLICATE_STAFF_ID,
          "error",
          `Duplicate staff id "${key}" on instrument "${String(input.instrumentId)}"`,
          [key, String(input.instrumentId)]
        )
      );
    }
    seen.add(key);
    const staff = input.staves[key];
    if (!staff) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_STAFF_NOT_FOUND,
          "error",
          `Instrument "${String(input.instrumentId)}" references missing staff "${key}"`,
          [String(input.instrumentId), key]
        )
      );
      continue;
    }
    if (String(staff.instrumentId) !== String(input.instrumentId)) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_STAFF_OWNERSHIP_INVALID,
          "error",
          `Staff "${key}" owned by "${String(staff.instrumentId)}" not "${String(input.instrumentId)}"`,
          [key, String(staff.instrumentId), String(input.instrumentId)]
        )
      );
    }
  }
  return freezeResult(diagnostics);
}

/**
 * Command scope must reference existing instruments/staves when provided.
 */
export function validateTopologyCommandScope(input: {
  state: Readonly<InstrumentTopologyState>;
  scope: TopologyCommandScope;
}): TopologyValidationResult {
  const diagnostics: TopologyDiagnostic[] = [];
  const { state, scope } = input;

  for (const id of scope.instrumentIds ?? []) {
    if (!state.instruments[String(id)]) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_COMMAND_SCOPE_INVALID,
          "error",
          `Command scope instrument not found: "${String(id)}"`,
          [String(id)]
        )
      );
    }
  }
  for (const id of scope.staffIds ?? []) {
    if (!state.staves[String(id)]) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_COMMAND_SCOPE_INVALID,
          "error",
          `Command scope staff not found: "${String(id)}"`,
          [String(id)]
        )
      );
    }
  }
  for (const family of scope.familyIds ?? []) {
    if (!isScoreFamily(family)) {
      diagnostics.push(
        topologyDiagnostic(
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_SCORE_FAMILY_INVALID,
          "error",
          `Command scope scoreFamily invalid: "${family}"`,
          [family]
        )
      );
    }
  }

  return freezeResult(diagnostics);
}
