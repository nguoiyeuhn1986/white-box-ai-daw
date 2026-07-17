/**
 * Phase 3H.1 — Deterministic topology order normalization (pure).
 *
 * Does not mutate inputs. Never sorts by display name.
 */

import type { InstrumentId, StaffId } from "@/types/orchestralScore";
import type {
  InstrumentTopologyState,
  ProjectInstrumentInstance,
  ProjectStaffDefinition,
} from "./types";

/**
 * Normalize instrumentOrder:
 * - preserve relative order of known IDs from the input list
 * - append any instruments missing from the list by ascending scoreOrder then id
 * - drop unknown IDs not present in instruments
 */
export function normalizeInstrumentOrder(input: {
  instrumentOrder: readonly InstrumentId[];
  instruments: Readonly<Record<string, ProjectInstrumentInstance>>;
}): readonly InstrumentId[] {
  const known = new Set(Object.keys(input.instruments));
  const seen = new Set<string>();
  const out: InstrumentId[] = [];

  for (const id of input.instrumentOrder) {
    const key = String(id);
    if (!known.has(key) || seen.has(key)) continue;
    seen.add(key);
    out.push(id);
  }

  const missing = Object.values(input.instruments)
    .filter((inst) => !seen.has(String(inst.id)))
    .slice()
    .sort((a, b) => {
      if (a.scoreOrder !== b.scoreOrder) return a.scoreOrder - b.scoreOrder;
      return String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0;
    });

  for (const inst of missing) {
    out.push(inst.id);
  }

  return Object.freeze([...out]);
}

/**
 * Normalize staffIds for one instrument by ascending ordinal then id.
 * Drops unknown staff IDs and IDs not owned by the instrument.
 */
export function normalizeStaffOrder(input: {
  instrumentId: InstrumentId;
  staffIds: readonly StaffId[];
  staves: Readonly<Record<string, ProjectStaffDefinition>>;
}): readonly StaffId[] {
  const owned = input.staffIds
    .map((id) => input.staves[String(id)])
    .filter(
      (staff): staff is ProjectStaffDefinition =>
        !!staff && String(staff.instrumentId) === String(input.instrumentId)
    );

  const unique = new Map<string, ProjectStaffDefinition>();
  for (const staff of owned) {
    unique.set(String(staff.id), staff);
  }

  const sorted = [...unique.values()].sort((a, b) => {
    if (a.ordinal !== b.ordinal) return a.ordinal - b.ordinal;
    return String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0;
  });

  return Object.freeze(sorted.map((s) => s.id));
}

/**
 * Produce a normalized topology snapshot (new object; input untouched).
 */
export function normalizeInstrumentTopologyState(
  state: Readonly<InstrumentTopologyState>
): InstrumentTopologyState {
  const instrumentOrder = normalizeInstrumentOrder({
    instrumentOrder: state.instrumentOrder,
    instruments: state.instruments,
  });

  const instruments: Record<string, ProjectInstrumentInstance> = {};
  for (const id of instrumentOrder) {
    const inst = state.instruments[String(id)]!;
    const staffIds = normalizeStaffOrder({
      instrumentId: inst.id,
      staffIds: inst.staffIds,
      staves: state.staves,
    });
    instruments[String(id)] = Object.freeze({
      ...inst,
      staffIds,
    });
  }

  const staves: Record<string, ProjectStaffDefinition> = {};
  for (const [key, staff] of Object.entries(state.staves)) {
    if (instruments[String(staff.instrumentId)]) {
      staves[key] = Object.freeze({ ...staff });
    }
  }

  return Object.freeze({
    instrumentOrder,
    instruments: Object.freeze(instruments),
    staves: Object.freeze(staves),
  });
}
