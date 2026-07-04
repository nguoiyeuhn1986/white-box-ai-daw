import type { ScoreGroup } from "@/types/orchestralScore";
import type { RenderStaff } from "@/lib/engraving/orchestralRenderModel";
import type {
  EngravingGroupConnector,
  EngravingLayoutValidationResult,
  EngravingLayoutWarning,
} from "@/lib/engraving/engravingLayoutTypes";
import {
  normalizeScoreGroup,
  scoreGroupHasConnector,
} from "@/lib/orchestralScore/groups/scoreGroupAdapter";
import {
  resolveEngravingStaffOrder,
  splitContiguousStaffSpans,
  systemStaffIndexById,
} from "@/lib/engraving/staffOrderResolver";

function connectorWarning(
  code: EngravingLayoutWarning["code"],
  message: string,
  groupId: EngravingGroupConnector["groupId"],
  staffIds?: EngravingGroupConnector["staffIds"]
): EngravingLayoutWarning {
  return { code, message, groupId, staffIds };
}

export function resolveEngravingGroupConnectors(
  groups: ScoreGroup[],
  orderedVisibleStaves: RenderStaff[]
): EngravingGroupConnector[] {
  const ordered = resolveEngravingStaffOrder(orderedVisibleStaves);
  const indexById = systemStaffIndexById(ordered);
  const connectors: EngravingGroupConnector[] = [];

  for (const group of groups) {
    const normalized = normalizeScoreGroup(group);
    if (normalized.connector === "none") {
      continue;
    }

    const spans = splitContiguousStaffSpans(normalized.staffIds, indexById);
    for (const span of spans) {
      if (span.length < 2) {
        continue;
      }

      const startSystemStaffIndex = indexById.get(span[0]!) ?? 0;
      const endSystemStaffIndex = indexById.get(span[span.length - 1]!) ?? startSystemStaffIndex;

      connectors.push({
        groupId: group.id,
        kind: normalized.connector as EngravingGroupConnector["kind"],
        startSystemStaffIndex,
        endSystemStaffIndex,
        staffIds: span,
        isContiguous: endSystemStaffIndex - startSystemStaffIndex === span.length - 1,
      });
    }
  }

  return connectors;
}

export function validateEngravingConnectors(
  groups: ScoreGroup[],
  orderedVisibleStaves: RenderStaff[],
  connectors: EngravingGroupConnector[]
): EngravingLayoutValidationResult {
  const warnings: EngravingLayoutWarning[] = [];
  const indexById = systemStaffIndexById(resolveEngravingStaffOrder(orderedVisibleStaves));

  for (const group of groups) {
    if (!scoreGroupHasConnector(group, "brace") && !scoreGroupHasConnector(group, "bracket")) {
      continue;
    }

    const normalized = normalizeScoreGroup(group);
    const visibleMembers = normalized.staffIds.filter((staffId) => indexById.has(staffId));
    if (visibleMembers.length < 2) {
      continue;
    }

    const spans = splitContiguousStaffSpans(normalized.staffIds, indexById);
    if (spans.length > 1) {
      warnings.push(
        connectorWarning(
          "NON_CONTIGUOUS_CONNECTOR",
          `Group ${group.id} has non-contiguous visible members`,
          group.id,
          visibleMembers
        )
      );
    }
  }

  for (const connector of connectors) {
    if (!connector.isContiguous) {
      warnings.push(
        connectorWarning(
          "NON_CONTIGUOUS_CONNECTOR",
          `Connector ${connector.groupId} spans a non-contiguous staff range`,
          connector.groupId,
          connector.staffIds
        )
      );
    }
  }

  return { valid: warnings.length === 0, warnings };
}
