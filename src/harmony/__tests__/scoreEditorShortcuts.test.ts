import { describe, expect, it } from "vitest";
import {
  DURATION_KEY_MAP,
  matchScoreShortcut,
  toggleInsertMode,
} from "@/lib/scoreEditorShortcuts";

function keyEvent(init: {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
}): KeyboardEvent {
  return init as unknown as KeyboardEvent;
}

describe("scoreEditorShortcuts", () => {
  it("maps Esc to select mode globally", () => {
    expect(matchScoreShortcut(keyEvent({ key: "Escape" }), "noteInput")).toEqual({
      action: "selectMode",
    });
  });

  it("maps N to note input mode", () => {
    expect(matchScoreShortcut(keyEvent({ key: "n" }), "select")).toEqual({
      action: "noteInputMode",
    });
  });

  it("maps note-input-only shortcuts when active", () => {
    expect(matchScoreShortcut(keyEvent({ key: "r" }), "noteInput")).toEqual({
      action: "rest",
    });
    expect(matchScoreShortcut(keyEvent({ key: "r" }), "select")).toBeNull();
    expect(matchScoreShortcut(keyEvent({ key: "t" }), "noteInput")).toEqual({
      action: "tie",
    });
    expect(matchScoreShortcut(keyEvent({ key: "." }), "noteInput")).toEqual({
      action: "dot",
    });
  });

  it("maps duration keys 1-6 in note input mode", () => {
    expect(matchScoreShortcut(keyEvent({ key: "4" }), "noteInput")).toEqual({
      action: "duration",
      duration: "q",
    });
    expect(DURATION_KEY_MAP["6"]).toBe("w");
  });

  it("maps undo/redo with modifiers", () => {
    expect(
      matchScoreShortcut(
        keyEvent({ key: "z", ctrlKey: true }),
        "select"
      )
    ).toEqual({ action: "undo" });
    expect(
      matchScoreShortcut(
        keyEvent({ key: "z", ctrlKey: true, shiftKey: true }),
        "select"
      )
    ).toEqual({ action: "redo" });
  });

  it("toggles insert mode state", () => {
    expect(toggleInsertMode("select")).toBe("insert");
    expect(toggleInsertMode("insert")).toBe("select");
  });

  it("ignores note-input shortcuts in select mode", () => {
    expect(matchScoreShortcut(keyEvent({ key: "r" }), "select")).toBeNull();
    expect(matchScoreShortcut(keyEvent({ key: "t" }), "select")).toBeNull();
  });

  it("maps Alt+Arrow to paired-staff move actions", () => {
    expect(
      matchScoreShortcut(keyEvent({ key: "ArrowUp", altKey: true }), "select")
    ).toEqual({ action: "moveSelectionToUpperStaff" });
    expect(
      matchScoreShortcut(keyEvent({ key: "ArrowDown", altKey: true }), "noteInput")
    ).toEqual({ action: "moveSelectionToLowerStaff" });
    expect(
      matchScoreShortcut(keyEvent({ key: "ArrowUp", altKey: true, ctrlKey: true }), "select")
    ).toBeNull();
  });
});
