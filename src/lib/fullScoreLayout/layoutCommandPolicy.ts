/**
 * Phase 3J.9 — Full Score / Current Part layout command enablement.
 */

export type FullScoreLayoutCommandState = {
  enabled: boolean;
  tooltip: string;
  disabledReason?: string;
};

export type FullScoreLayoutCommandAvailability = {
  addSystemBreak: FullScoreLayoutCommandState;
  addPageBreak: FullScoreLayoutCommandState;
  setStaffVisibility: FullScoreLayoutCommandState;
  setVerticalSpacing: FullScoreLayoutCommandState;
  setMeasureWidth: FullScoreLayoutCommandState;
  setStaffGroup: FullScoreLayoutCommandState;
  setMultimeasureRestPolicy: FullScoreLayoutCommandState;
  setPageTemplate: FullScoreLayoutCommandState;
  setHeaderFooter: FullScoreLayoutCommandState;
  anyEnabled: boolean;
  shortcutsEnabled: boolean;
  activeLayoutProfileId: string | null;
  activeMeasureId: string | null;
  surface: "fullScore" | "currentPart" | "blocked";
};

function disabled(
  tooltip: string,
  reason: string
): FullScoreLayoutCommandState {
  return { enabled: false, tooltip, disabledReason: reason };
}

function enabled(tooltip: string): FullScoreLayoutCommandState {
  return { enabled: true, tooltip };
}

function emptyAvailability(
  tips: Record<string, string>,
  reason: string,
  surface: FullScoreLayoutCommandAvailability["surface"] = "blocked"
): FullScoreLayoutCommandAvailability {
  return {
    addSystemBreak: disabled(tips.systemBreak, reason),
    addPageBreak: disabled(tips.pageBreak, reason),
    setStaffVisibility: disabled(tips.visibility, reason),
    setVerticalSpacing: disabled(tips.spacing, reason),
    setMeasureWidth: disabled(tips.width, reason),
    setStaffGroup: disabled(tips.group, reason),
    setMultimeasureRestPolicy: disabled(tips.mmr, reason),
    setPageTemplate: disabled(tips.page, reason),
    setHeaderFooter: disabled(tips.header, reason),
    anyEnabled: false,
    shortcutsEnabled: false,
    activeLayoutProfileId: null,
    activeMeasureId: null,
    surface,
  };
}

export function resolveFullScoreLayoutCommands(input: {
  layoutMode: "part" | "full" | string | undefined;
  scoreEditorFocused: boolean;
  textOrInspectorFocused?: boolean;
  commandPaletteInputFocused?: boolean;
  activeMeasureId?: string | null;
  activeLayoutProfileId?: string | null;
}): FullScoreLayoutCommandAvailability {
  const tips = {
    systemBreak: "Add system break",
    pageBreak: "Add page break",
    visibility: "Staff visibility",
    spacing: "Vertical spacing",
    width: "Measure width",
    group: "Staff group / barline",
    mmr: "Multimeasure rest policy",
    page: "Page setup",
    header: "Header / footer",
  } as const;

  const blocked =
    input.textOrInspectorFocused || input.commandPaletteInputFocused;

  if (input.layoutMode !== "full" && input.layoutMode !== "part") {
    return emptyAvailability(tips, "Layout editing requires Full Score or Current Part");
  }

  if (blocked) {
    return emptyAvailability(
      tips,
      "Editor text field focused",
      input.layoutMode === "full" ? "fullScore" : "currentPart"
    );
  }

  if (!input.scoreEditorFocused) {
    return emptyAvailability(
      tips,
      "Score editor not focused",
      input.layoutMode === "full" ? "fullScore" : "currentPart"
    );
  }

  const surface =
    input.layoutMode === "full" ? "fullScore" : "currentPart";

  return {
    addSystemBreak: enabled(tips.systemBreak),
    addPageBreak: enabled(tips.pageBreak),
    setStaffVisibility: enabled(tips.visibility),
    setVerticalSpacing: enabled(tips.spacing),
    setMeasureWidth: enabled(tips.width),
    setStaffGroup: enabled(tips.group),
    setMultimeasureRestPolicy: enabled(tips.mmr),
    setPageTemplate: enabled(tips.page),
    setHeaderFooter: enabled(tips.header),
    anyEnabled: true,
    shortcutsEnabled: true,
    activeLayoutProfileId: input.activeLayoutProfileId ?? null,
    activeMeasureId: input.activeMeasureId ?? null,
    surface,
  };
}
