/**
 * Phase 3H.7 — Resolve / validate staff-type policies.
 */

import type {
  InstrumentDefinition,
  StaffDefinition,
} from "@/types/orchestralScore";
import type { StaffType } from "./types";
import type { StaffTypePolicyRecord } from "./staffPolicyTypes";
import { TWO_STAFF_TEMPLATE_KEYS } from "@/lib/orchestralScore/templates/instrumentStaffTemplates";

/** Tablature is declared in the type union but not supported yet. */
export const STAFF_TYPE_TAB_SUPPORTED = false;

export function findStaffTypePolicy(
  policies: readonly StaffTypePolicyRecord[] | undefined,
  staffId: string
): StaffType | null {
  const found = (policies ?? []).find(
    (p) => String(p.staffId) === String(staffId)
  );
  return found?.staffType ?? null;
}

/**
 * Infer staff type when no explicit policy is stored.
 */
export function inferStaffType(input: {
  staff: StaffDefinition;
  instrument: InstrumentDefinition;
}): StaffType {
  if (input.staff.staffType) return input.staff.staffType;
  const template =
    input.instrument.staffTemplates.find(
      (t) => t.staffIndex === input.staff.staffIndex
    ) ?? input.instrument.staffTemplates[input.staff.staffIndex];
  const role = template?.role;
  if (role === "ossia" || role === "auxiliary") {
    // Visual role stays on template; engraving type remains pitched unless percussion.
    if (input.staff.defaultClef === "percussion") return "percussion";
    return "pitched";
  }
  if (role === "percussion" || input.staff.defaultClef === "percussion") {
    return "percussion";
  }
  if (
    TWO_STAFF_TEMPLATE_KEYS.has(input.instrument.templateKey) ||
    role === "upper" ||
    role === "lower"
  ) {
    return "grandStaff";
  }
  return "pitched";
}

export function resolveStaffType(input: {
  staff: StaffDefinition;
  instrument: InstrumentDefinition;
  policyType?: StaffType | null;
}): StaffType {
  if (input.policyType) return input.policyType;
  return inferStaffType(input);
}

export function isStaffTypeSupported(staffType: StaffType): boolean {
  if (staffType === "tab") return STAFF_TYPE_TAB_SUPPORTED;
  return (
    staffType === "pitched" ||
    staffType === "grandStaff" ||
    staffType === "percussion" ||
    staffType === "singleLine"
  );
}
