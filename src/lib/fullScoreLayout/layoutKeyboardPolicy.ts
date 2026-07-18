/**
 * Phase 3J.9 — Layout shortcut routing guards (no text-field capture).
 */

export type FullScoreLayoutShortcutAction =
  | "addSystemBreak"
  | "addPageBreak"
  | "pageSetup";

export type ShouldRouteFullScoreLayoutShortcutInput = {
  layoutMode: "part" | "full" | string | undefined;
  scoreEditorFocused: boolean;
  textOrInspectorFocused?: boolean;
  commandPaletteInputFocused?: boolean;
  targetTagName?: string;
  targetIsContentEditable?: boolean;
};

const ALLOWED: ReadonlySet<FullScoreLayoutShortcutAction> = new Set([
  "addSystemBreak",
  "addPageBreak",
  "pageSetup",
]);

export function isLayoutTextEntryFocused(input: {
  textOrInspectorFocused?: boolean;
  commandPaletteInputFocused?: boolean;
  targetTagName?: string;
  targetIsContentEditable?: boolean;
}): boolean {
  if (input.textOrInspectorFocused || input.commandPaletteInputFocused) {
    return true;
  }
  const tag = (input.targetTagName ?? "").toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (input.targetIsContentEditable) return true;
  return false;
}

export function isFullScoreLayoutAllowedShortcut(
  action: string
): action is FullScoreLayoutShortcutAction {
  return ALLOWED.has(action as FullScoreLayoutShortcutAction);
}

export function shouldRouteFullScoreLayoutShortcut(
  input: ShouldRouteFullScoreLayoutShortcutInput
): boolean {
  if (input.layoutMode !== "full" && input.layoutMode !== "part") return false;
  if (!input.scoreEditorFocused) return false;
  if (isLayoutTextEntryFocused(input)) return false;
  return true;
}

export function shouldHandleFullScoreLayoutShortcut(input: {
  action: string;
} & ShouldRouteFullScoreLayoutShortcutInput): boolean {
  if (!isFullScoreLayoutAllowedShortcut(input.action)) return false;
  return shouldRouteFullScoreLayoutShortcut(input);
}
