/**
 * Phase 7.9 — Export shortcut routing policy.
 */

export type ShouldRouteExportShortcutInput = {
  targetTagName?: string;
  targetIsContentEditable?: boolean;
  shortcutEditorActive?: boolean;
  codeEditorActive?: boolean;
  activeModalTextField?: boolean;
};

export function isExportShortcutTextEntryFocused(
  input: ShouldRouteExportShortcutInput
): boolean {
  if (input.shortcutEditorActive || input.codeEditorActive || input.activeModalTextField) {
    return true;
  }
  const tag = (input.targetTagName ?? "").toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (input.targetIsContentEditable) return true;
  return false;
}

export function shouldRouteExportShortcut(
  input: ShouldRouteExportShortcutInput
): boolean {
  return !isExportShortcutTextEntryFocused(input);
}

export const EXPORT_CENTER_SHORTCUT_KEYS = "ctrl+shift+e";
