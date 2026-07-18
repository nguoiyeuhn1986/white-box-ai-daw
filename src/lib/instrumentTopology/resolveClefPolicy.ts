/**
 * Phase 3H.7 — Resolve staff default clef policies.
 * Clef does not identify physical staff; clef changes never move notes.
 */

import type {
  ClefType,
  InstrumentDefinition,
  MeasureId,
  StaffDefinition,
} from "@/types/orchestralScore";
import type { Rational } from "@/types/scorePosition";
import type {
  InstrumentChangeEvent,
  InstrumentDoublingDefinition,
} from "./doublingChangeTypes";
import { resolveDisplayInstrumentAt } from "./resolveDisplayInstrument";
import { resolveStaffTopologyTemplate } from "./resolveStaffTopologyTemplate";
import type {
  StaffClefPolicy,
  StaffClefPolicyRecord,
} from "./staffPolicyTypes";

export function findStaffClefPolicy(
  policies: readonly StaffClefPolicyRecord[] | undefined,
  staffId: string
): StaffClefPolicy | null {
  const found = (policies ?? []).find(
    (p) => String(p.staffId) === String(staffId)
  );
  return found?.policy ?? null;
}

export function registryDefaultClefForStaff(input: {
  instrument: InstrumentDefinition;
  staff: StaffDefinition;
  registryInstrumentId?: string;
}): ClefType {
  const registryId =
    input.registryInstrumentId ?? input.instrument.templateKey;
  const templates = resolveStaffTopologyTemplate(registryId);
  const byIndex =
    templates.find((t) => t.staffIndex === input.staff.staffIndex) ??
    templates[Math.min(input.staff.staffIndex, templates.length - 1)] ??
    templates[0];
  return byIndex?.defaultClef ?? input.staff.defaultClef;
}

/**
 * Resolve the effective default clef for a staff.
 * Existing clef timeline events remain canonical for engraving at a beat;
 * this resolves only the staff default / policy layer.
 */
export function resolveStaffDefaultClef(input: {
  staff: StaffDefinition;
  instrument: InstrumentDefinition;
  policy?: StaffClefPolicy | null;
  doubling?: InstrumentDoublingDefinition | null;
  changes?: readonly InstrumentChangeEvent[];
  measureId?: MeasureId;
  position?: Rational;
  measureOrder?: ReadonlyMap<string, number>;
}): {
  defaultClef: ClefType;
  source: StaffClefPolicy["source"] | "staffDefault";
} {
  const policy = input.policy ?? null;

  if (policy?.source === "explicit" && policy.defaultClef) {
    return { defaultClef: policy.defaultClef, source: "explicit" };
  }

  if (policy?.source === "instrumentChange" && input.measureId && input.position) {
    const display = resolveDisplayInstrumentAt({
      instrument: input.instrument,
      doubling: input.doubling,
      changes: input.changes ?? [],
      measureId: input.measureId,
      position: input.position,
      measureOrder: input.measureOrder,
    });
    return {
      defaultClef: registryDefaultClefForStaff({
        instrument: input.instrument,
        staff: input.staff,
        registryInstrumentId: String(display.registryInstrumentId),
      }),
      source: "instrumentChange",
    };
  }

  if (policy?.source === "registry" || policy?.source === "instrumentChange") {
    return {
      defaultClef: registryDefaultClefForStaff({
        instrument: input.instrument,
        staff: input.staff,
      }),
      source: policy.source,
    };
  }

  return {
    defaultClef: input.staff.defaultClef,
    source: "staffDefault",
  };
}

/** Piano / grand-staff primary (upper) and secondary (lower) defaults. */
export function resolveGrandStaffDefaultClefs(registryInstrumentId: string): {
  primary: ClefType;
  secondary: ClefType;
} | null {
  const templates = resolveStaffTopologyTemplate(registryInstrumentId);
  if (templates.length < 2) return null;
  return {
    primary: templates[0]!.defaultClef,
    secondary: templates[1]!.defaultClef,
  };
}
