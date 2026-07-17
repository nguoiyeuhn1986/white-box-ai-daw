/**
 * Phase 3G.3 — Full Score tuplet/beam keyboard allowlist.
 */

import type { ScoreShortcutAction } from "@/lib/scoreEditorShortcuts";
import type { FullScoreUiInteractionMode } from "@/lib/fullScoreInput/inputMode";

const TUPLET_BEAM_ALLOWED_SHORTCUTS = new Set<ScoreShortcutAction>([
  "createTriplet",
  "removeTuplet",
  "beamJoin",
  "beamBreak",
  "createCrossStaffBeam",
  "removeCrossStaffBeam",
]);

export function isFullScoreTupletBeamAllowedShortcut(
  action: ScoreShortcutAction
): boolean {
  return TUPLET_BEAM_ALLOWED_SHORTCUTS.has(action);
}

export type ShouldRouteFullScoreTupletBeamShortcutInput = {
  action: ScoreShortcutAction;
  layoutMode: "part" | "full" | string | undefined;
  scoreEditorFocused: boolean;
  textOrInspectorFocused: boolean;
  hasNoteOrRelationSelection: boolean;
  inputMode: FullScoreUiInteractionMode;
  tupletShortcutsEnabled: boolean;
  beamShortcutsEnabled: boolean;
  crossStaffBeamShortcutsEnabled: boolean;
};

export function shouldRouteFullScoreTupletBeamShortcut(
  input: ShouldRouteFullScoreTupletBeamShortcutInput
): boolean {
  if (!isFullScoreTupletBeamAllowedShortcut(input.action)) return false;
  if (input.layoutMode !== "full") return false;
  if (!input.scoreEditorFocused) return false;
  if (input.textOrInspectorFocused) return false;
  if (input.inputMode === "input") return false;
  if (!input.hasNoteOrRelationSelection) return false;
  if (
    (input.action === "createTriplet" || input.action === "removeTuplet") &&
    !input.tupletShortcutsEnabled
  ) {
    return false;
  }
  if (
    (input.action === "beamJoin" || input.action === "beamBreak") &&
    !input.beamShortcutsEnabled
  ) {
    return false;
  }
  if (
    (input.action === "createCrossStaffBeam" ||
      input.action === "removeCrossStaffBeam") &&
    !input.crossStaffBeamShortcutsEnabled
  ) {
    return false;
  }
  return true;
}
