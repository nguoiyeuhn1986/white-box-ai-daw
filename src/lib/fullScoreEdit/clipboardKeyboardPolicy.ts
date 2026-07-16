/**
 * Phase 3E.9 — Full Score clipboard/range keyboard allowlist (pure).
 */

import type { ScoreShortcutAction } from "@/lib/scoreEditorShortcuts";
import type { FullScoreUiInteractionMode } from "@/lib/fullScoreInput/inputMode";

const CLIPBOARD_ALLOWED_SHORTCUTS = new Set<ScoreShortcutAction>([
  "copy",
  "cut",
  "paste",
  "deleteRange",
  "duplicateRange",
  "transposeRangeUp",
  "transposeRangeDown",
]);

export function isFullScoreClipboardAllowedShortcut(
  action: ScoreShortcutAction
): boolean {
  return CLIPBOARD_ALLOWED_SHORTCUTS.has(action);
}

export type ShouldHandleFullScoreClipboardShortcutInput = {
  layoutMode: "part" | "full" | string | undefined;
  scoreEditorFocused: boolean;
  textOrInspectorFocused: boolean;
  inputMode: FullScoreUiInteractionMode;
};

/**
 * Surface/focus gate for clipboard shortcuts.
 * Blocks when focus is in input/textarea/contenteditable (via textOrInspectorFocused).
 */
export function shouldHandleFullScoreClipboardShortcut(
  input: ShouldHandleFullScoreClipboardShortcutInput
): boolean {
  if (input.layoutMode !== "full") return false;
  if (!input.scoreEditorFocused) return false;
  if (input.textOrInspectorFocused) return false;
  return true;
}

export function shouldRouteFullScoreClipboardShortcut(input: {
  action: ScoreShortcutAction;
  layoutMode: "part" | "full" | string | undefined;
  scoreEditorFocused: boolean;
  textOrInspectorFocused: boolean;
  hasNoteSelection: boolean;
  hasClipboardFragment: boolean;
  inputMode: FullScoreUiInteractionMode;
}): boolean {
  if (!isFullScoreClipboardAllowedShortcut(input.action)) return false;
  if (
    !shouldHandleFullScoreClipboardShortcut({
      layoutMode: input.layoutMode,
      scoreEditorFocused: input.scoreEditorFocused,
      textOrInspectorFocused: input.textOrInspectorFocused,
      inputMode: input.inputMode,
    })
  ) {
    return false;
  }

  if (input.action === "paste") {
    return input.hasClipboardFragment;
  }
  if (
    input.action === "copy" ||
    input.action === "cut" ||
    input.action === "deleteRange" ||
    input.action === "duplicateRange" ||
    input.action === "transposeRangeUp" ||
    input.action === "transposeRangeDown"
  ) {
    return input.hasNoteSelection;
  }
  return false;
}
