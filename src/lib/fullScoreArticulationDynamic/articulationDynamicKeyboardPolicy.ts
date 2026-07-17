/**
 * Phase 3G.4 — Full Score articulation/dynamic keyboard policy.
 *
 * No dedicated score shortcuts for expressive marks in this segment;
 * text/inspector focus guard is enforced via command policy.
 */

import type { FullScoreUiInteractionMode } from "@/lib/fullScoreInput/inputMode";

export type ShouldRouteFullScoreArticulationDynamicShortcutInput = {
  layoutMode: "part" | "full" | string | undefined;
  scoreEditorFocused: boolean;
  textOrInspectorFocused: boolean;
  inputMode: FullScoreUiInteractionMode;
  articulationShortcutsEnabled: boolean;
  dynamicShortcutsEnabled: boolean;
};

/** Reserved for future expressive shortcuts — always false in 3G.4. */
export function shouldRouteFullScoreArticulationDynamicShortcut(
  input: ShouldRouteFullScoreArticulationDynamicShortcutInput
): boolean {
  void input;
  return false;
}
