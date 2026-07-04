import type { ScoreGroup, StaffId } from "@/types/orchestralScore";
import type { RenderStaff } from "@/lib/engraving/orchestralRenderModel";
import { scoreGroupHasConnector } from "@/lib/orchestralScore/groups/scoreGroupAdapter";
import type {
  EngravingLayoutValidationResult,
  EngravingLayoutWarning,
} from "@/lib/engraving/engravingLayoutTypes";
import { PAIRED_STAFF_ROLES } from "@/lib/engraving/engravingLayoutTypes";

function warning(
  code: EngravingLayoutWarning["code"],
  message: string,
  extra?: Pick<EngravingLayoutWarning, "staffIds" | "groupId">
): EngravingLayoutWarning {
  return { code, message, ...extra };
}

export function compareRenderStaffOrder(a: RenderStaff, b: RenderStaff): number {
  if (a.scoreOrder !== b.scoreOrder) {
    return a.scoreOrder - b.scoreOrder;
  }
  if (a.staffIndex !== b.staffIndex) {
    return a.staffIndex - b.staffIndex;
  }
  return a.staffId.localeCompare(b.staffId);
}

export function resolveEngravingStaffOrder(renderStaves: RenderStaff[]): RenderStaff[] {
  return [...renderStaves].sort(compareRenderStaffOrder);
}

function staffOrderKey(staff: RenderStaff): string {
  return `${staff.scoreOrder}:${staff.staffIndex}`;
}

function instrumentStaffs(
  staves: RenderStaff[],
  instrumentId: RenderStaff["instrumentId"]
): RenderStaff[] {
  return staves
    .filter((staff) => staff.instrumentId === instrumentId)
    .sort((a, b) => a.staffIndex - b.staffIndex);
}

function isPairedInstrument(staves: RenderStaff[], instrumentId: RenderStaff["instrumentId"]): boolean {
  const instrumentStaves = instrumentStaffs(staves, instrumentId);
  return (
    instrumentStaves.length === 2 &&
    instrumentStaves.some((staff) => PAIRED_STAFF_ROLES.has(staff.role))
  );
}

export function validateEngravingStaffOrder(
  staves: RenderStaff[],
  groups: ScoreGroup[] = []
): EngravingLayoutValidationResult {
  const warnings: EngravingLayoutWarning[] = [];
  const seenKeys = new Set<string>();
  const staffIds = new Set(staves.map((staff) => staff.staffId));

  for (const staff of staves) {
    const key = staffOrderKey(staff);
    if (seenKeys.has(key)) {
      warnings.push(
        warning(
          "DUPLICATE_STAFF_ORDER_KEY",
          `Duplicate scoreOrder/staffIndex for staff ${staff.staffId}`,
          { staffIds: [staff.staffId] }
        )
      );
    }
    seenKeys.add(key);
  }

  const byInstrument = new Map<RenderStaff["instrumentId"], RenderStaff[]>();
  for (const staff of staves) {
    const bucket = byInstrument.get(staff.instrumentId) ?? [];
    bucket.push(staff);
    byInstrument.set(staff.instrumentId, bucket);
  }

  for (const [instrumentId, instrumentStaves] of byInstrument) {
    const ordered = [...instrumentStaves].sort((a, b) => a.staffIndex - b.staffIndex);
    for (let i = 1; i < ordered.length; i++) {
      const prev = ordered[i - 1]!;
      const current = ordered[i]!;
      if (current.staffIndex - prev.staffIndex > 1) {
        warnings.push(
          warning(
            "STAFF_INDEX_GAP",
            `Staff index gap for instrument ${instrumentId}`,
            { staffIds: [prev.staffId, current.staffId] }
          )
        );
      }
      if (
        isPairedInstrument(staves, instrumentId) &&
        prev.role === "lower" &&
        current.role === "upper"
      ) {
        warnings.push(
          warning(
            "LOWER_STAFF_BEFORE_UPPER",
            `Lower staff appears before upper staff for instrument ${instrumentId}`,
            { staffIds: [prev.staffId, current.staffId] }
          )
        );
      }
    }

    if (ordered.length === 2 && isPairedInstrument(staves, instrumentId)) {
      const upper = ordered.find((staff) => staff.role === "upper" || staff.staffIndex === 0);
      const lower = ordered.find((staff) => staff.role === "lower" || staff.staffIndex === 1);
      if (upper && lower && upper.staffIndex > lower.staffIndex) {
        warnings.push(
          warning(
            "LOWER_STAFF_BEFORE_UPPER",
            `Piano/Harp lower staff appears before upper staff`,
            { staffIds: [upper.staffId, lower.staffId] }
          )
        );
      }
    }
  }

  for (const group of groups) {
    for (const staffId of group.staffIds) {
      if (!staffIds.has(staffId)) {
        warnings.push(
          warning(
            "GROUP_STAFF_REFERENCE_MISSING",
            `Group ${group.id} references missing staff ${staffId}`,
            { groupId: group.id, staffIds: [staffId] }
          )
        );
      }
    }

    if (scoreGroupHasConnector(group, "brace")) {
      const visibleMembers = group.staffIds.filter((id) => staffIds.has(id));
      if (visibleMembers.length === 1) {
        warnings.push(
          warning(
            "ORPHAN_BRACE_GROUP",
            `Brace group ${group.id} has only one visible staff member`,
            { groupId: group.id, staffIds: visibleMembers }
          )
        );
      }
    }
  }

  return { valid: warnings.length === 0, warnings };
}

export function validatePairedStaffVisibility(
  staves: RenderStaff[]
): EngravingLayoutValidationResult {
  const warnings: EngravingLayoutWarning[] = [];
  const byInstrument = new Map<RenderStaff["instrumentId"], RenderStaff[]>();

  for (const staff of staves) {
    const bucket = byInstrument.get(staff.instrumentId) ?? [];
    bucket.push(staff);
    byInstrument.set(staff.instrumentId, bucket);
  }

  for (const [instrumentId, instrumentStaves] of byInstrument) {
    const ordered = [...instrumentStaves].sort((a, b) => a.staffIndex - b.staffIndex);
    const looksPaired = ordered.some((staff) => PAIRED_STAFF_ROLES.has(staff.role));

    if (!looksPaired) {
      continue;
    }

    if (ordered.length > 2) {
      warnings.push(
        warning(
          "INVALID_PAIRED_STAFF_STRUCTURE",
          `Paired instrument ${instrumentId} has more than two visible staves`,
          { staffIds: ordered.map((staff) => staff.staffId) }
        )
      );
      continue;
    }

    const upper = ordered.find((staff) => staff.role === "upper" || staff.staffIndex === 0);
    const lower = ordered.find((staff) => staff.role === "lower" || staff.staffIndex === 1);

    if (ordered.length === 1 && lower && !upper) {
      warnings.push(
        warning(
          "ORPHAN_LOWER_STAFF",
          `Lower staff visible without upper staff for instrument ${instrumentId}`,
          { staffIds: [lower.staffId] }
        )
      );
      continue;
    }

    if (ordered.length === 2 && upper && lower) {
      if (upper.staffIndex > lower.staffIndex) {
        warnings.push(
          warning(
            "LOWER_STAFF_BEFORE_UPPER",
            `Lower staff appears before upper staff for instrument ${instrumentId}`,
            { staffIds: [upper.staffId, lower.staffId] }
          )
        );
      }
    }

    if (lower && !upper) {
      warnings.push(
        warning(
          "ORPHAN_LOWER_STAFF",
          `Lower staff visible without upper staff for instrument ${instrumentId}`,
          { staffIds: [lower.staffId] }
        )
      );
    }
  }

  return { valid: warnings.length === 0, warnings };
}

export function mergeLayoutValidation(
  ...results: EngravingLayoutValidationResult[]
): EngravingLayoutValidationResult {
  const warnings = results.flatMap((result) => result.warnings);
  return { valid: warnings.length === 0, warnings };
}

export function systemStaffIndexById(
  staves: RenderStaff[]
): Map<StaffId, number> {
  const ordered = resolveEngravingStaffOrder(staves);
  return new Map(ordered.map((staff, index) => [staff.staffId, index]));
}

export function splitContiguousStaffSpans(
  staffIds: StaffId[],
  indexById: Map<StaffId, number>
): StaffId[][] {
  const ordered = [...staffIds]
    .filter((staffId) => indexById.has(staffId))
    .sort((a, b) => (indexById.get(a) ?? 0) - (indexById.get(b) ?? 0));

  if (ordered.length === 0) {
    return [];
  }

  const spans: StaffId[][] = [];
  let current: StaffId[] = [ordered[0]!];

  for (let i = 1; i < ordered.length; i++) {
    const prevIndex = indexById.get(ordered[i - 1]!) ?? 0;
    const nextIndex = indexById.get(ordered[i]!) ?? 0;
    if (nextIndex - prevIndex === 1) {
      current.push(ordered[i]!);
    } else {
      spans.push(current);
      current = [ordered[i]!];
    }
  }

  spans.push(current);
  return spans;
}
