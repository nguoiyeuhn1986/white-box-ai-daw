import type { ScoreGroup } from "@/types/orchestralScore";
import type { RenderStaff } from "@/lib/engraving/orchestralRenderModel";
import type { GroupBarlineSpan } from "@/lib/engraving/engravingLayoutTypes";
import {
  resolveEngravingStaffOrder,
  splitContiguousStaffSpans,
  systemStaffIndexById,
} from "@/lib/engraving/staffOrderResolver";

export function resolveGroupBarlineSpans(
  groups: ScoreGroup[],
  orderedVisibleStaves: RenderStaff[]
): GroupBarlineSpan[] {
  const ordered = resolveEngravingStaffOrder(orderedVisibleStaves);
  const indexById = systemStaffIndexById(ordered);
  const spans: GroupBarlineSpan[] = [];

  for (const group of groups) {
    if (group.kind !== "barline") {
      continue;
    }

    const contiguousSpans = splitContiguousStaffSpans(group.staffIds, indexById);
    for (const staffIds of contiguousSpans) {
      if (staffIds.length < 2) {
        continue;
      }

      const startSystemStaffIndex = indexById.get(staffIds[0]!) ?? 0;
      const endSystemStaffIndex =
        indexById.get(staffIds[staffIds.length - 1]!) ?? startSystemStaffIndex;

      spans.push({
        groupId: group.id,
        startSystemStaffIndex,
        endSystemStaffIndex,
        staffIds,
      });
    }
  }

  return spans;
}
