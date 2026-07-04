let scoreEditorFocused = false;

export function setScoreEditorFocused(focused: boolean): void {
  scoreEditorFocused = focused;
}

export function isScoreEditorFocused(): boolean {
  return scoreEditorFocused;
}

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT" ||
    target.isContentEditable
  );
}

/** Score editor shortcuts take priority over workspace panel keys when focused. */
export function shouldHandleScoreEditorShortcut(event: KeyboardEvent): boolean {
  if (isTypingTarget(event.target)) return false;
  if (event.key === "Escape") return true;
  if (isScoreEditorFocused()) return true;
  return false;
}
