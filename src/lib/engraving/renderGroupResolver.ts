import type { OrchestralScoreDocument, StaffId } from "@/types/orchestralScore";

import type { RenderGroup, RenderStaff } from "@/lib/engraving/orchestralRenderModel";

import {

  normalizeScoreGroup,

  scoreGroupDisplayName,

} from "@/lib/orchestralScore/groups/scoreGroupAdapter";



function renderGroupType(connector: ReturnType<typeof normalizeScoreGroup>["connector"]): RenderGroup["type"] {

  if (connector === "brace") return "brace";

  if (connector === "bracket") return "bracket";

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

    const normalized = normalizeScoreGroup(group);

    if (normalized.connector === "none") {

      continue;

    }



    const visibleMembers = normalized.staffIds.filter((staffId) =>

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

      name: scoreGroupDisplayName(group),

      type: renderGroupType(normalized.connector),

      staffIds: orderedMembers,

      startStaffIndex,

      endStaffIndex,

    });

  }



  return groups.sort((a, b) => a.startStaffIndex - b.startStaffIndex);

}


