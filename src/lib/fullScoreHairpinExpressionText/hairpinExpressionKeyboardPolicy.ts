/**
 * Phase 3G.5 — Full Score hairpin / expression-text keyboard routing.
 */

export type ShouldRouteFullScoreHairpinExpressionShortcutInput = {
  layoutMode: "part" | "full" | string | undefined;
  scoreEditorFocused: boolean;
  textOrInspectorFocused?: boolean;
  inputMode?: string;
  hairpinShortcutsEnabled?: boolean;
  expressionTextShortcutsEnabled?: boolean;
};

export function shouldRouteFullScoreHairpinExpressionShortcut(
  input: ShouldRouteFullScoreHairpinExpressionShortcutInput
): boolean {
  if (input.layoutMode !== "full") return false;
  if (!input.scoreEditorFocused) return false;
  if (input.textOrInspectorFocused) return false;
  return Boolean(
    input.hairpinShortcutsEnabled || input.expressionTextShortcutsEnabled
  );
}
