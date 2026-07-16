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
  | "copy"
  | "cut"
  | "deleteRange"
  | "duplicateRange"
  | "transposeRangeUp"
  | "transposeRangeDown"
  | "insertMeasureAfter"
  | "deleteSelectedMeasure"
  | "moveSelectionToUpperStaff"
  | "moveSelectionToLowerStaff"
  | "placeSelectionOnUpperStaff"
  | "placeSelectionOnLowerStaff"
  | "returnSelectionToHomeStaff"
  | "assignSelectionToVoice1"
  | "assignSelectionToVoice2"
  | "assignSelectionToVoice3"
  | "assignSelectionToVoice4"
  | "createCrossStaffBeam"
  | "removeCrossStaffBeam"
  | "createTie"
  | "removeTie"
  | "createSlur"
  | "removeSlur"
  | "createTriplet"
  | "removeTuplet"
  | "beamJoin"
  | "beamBreak";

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

  // Voice assignment: Ctrl/Cmd + Alt + 1–4 — matched here only; caller enforces
  // Current Part + focus + selection before executing.
  // Explicit cross-staff beams: Ctrl/Cmd+Alt+B / Ctrl/Cmd+Shift+Alt+B.
  if ((event.ctrlKey || event.metaKey) && event.altKey) {
    if (key === "Backspace") {
      return { action: "deleteSelectedMeasure" };
    }
    const digit =
      event.code === "Digit1"
        ? 1
        : event.code === "Digit2"
          ? 2
          : event.code === "Digit3"
            ? 3
            : event.code === "Digit4"
              ? 4
              : null;
    if (digit === 1) return { action: "assignSelectionToVoice1" };
    if (digit === 2) return { action: "assignSelectionToVoice2" };
    if (digit === 3) return { action: "assignSelectionToVoice3" };
    if (digit === 4) return { action: "assignSelectionToVoice4" };
    if (lower === "b") {
      return {
        action: event.shiftKey
          ? "removeCrossStaffBeam"
          : "createCrossStaffBeam",
      };
    }
    if (lower === "t") {
      return {
        action: event.shiftKey ? "removeTie" : "createTie",
      };
    }
    if (lower === "s") {
      return {
        action: event.shiftKey ? "removeSlur" : "createSlur",
      };
    }
    if (lower === "u") {
      return {
        action: event.shiftKey ? "removeTuplet" : "createTriplet",
      };
    }
    if (lower === "j") {
      return {
        action: event.shiftKey ? "beamBreak" : "beamJoin",
      };
    }
    return null;
  }

  // Cross-staff display placement: Shift + Alt/Option + Up/Down/0
  // Piano/Harp Current Part only — caller enforces gating.
  if (event.shiftKey && event.altKey && !event.ctrlKey && !event.metaKey) {
    if (key === "ArrowUp") return { action: "placeSelectionOnUpperStaff" };
    if (key === "ArrowDown") return { action: "placeSelectionOnLowerStaff" };
    if (key === "0" || event.code === "Digit0") {
      return { action: "returnSelectionToHomeStaff" };
    }
    return null;
  }

  // Paired-staff ownership move: Alt/Option + Arrow (no Shift)
  if (event.altKey && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
    if (key === "ArrowUp") return { action: "moveSelectionToUpperStaff" };
    if (key === "ArrowDown") return { action: "moveSelectionToLowerStaff" };
    return null;
  }

  if (event.ctrlKey || event.metaKey) {
    if (event.shiftKey && key === "Enter") {
      return { action: "insertMeasureAfter" };
    }
    if (lower === "c") return { action: "copy" };
    if (lower === "x") return { action: "cut" };
    if (lower === "v") return { action: "paste" };
    if (lower === "d") return { action: "duplicateRange" };
    if (event.shiftKey && key === "ArrowUp") {
      return { action: "transposeRangeUp" };
    }
    if (event.shiftKey && key === "ArrowDown") {
      return { action: "transposeRangeDown" };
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
    if ((key === "Delete" || key === "Backspace") && event.shiftKey) {
      return { action: "deleteRange" };
    }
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
