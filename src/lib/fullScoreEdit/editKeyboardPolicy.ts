/**
 * Phase 3D.7 — Full Score edit keyboard allowlist (pure).
 *
 * Gates which score shortcuts may drive allowlisted Full Score mutations.
 * Does not execute edits; callers wire Delete/duration/voice/staff routes.
 */

import type { ScoreShortcutAction } from "@/lib/scoreEditorShortcuts";
import type { FullScoreUiInteractionMode } from "@/lib/fullScoreInput/inputMode";

/** Shortcuts that may mutate selected notes outside limited input mode. */
const EDIT_ALLOWED_SHORTCUTS = new Set<ScoreShortcutAction>([
  "delete",
  "duration",
  "assignSelectionToVoice1",
  "assignSelectionToVoice2",
  "assignSelectionToVoice3",
  "assignSelectionToVoice4",
  "moveSelectionToUpperStaff",
  "moveSelectionToLowerStaff",
  /** Grid nudge: ArrowLeft/Right with note selection (not caret navigation). */
  "caretLeft",
  "caretRight",
]);

export function isFullScoreEditAllowedShortcut(
  action: ScoreShortcutAction
): boolean {
  return EDIT_ALLOWED_SHORTCUTS.has(action);
}

export type ShouldHandleFullScoreEditShortcutInput = {
  layoutMode: "part" | "full" | string | undefined;
  scoreEditorFocused: boolean;
  textOrInspectorFocused: boolean;
  hasNoteSelection: boolean;
  /** When `"input"`, duration prefers session duration; other edit shortcuts stay selection-based. */
  inputMode: FullScoreUiInteractionMode;
};

/**
 * Surface/focus gate for Full Score selection edits.
 * Duration while `inputMode === "input"` is reserved for the input session path.
 */
export function shouldHandleFullScoreEditShortcut(
  input: ShouldHandleFullScoreEditShortcutInput
): boolean {
  if (input.layoutMode !== "full") return false;
  if (!input.scoreEditorFocused) return false;
  if (input.textOrInspectorFocused) return false;
  if (!input.hasNoteSelection) return false;
  return true;
}

/**
 * Whether a specific action should be routed to the edit path (not input/Part).
 * Duration is edit-only when not in limited input mode.
 */
export function shouldRouteFullScoreEditShortcut(input: {
  action: ScoreShortcutAction;
  layoutMode: "part" | "full" | string | undefined;
  scoreEditorFocused: boolean;
  textOrInspectorFocused: boolean;
  hasNoteSelection: boolean;
  inputMode: FullScoreUiInteractionMode;
}): boolean {
  if (!isFullScoreEditAllowedShortcut(input.action)) return false;
  if (
    !shouldHandleFullScoreEditShortcut({
      layoutMode: input.layoutMode,
      scoreEditorFocused: input.scoreEditorFocused,
      textOrInspectorFocused: input.textOrInspectorFocused,
      hasNoteSelection: input.hasNoteSelection,
      inputMode: input.inputMode,
    })
  ) {
    return false;
  }
  if (input.action === "duration" && input.inputMode === "input") {
    return false;
  }
  return true;
}
