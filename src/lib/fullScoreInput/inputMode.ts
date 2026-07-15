/**
 * Phase 3C.6 — Full Score limited input-mode status and activation policy (pure).
 */

import type { FullScoreCaretState } from "@/lib/fullScoreInteraction/types";
import type { FullScoreEditSession } from "./types";

/** Accurate limited-capability label — never claims general Full Score editing. */
export const FULL_SCORE_LIMITED_INPUT_STATUS =
  "Full Score input mode — note/chord insertion only";

export const FULL_SCORE_NAVIGATION_STATUS_SUFFIX = "Full Score read-only";

export type FullScoreUiInteractionMode = "navigate" | "input";

/**
 * Input control is available only when a visible caret and an active session exist.
 */
export function canActivateFullScoreInputMode(input: {
  caret: FullScoreCaretState | null | undefined;
  session: FullScoreEditSession | null | undefined;
}): boolean {
  if (!input.caret || !input.caret.visible) return false;
  if (!input.session || !input.session.active) return false;
  return (
    String(input.session.instrumentId).length > 0 &&
    String(input.session.staffId).length > 0 &&
    String(input.session.measureId).length > 0 &&
    String(input.session.voiceId).length > 0
  );
}

export function formatFullScoreLimitedInputStatus(
  interactionMode: FullScoreUiInteractionMode
): string | null {
  if (interactionMode !== "input") return null;
  return FULL_SCORE_LIMITED_INPUT_STATUS;
}

/**
 * Escape precedence: exit input mode (and cancel chord preview) before
 * clearing broader selection/caret interaction state.
 */
export function resolveFullScoreEscapeAction(input: {
  interactionMode: FullScoreUiInteractionMode;
  chordPreviewCount: number;
}): "exitInputMode" | "clearInteraction" {
  if (input.interactionMode === "input" || input.chordPreviewCount > 0) {
    return "exitInputMode";
  }
  return "clearInteraction";
}

/** Typing targets and Inspector editors must block score note shortcuts. */
export function shouldBlockFullScoreInputShortcut(input: {
  fullScoreActive: boolean;
  interactionMode: FullScoreUiInteractionMode;
  scoreEditorFocused: boolean;
  sessionValid: boolean;
  textOrInspectorFocused: boolean;
}): boolean {
  if (!input.fullScoreActive) return true;
  if (input.interactionMode !== "input") return true;
  if (!input.scoreEditorFocused) return true;
  if (!input.sessionValid) return true;
  if (input.textOrInspectorFocused) return true;
  return false;
}
