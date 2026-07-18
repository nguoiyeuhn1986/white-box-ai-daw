/**
 * Phase 3I.9 — Keyboard routing guards for Full Score score-event shortcuts.
 * Blocks input/textarea/select/contenteditable/annotation/palette focus.
 */

export type FullScoreScoreEventShortcutAction =
  | "setTimeSignature"
  | "setKeySignature"
  | "setTempoMark"
  | "addClefChange"
  | "addRehearsalMark"
  | "addNavigationMark"
  | "addScoreAnnotation";

export type ShouldRouteFullScoreScoreEventShortcutInput = {
  action: FullScoreScoreEventShortcutAction;
  layoutMode: "part" | "full" | string | undefined;
  scoreEditorFocused: boolean;
  textOrInspectorFocused: boolean;
  annotationTextFieldFocused?: boolean;
  commandPaletteInputFocused?: boolean;
  hasMeasureContext: boolean;
};

const ALLOWED: readonly FullScoreScoreEventShortcutAction[] = Object.freeze([
  "setTimeSignature",
  "setKeySignature",
  "setTempoMark",
  "addClefChange",
  "addRehearsalMark",
  "addNavigationMark",
  "addScoreAnnotation",
]);

export function isFullScoreScoreEventAllowedShortcut(
  action: string
): action is FullScoreScoreEventShortcutAction {
  return (ALLOWED as readonly string[]).includes(action);
}

export function shouldRouteFullScoreScoreEventShortcut(
  input: ShouldRouteFullScoreScoreEventShortcutInput
): boolean {
  if (!isFullScoreScoreEventAllowedShortcut(input.action)) return false;
  if (input.layoutMode !== "full") return false;
  if (!input.scoreEditorFocused) return false;
  if (input.textOrInspectorFocused) return false;
  if (input.annotationTextFieldFocused) return false;
  if (input.commandPaletteInputFocused) return false;
  if (!input.hasMeasureContext) return false;
  return true;
}

export function shouldHandleFullScoreScoreEventShortcut(
  input: Omit<ShouldRouteFullScoreScoreEventShortcutInput, "action"> & {
    action: string | null | undefined;
  }
): boolean {
  if (!input.action || !isFullScoreScoreEventAllowedShortcut(input.action)) {
    return false;
  }
  return shouldRouteFullScoreScoreEventShortcut({
    ...input,
    action: input.action,
  });
}

/** DOM focus guard used by keyboard hook / menu. */
export function isScoreEventTextEntryFocused(
  target: EventTarget | null
): boolean {
  if (!target || typeof target !== "object") return false;
  const el = target as {
    tagName?: string;
    isContentEditable?: boolean;
    closest?: (selector: string) => unknown;
  };
  const tag = el.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (el.isContentEditable) return true;
  if (typeof el.closest === "function") {
    if (el.closest("[data-annotation-text-field='true']")) return true;
    if (el.closest("[data-command-palette-input='true']")) return true;
    if (el.closest("[contenteditable='true']")) return true;
  }
  return false;
}
