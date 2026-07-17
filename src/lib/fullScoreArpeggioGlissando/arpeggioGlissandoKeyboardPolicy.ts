/**
 * Phase 3G.7 — Full Score arpeggio / glissando keyboard routing.
 */

export type ShouldRouteFullScoreArpeggioGlissandoShortcutInput = {
  layoutMode: "part" | "full" | string | undefined;
  scoreEditorFocused: boolean;
  textOrInspectorFocused?: boolean;
  arpeggioShortcutsEnabled?: boolean;
  glissandoShortcutsEnabled?: boolean;
};

export function shouldRouteFullScoreArpeggioGlissandoShortcut(
  input: ShouldRouteFullScoreArpeggioGlissandoShortcutInput
): boolean {
  if (input.layoutMode !== "full") return false;
  if (!input.scoreEditorFocused) return false;
  if (input.textOrInspectorFocused) return false;
  return Boolean(
    input.arpeggioShortcutsEnabled || input.glissandoShortcutsEnabled
  );
}
