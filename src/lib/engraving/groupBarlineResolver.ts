import type { ScoreGroup } from "@/types/orchestralScore";
import type { RenderStaff } from "@/lib/engraving/orchestralRenderModel";
import type { GroupBarlineSpan } from "@/lib/engraving/engravingLayoutTypes";
import { normalizeScoreGroup } from "@/lib/orchestralScore/groups/scoreGroupAdapter";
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
    const normalized = normalizeScoreGroup(group);
    if (normalized.barlinePolicy !== "group") {
      continue;
    }

    const contiguousSpans = splitContiguousStaffSpans(normalized.staffIds, indexById);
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
