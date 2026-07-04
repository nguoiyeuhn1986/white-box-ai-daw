import type { ScoreGroup } from "@/types/orchestralScore";
import type { RenderStaff } from "@/lib/engraving/orchestralRenderModel";
import type {
  InstrumentNameKind,
  SystemStaffLayout,
} from "@/lib/engraving/engravingLayoutTypes";
import { resolveGroupBarlineSpans } from "@/lib/engraving/groupBarlineResolver";
import {
  resolveEngravingGroupConnectors,
  validateEngravingConnectors,
} from "@/lib/engraving/groupConnectorResolver";
import { resolveStaffLabels } from "@/lib/engraving/staffLabelResolver";
import {
  mergeLayoutValidation,
  resolveEngravingStaffOrder,
  validateEngravingStaffOrder,
  validatePairedStaffVisibility,
} from "@/lib/engraving/staffOrderResolver";

export type BuildSystemStaffLayoutInput = {
  systemIndex: number;
  renderStaves: RenderStaff[];
  groups: ScoreGroup[];
  nameKind?: InstrumentNameKind;
};

export function buildSystemStaffLayout(
  input: BuildSystemStaffLayoutInput
): SystemStaffLayout {
  const { systemIndex, renderStaves, groups } = input;
  const nameKind: InstrumentNameKind =
    input.nameKind ?? (systemIndex === 0 ? "full" : "short");

  const ordered = resolveEngravingStaffOrder(renderStaves);
  const staves = resolveStaffLabels(ordered, systemIndex).map((staff) => ({
    ...staff,
    labelKind: nameKind,
  }));

  const connectors = resolveEngravingGroupConnectors(groups, ordered);
  const groupBarlineSpans = resolveGroupBarlineSpans(groups, ordered);

  const validation = mergeLayoutValidation(
    validateEngravingStaffOrder(ordered, groups),
    validatePairedStaffVisibility(ordered),
    validateEngravingConnectors(groups, ordered, connectors)
  );

  return {
    systemIndex,
    nameKind,
    staves,
    connectors,
    groupBarlineSpans,
    validation,
  };
}

export function buildSystemStaffLayouts(
  renderStaves: RenderStaff[],
  groups: ScoreGroup[],
  systemCount: number
): SystemStaffLayout[] {
  const layouts: SystemStaffLayout[] = [];
  for (let systemIndex = 0; systemIndex < systemCount; systemIndex++) {
    layouts.push(
      buildSystemStaffLayout({
        systemIndex,
        renderStaves,
        groups,
      })
    );
  }
  return layouts;
}
