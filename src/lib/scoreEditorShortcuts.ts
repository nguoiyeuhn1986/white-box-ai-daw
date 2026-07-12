import type { NotationDuration } from "@/types/music";
import type { ScoreEditMode } from "@/types/scoreEditMode";

export const DURATION_KEY_MAP: Record<string, NotationDuration> = {
  "1": "32",
  "2": "16",
  "3": "8",
  "4": "q",
  "5": "h",
  "6": "w",
};

export type ScoreShortcutAction =
  | "selectMode"
  | "noteInputMode"
  | "insertMode"
  | "repitchMode"
  | "chordInputMode"
  | "rest"
  | "tie"
  | "dot"
  | "delete"
  | "undo"
  | "redo"
  | "caretLeft"
  | "caretRight"
  | "caretUp"
  | "caretDown"
  | "extendLeft"
  | "extendRight"
  | "extendUp"
  | "extendDown"
  | "duration"
  | "insertAtCaret"
  | "paste"
  | "moveSelectionToUpperStaff"
  | "moveSelectionToLowerStaff";

export interface ScoreShortcutMatch {
  action: ScoreShortcutAction;
  duration?: NotationDuration;
}

export function matchScoreShortcut(
  event: KeyboardEvent,
  mode: ScoreEditMode
): ScoreShortcutMatch | null {
  const key = event.key;
  const lower = key.toLowerCase();

  if (key === "Escape") return { action: "selectMode" };

  if ((event.ctrlKey || event.metaKey) && lower === "z" && event.shiftKey) {
    return { action: "redo" };
  }
  if ((event.ctrlKey || event.metaKey) && lower === "z") {
    return { action: "undo" };
  }

  // Paired-staff move: Alt/Option + Arrow — only matched here; caller must
  // enforce Current Part + focus + selection before executing.
  if (event.altKey && !event.ctrlKey && !event.metaKey) {
    if (key === "ArrowUp") return { action: "moveSelectionToUpperStaff" };
    if (key === "ArrowDown") return { action: "moveSelectionToLowerStaff" };
    return null;
  }

  if (event.ctrlKey || event.metaKey) {
    if (lower === "v" && mode === "noteInput") {
      return { action: "paste" };
    }
    return null;
  }

  if (lower === "n") return { action: "noteInputMode" };
  if (lower === "i") return { action: "insertMode" };

  if (mode === "noteInput") {
    if (lower === "r") return { action: "rest" };
    if (lower === "t") return { action: "tie" };
    if (key === ".") return { action: "dot" };
    if (key === "Enter") return { action: "insertAtCaret" };

    const duration = DURATION_KEY_MAP[key];
    if (duration) return { action: "duration", duration };

    if (key === "ArrowLeft") {
      return event.shiftKey ? { action: "extendLeft" } : { action: "caretLeft" };
    }
    if (key === "ArrowRight") {
      return event.shiftKey ? { action: "extendRight" } : { action: "caretRight" };
    }
    if (key === "ArrowUp") {
      return event.shiftKey ? { action: "extendUp" } : { action: "caretUp" };
    }
    if (key === "ArrowDown") {
      return event.shiftKey ? { action: "extendDown" } : { action: "caretDown" };
    }
  }

  if (mode === "select" || mode === "insert" || mode === "repitch" || mode === "chordInput") {
    if (key === "Delete" || key === "Backspace") return { action: "delete" };

    if (key === "ArrowLeft") {
      return event.shiftKey ? { action: "extendLeft" } : { action: "caretLeft" };
    }
    if (key === "ArrowRight") {
      return event.shiftKey ? { action: "extendRight" } : { action: "caretRight" };
    }
  }

  return null;
}

export function toggleInsertMode(current: ScoreEditMode): ScoreEditMode {
  return current === "insert" ? "select" : "insert";
}
