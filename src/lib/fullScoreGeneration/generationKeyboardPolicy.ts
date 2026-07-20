/**
 * Phase 5.10 — Keyboard routing for Full Score generation shortcuts.
 * Blocks on Part layout, text/inspector/palette focus, and unfocused editor.
 */

export type FullScoreGenerationShortcutAction =
  | "generateProposal"
  | "cancelPreview"
  | "applyApproved";

export type ShouldRouteFullScoreGenerationShortcutInput = {
  action: FullScoreGenerationShortcutAction | string;
  layoutMode: "part" | "full" | string | undefined;
  scoreEditorFocused: boolean;
  textOrInspectorFocused?: boolean;
  commandPaletteInputFocused?: boolean;
  incompatibleModalOwnsSelection?: boolean;
  targetTagName?: string;
  targetIsContentEditable?: boolean;
};

const ALLOWED: ReadonlySet<FullScoreGenerationShortcutAction> = new Set([
  "generateProposal",
  "cancelPreview",
  "applyApproved",
]);

export function isGenerationTextEntryFocused(input: {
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

export function isFullScoreGenerationAllowedShortcut(
  action: string
): action is FullScoreGenerationShortcutAction {
  return ALLOWED.has(action as FullScoreGenerationShortcutAction);
}

/**
 * Returns false on Current Part, when focus guards trip, or for unknown actions.
 */
export function shouldRouteFullScoreGenerationShortcut(
  input: ShouldRouteFullScoreGenerationShortcutInput
): boolean {
  if (!isFullScoreGenerationAllowedShortcut(input.action)) return false;
  if (input.layoutMode !== "full") return false;
  if (!input.scoreEditorFocused) return false;
  if (isGenerationTextEntryFocused(input)) return false;
  if (input.incompatibleModalOwnsSelection) return false;
  return true;
}

export function shouldHandleFullScoreGenerationShortcut(
  input: Omit<ShouldRouteFullScoreGenerationShortcutInput, "action"> & {
    action: string | null | undefined;
  }
): boolean {
  if (!input.action) return false;
  return shouldRouteFullScoreGenerationShortcut({
    ...input,
    action: input.action,
  });
}
