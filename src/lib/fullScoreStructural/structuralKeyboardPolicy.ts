/**
 * Phase 3F.9 — Keyboard routing for Full Score structural shortcuts.
 * Blocks when typing / Inspector text editing / wrong layout / unfocused.
 */

import type { ScoreShortcutAction } from "@/lib/scoreEditorShortcuts";

const STRUCTURAL_SHORTCUT_ACTIONS = new Set<ScoreShortcutAction>([
  "insertMeasureAfter",
  "deleteSelectedMeasure",
]);

export function isFullScoreStructuralAllowedShortcut(
  action: ScoreShortcutAction
): boolean {
  return STRUCTURAL_SHORTCUT_ACTIONS.has(action);
}

export type ShouldRouteFullScoreStructuralShortcutInput = {
  action: ScoreShortcutAction;
  layoutMode: "part" | "full" | string | undefined;
  scoreEditorFocused: boolean;
  textOrInspectorFocused: boolean;
  /** Active measure / caret context present. */
  hasMeasureContext: boolean;
  /** For delete: measure must be empty for the scoped shortcut. */
  activeMeasureEmpty?: boolean;
};

export function shouldRouteFullScoreStructuralShortcut(
  input: ShouldRouteFullScoreStructuralShortcutInput
): boolean {
  if (!isFullScoreStructuralAllowedShortcut(input.action)) return false;
  if (input.layoutMode !== "full") return false;
  if (!input.scoreEditorFocused) return false;
  if (input.textOrInspectorFocused) return false;
  if (!input.hasMeasureContext) return false;
  if (input.action === "deleteSelectedMeasure") {
    return input.activeMeasureEmpty === true;
  }
  return true;
}

export function shouldHandleFullScoreStructuralShortcut(
  input: Omit<ShouldRouteFullScoreStructuralShortcutInput, "action"> & {
    action: ScoreShortcutAction | null | undefined;
  }
): boolean {
  if (!input.action) return false;
  return shouldRouteFullScoreStructuralShortcut({
    ...input,
    action: input.action,
  });
}
