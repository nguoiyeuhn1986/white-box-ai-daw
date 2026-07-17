/**
 * Phase 3G.2 — Full Score tie/slur keyboard allowlist.
 */

import type { ScoreShortcutAction } from "@/lib/scoreEditorShortcuts";
import type { FullScoreUiInteractionMode } from "@/lib/fullScoreInput/inputMode";

const RELATION_ALLOWED_SHORTCUTS = new Set<ScoreShortcutAction>([
  "createTie",
  "removeTie",
  "createSlur",
  "removeSlur",
]);

export function isFullScoreRelationAllowedShortcut(
  action: ScoreShortcutAction
): boolean {
  return RELATION_ALLOWED_SHORTCUTS.has(action);
}

export type ShouldRouteFullScoreRelationShortcutInput = {
  action: ScoreShortcutAction;
  layoutMode: "part" | "full" | string | undefined;
  scoreEditorFocused: boolean;
  textOrInspectorFocused: boolean;
  hasNoteOrRelationSelection: boolean;
  inputMode: FullScoreUiInteractionMode;
  tieShortcutsEnabled: boolean;
  slurShortcutsEnabled: boolean;
};

export function shouldRouteFullScoreRelationShortcut(
  input: ShouldRouteFullScoreRelationShortcutInput
): boolean {
  if (!isFullScoreRelationAllowedShortcut(input.action)) return false;
  if (input.layoutMode !== "full") return false;
  if (!input.scoreEditorFocused) return false;
  if (input.textOrInspectorFocused) return false;
  if (input.inputMode === "input") return false;
  if (!input.hasNoteOrRelationSelection) return false;
  if (
    (input.action === "createTie" || input.action === "removeTie") &&
    !input.tieShortcutsEnabled
  ) {
    return false;
  }
  if (
    (input.action === "createSlur" || input.action === "removeSlur") &&
    !input.slurShortcutsEnabled
  ) {
    return false;
  }
  return true;
}
