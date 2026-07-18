/**
 * Phase 3J.9 — Compact layout UI command catalog (menu / Inspector / palette).
 */

export type LayoutUiActionId =
  | "addSystemBreak"
  | "addPageBreak"
  | "setStaffVisibility"
  | "setVerticalSpacing"
  | "setMeasureWidth"
  | "setStaffGroup"
  | "setMultimeasureRestPolicy"
  | "setPageTemplate"
  | "setHeaderFooter";

export type LayoutUiCommandDescriptor = {
  id: LayoutUiActionId;
  label: string;
  group:
    | "breaks"
    | "visibility"
    | "spacing"
    | "width"
    | "groups"
    | "mmr"
    | "page";
};

const CATALOG: readonly LayoutUiCommandDescriptor[] = Object.freeze([
  { id: "addSystemBreak", label: "System break", group: "breaks" },
  { id: "addPageBreak", label: "Page break", group: "breaks" },
  { id: "setStaffVisibility", label: "Staff visibility", group: "visibility" },
  { id: "setVerticalSpacing", label: "Vertical spacing", group: "spacing" },
  { id: "setMeasureWidth", label: "Measure width", group: "width" },
  { id: "setStaffGroup", label: "Staff group", group: "groups" },
  {
    id: "setMultimeasureRestPolicy",
    label: "Multimeasure rests",
    group: "mmr",
  },
  { id: "setPageTemplate", label: "Page setup", group: "page" },
  { id: "setHeaderFooter", label: "Headers / footers", group: "page" },
]);

export function listFullScoreLayoutCommands(): readonly LayoutUiCommandDescriptor[] {
  return CATALOG;
}
