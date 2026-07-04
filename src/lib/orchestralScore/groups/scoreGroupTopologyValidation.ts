import type {
  InstrumentDefinition,
  ScoreGroup,
  StaffDefinition,
  StaffId,
} from "@/types/orchestralScore";
import { normalizeScoreGroup } from "@/lib/orchestralScore/groups/scoreGroupAdapter";

export type ScoreGroupTopologyWarningCode =
  | "BRACE_UNRELATED_INSTRUMENTS"
  | "FAMILY_GROUP_TOO_FEW_MEMBERS"
  | "DUPLICATE_STAFF_IN_GROUP"
  | "CONTRADICTORY_CONNECTOR_BARLINE"
  | "GROUP_STAFF_REFERENCE_MISSING";

export type ScoreGroupTopologyWarning = {
  code: ScoreGroupTopologyWarningCode;
  message: string;
  groupId?: ScoreGroup["id"];
  staffIds?: StaffId[];
};

export type ScoreGroupTopologyValidationResult = {
  valid: boolean;
  warnings: ScoreGroupTopologyWarning[];
};

function topologyWarning(
  code: ScoreGroupTopologyWarningCode,
  message: string,
  extra?: Pick<ScoreGroupTopologyWarning, "groupId" | "staffIds">
): ScoreGroupTopologyWarning {
  return { code, message, ...extra };
}

export function validateScoreGroupTopology(
  groups: ScoreGroup[],
  instruments: InstrumentDefinition[],
  staves: StaffDefinition[]
): ScoreGroupTopologyValidationResult {
  const warnings: ScoreGroupTopologyWarning[] = [];
  const staffById = new Map(staves.map((staff) => [staff.id, staff]));
  const instrumentById = new Map(instruments.map((instrument) => [instrument.id, instrument]));

  for (const group of groups) {
    const normalized = normalizeScoreGroup(group);

    const uniqueStaffIds = new Set(normalized.staffIds);
    if (uniqueStaffIds.size !== normalized.staffIds.length) {
      warnings.push(
        topologyWarning(
          "DUPLICATE_STAFF_IN_GROUP",
          `Group ${group.id} contains duplicate staff IDs`,
          { groupId: group.id, staffIds: normalized.staffIds }
        )
      );
    }

    for (const staffId of normalized.staffIds) {
      if (!staffById.has(staffId)) {
        warnings.push(
          topologyWarning(
            "GROUP_STAFF_REFERENCE_MISSING",
            `Group ${group.id} references missing staff ${staffId}`,
            { groupId: group.id, staffIds: [staffId] }
          )
        );
      }
    }

    if (normalized.staffIds.length < 2) {
      warnings.push(
        topologyWarning(
          "FAMILY_GROUP_TOO_FEW_MEMBERS",
          `Group ${group.id} has fewer than two staff members`,
          { groupId: group.id, staffIds: normalized.staffIds }
        )
      );
    }

    if (normalized.connector === "brace" && normalized.barlinePolicy === "group") {
      warnings.push(
        topologyWarning(
          "CONTRADICTORY_CONNECTOR_BARLINE",
          `Brace group ${group.id} must not use group barline policy`,
          { groupId: group.id }
        )
      );
    }

    if (normalized.connector === "none" && normalized.barlinePolicy === "none" && normalized.staffIds.length >= 2) {
      warnings.push(
        topologyWarning(
          "CONTRADICTORY_CONNECTOR_BARLINE",
          `Group ${group.id} spans multiple staves without connector or barline policy`,
          { groupId: group.id }
        )
      );
    }

    if (normalized.connector === "brace") {
      const instrumentIds = new Set(
        normalized.staffIds
          .map((staffId) => staffById.get(staffId)?.instrumentId)
          .filter(Boolean)
      );
      if (instrumentIds.size > 1) {
        warnings.push(
          topologyWarning(
            "BRACE_UNRELATED_INSTRUMENTS",
            `Brace group ${group.id} spans unrelated instruments`,
            { groupId: group.id, staffIds: normalized.staffIds }
          )
        );
      }

      if (normalized.staffIds.length !== 2) {
        warnings.push(
          topologyWarning(
            "BRACE_UNRELATED_INSTRUMENTS",
            `Brace group ${group.id} must span exactly two staves of one instrument`,
            { groupId: group.id, staffIds: normalized.staffIds }
          )
        );
      } else {
        const members = normalized.staffIds
          .map((staffId) => staffById.get(staffId))
          .filter(Boolean);
        const roles = members.map((staff) => {
          const instrument = instrumentById.get(staff!.instrumentId);
          return instrument?.staffTemplates.find((template) => template.staffIndex === staff!.staffIndex)?.role;
        });
        if (!roles.includes("upper") || !roles.includes("lower")) {
          warnings.push(
            topologyWarning(
              "BRACE_UNRELATED_INSTRUMENTS",
              `Brace group ${group.id} must join upper and lower staves of one instrument`,
              { groupId: group.id, staffIds: normalized.staffIds }
            )
          );
        }
      }
    }
  }

  return { valid: warnings.length === 0, warnings };
}
