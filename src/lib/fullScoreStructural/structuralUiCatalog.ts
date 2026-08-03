/**
 * Phase 3F.9 — Compact structural command catalog for menus / palette.
 * Labels only — execution goes through ViaStore adapters.
 */

export type StructuralUiActionId =
  | "insertBefore"
  | "insertAfter"
  | "duplicateMeasure"
  | "deleteMeasure"
  | "splitAtCaret"
  | "joinWithNext"
  | "insertRange"
  | "deleteRange";

export type StructuralUiCommandDescriptor = {
  id: StructuralUiActionId;
  label: string;
  shortcutHint?: string;
  commandType: string;
};

export function listFullScoreStructuralCommands(): readonly StructuralUiCommandDescriptor[] {
  return Object.freeze([
    {
      id: "insertBefore",
      label: "Insert measure before",
      commandType: "INSERT_MEASURE_V1",
    },
    {
      id: "insertAfter",
      label: "Insert measure after",
      shortcutHint: "Ctrl+Shift+Enter",
      commandType: "INSERT_MEASURE_V1",
    },
    {
      id: "deleteMeasure",
      label: "Delete measure",
      shortcutHint: "Ctrl+Alt+Backspace",
      commandType: "DELETE_MEASURE_V1",
    },
    {
      id: "duplicateMeasure",
      label: "Duplicate measure",
      commandType: "DUPLICATE_MEASURE_V1",
    },
    {
      id: "splitAtCaret",
      label: "Split measure at caret",
      commandType: "SPLIT_MEASURE_V1",
    },
    {
      id: "joinWithNext",
      label: "Join with next measure",
      commandType: "JOIN_MEASURES_V1",
    },
    {
      id: "insertRange",
      label: "Insert measure range",
      commandType: "INSERT_MEASURE_RANGE_V1",
    },
    {
      id: "deleteRange",
      label: "Delete measure range",
      commandType: "DELETE_MEASURE_RANGE_V1",
    },
  ]);
}
