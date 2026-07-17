/**
 * Phase 3G.6 — Full Score pedal / ottava / tremolo keyboard routing.
 */

export type ShouldRouteFullScorePedalOttavaTremoloShortcutInput = {
  layoutMode: "part" | "full" | string | undefined;
  scoreEditorFocused: boolean;
  textOrInspectorFocused?: boolean;
  pedalShortcutsEnabled?: boolean;
  ottavaShortcutsEnabled?: boolean;
  tremoloShortcutsEnabled?: boolean;
};

export function shouldRouteFullScorePedalOttavaTremoloShortcut(
  input: ShouldRouteFullScorePedalOttavaTremoloShortcutInput
): boolean {
  if (input.layoutMode !== "full") return false;
  if (!input.scoreEditorFocused) return false;
  if (input.textOrInspectorFocused) return false;
  return Boolean(
    input.pedalShortcutsEnabled ||
      input.ottavaShortcutsEnabled ||
      input.tremoloShortcutsEnabled
  );
}
