import { describe, expect, it } from "vitest";
import {
  allowsNoteEntry,
  allowsRestEntry,
  isSelectLikeMode,
  syncNotationToolForMode,
} from "@/lib/scoreEditMode";
import { SCORE_EDIT_MODE_LABELS } from "@/types/scoreEditMode";

describe("scoreEditMode", () => {
  it("defaults to select-like blocking of note entry", () => {
    expect(allowsNoteEntry("select")).toBe(false);
    expect(allowsNoteEntry("insert")).toBe(false);
    expect(allowsNoteEntry("repitch")).toBe(false);
    expect(allowsNoteEntry("chordInput")).toBe(false);
  });

  it("allows note and rest entry only in noteInput mode", () => {
    expect(allowsNoteEntry("noteInput")).toBe(true);
    expect(allowsRestEntry("noteInput")).toBe(true);
    expect(allowsRestEntry("select")).toBe(false);
  });

  it("maps edit modes to notation tools", () => {
    expect(syncNotationToolForMode("select")).toBe("select");
    expect(syncNotationToolForMode("noteInput")).toBe("pen");
    expect(syncNotationToolForMode("insert")).toBe("select");
  });

  it("labels all modes for the score header", () => {
    expect(SCORE_EDIT_MODE_LABELS.select).toBe("SELECT");
    expect(SCORE_EDIT_MODE_LABELS.noteInput).toBe("NOTE INPUT");
    expect(SCORE_EDIT_MODE_LABELS.insert).toBe("INSERT");
    expect(isSelectLikeMode("insert")).toBe(true);
  });
});
