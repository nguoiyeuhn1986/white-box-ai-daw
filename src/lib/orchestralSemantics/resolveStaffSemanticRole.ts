/**
 * Phase 4.1 — Staff semantic role resolution (pure).
 */

import type {
  InstrumentDefinition,
  InstrumentStaffRole,
  StaffDefinition,
  StaffId,
} from "@/types/orchestralScore";
import {
  staffRoleFromTemplateRole,
  type InstrumentStaffTopology,
  type StaffSemanticRole,
} from "./types";

export function resolveStaffSemanticRole(input: {
  staff: Readonly<StaffDefinition>;
  instrument: Readonly<InstrumentDefinition>;
  orderedStaffIds: readonly StaffId[];
}): StaffSemanticRole {
  const template =
    input.instrument.staffTemplates.find(
      (t) => t.staffIndex === input.staff.staffIndex
    ) ?? input.instrument.staffTemplates[0];
  const role: InstrumentStaffRole = template?.role ?? "main";
  const staffCount = Math.max(
    input.orderedStaffIds.length,
    input.instrument.staffTemplates.length,
    1
  );
  return staffRoleFromTemplateRole(role, input.staff.staffIndex, staffCount);
}

export function resolveInstrumentStaffTopology(input: {
  instrument: Readonly<InstrumentDefinition>;
  staves: readonly StaffDefinition[];
}): InstrumentStaffTopology {
  const owned = input.staves
    .filter((s) => String(s.instrumentId) === String(input.instrument.id))
    .slice()
    .sort((a, b) => a.staffIndex - b.staffIndex);
  const staffIds = owned.map((s) => s.id);
  const roles = owned.map((s) =>
    resolveStaffSemanticRole({
      staff: s,
      instrument: input.instrument,
      orderedStaffIds: staffIds,
    })
  );
  const paired =
    roles.includes("pairedUpper") && roles.includes("pairedLower");
  return Object.freeze({
    staffIds: Object.freeze([...staffIds]),
    staffCount: staffIds.length,
    paired,
    roles: Object.freeze([...roles]),
  });
}
