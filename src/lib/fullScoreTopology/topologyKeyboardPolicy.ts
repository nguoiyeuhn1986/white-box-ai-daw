/**
 * Phase 3H.9 — Keyboard routing guards for Full Score topology shortcuts.
 * Blocks when typing / Inspector text / wrong layout / unfocused.
 */

export type FullScoreTopologyShortcutAction =
  | "toggleInstrumentVisibility"
  | "addInstrument"
  | "removeInstrument";

export type ShouldRouteFullScoreTopologyShortcutInput = {
  action: FullScoreTopologyShortcutAction;
  layoutMode: "part" | "full" | string | undefined;
  scoreEditorFocused: boolean;
  textOrInspectorFocused: boolean;
  hasInstrumentContext: boolean;
  /** Remove only routes when empty unless explicitly confirmed elsewhere. */
  activeInstrumentEmpty?: boolean;
};

export function isFullScoreTopologyAllowedShortcut(
  action: string
): action is FullScoreTopologyShortcutAction {
  return (
    action === "toggleInstrumentVisibility" ||
    action === "addInstrument" ||
    action === "removeInstrument"
  );
}

export function shouldRouteFullScoreTopologyShortcut(
  input: ShouldRouteFullScoreTopologyShortcutInput
): boolean {
  if (!isFullScoreTopologyAllowedShortcut(input.action)) return false;
  if (input.layoutMode !== "full") return false;
  if (!input.scoreEditorFocused) return false;
  if (input.textOrInspectorFocused) return false;
  if (!input.hasInstrumentContext) return false;
  if (input.action === "removeInstrument") {
    return input.activeInstrumentEmpty === true;
  }
  return true;
}

export function shouldHandleFullScoreTopologyShortcut(
  input: Omit<ShouldRouteFullScoreTopologyShortcutInput, "action"> & {
    action: string | null | undefined;
  }
): boolean {
  if (!input.action || !isFullScoreTopologyAllowedShortcut(input.action)) {
    return false;
  }
  return shouldRouteFullScoreTopologyShortcut({
    ...input,
    action: input.action,
  });
}
