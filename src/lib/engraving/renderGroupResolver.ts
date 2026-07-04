import type { OrchestralScoreDocument, ScoreGroup, StaffId } from "@/types/orchestralScore";
import type { RenderGroup, RenderStaff } from "@/lib/engraving/orchestralRenderModel";

function renderGroupType(kind: ScoreGroup["kind"]): RenderGroup["type"] {
  if (kind === "brace") return "brace";
  if (kind === "bracket") return "bracket";
  return "none";
}

export function resolveRenderGroups(
  document: OrchestralScoreDocument,
  visibleStaves: RenderStaff[]
): RenderGroup[] {
  if (visibleStaves.length === 0) {
    return [];
  }

  const visibleStaffIds = new Set(visibleStaves.map((s) => s.staffId));
  const staffIndexById = new Map<StaffId, number>(
    visibleStaves.map((staff, index) => [staff.staffId, index])
  );

  const groups: RenderGroup[] = [];

  for (const group of document.groups) {
    if (group.kind === "barline") {
      continue;
    }

    const visibleMembers = group.staffIds.filter((staffId) =>
      visibleStaffIds.has(staffId)
    );

    if (visibleMembers.length < 2) {
      continue;
    }

    const orderedMembers = [...visibleMembers].sort(
      (a, b) => (staffIndexById.get(a) ?? 0) - (staffIndexById.get(b) ?? 0)
    );

    const startStaffIndex = staffIndexById.get(orderedMembers[0]!) ?? 0;
    const endStaffIndex =
      staffIndexById.get(orderedMembers[orderedMembers.length - 1]!) ?? startStaffIndex;

    groups.push({
      groupId: group.id,
      name: group.label ?? group.id,
      type: renderGroupType(group.kind),
      staffIds: orderedMembers,
      startStaffIndex,
      endStaffIndex,
    });
  }

  return groups.sort((a, b) => a.startStaffIndex - b.startStaffIndex);
}
