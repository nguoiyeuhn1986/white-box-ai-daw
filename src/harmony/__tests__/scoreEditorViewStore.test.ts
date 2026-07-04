import { describe, expect, it, beforeEach } from "vitest";
import {
  getScoreEditorViewSnapshot,
  resetScoreEditorViewForTests,
  setHarmonyDisplayMode,
  setHarmonyLaneExpanded,
  setScoreLayoutMode,
  setScorePitchMode,
  setScoreScrollMode,
} from "@/lib/scoreEditorViewStore";

describe("scoreEditorViewStore", () => {
  beforeEach(() => {
    resetScoreEditorViewForTests();
  });

  it("defaults to full score, continuous view, concert pitch", () => {
    const snap = getScoreEditorViewSnapshot();
    expect(snap.layoutMode).toBe("full");
    expect(snap.scrollMode).toBe("continuous");
    expect(snap.pitchMode).toBe("concert");
  });

  it("updates layout mode to current part", () => {
    setScoreLayoutMode("part");
    expect(getScoreEditorViewSnapshot().layoutMode).toBe("part");
  });

  it("updates scroll and pitch modes independently", () => {
    setScoreScrollMode("page");
    setScorePitchMode("transposed");
    const snap = getScoreEditorViewSnapshot();
    expect(snap.scrollMode).toBe("page");
    expect(snap.pitchMode).toBe("transposed");
  });

  it("updates harmony lane display and collapse settings", () => {
    setHarmonyDisplayMode("jazz");
    setHarmonyLaneExpanded(false);
    const snap = getScoreEditorViewSnapshot();
    expect(snap.harmonyDisplayMode).toBe("jazz");
    expect(snap.harmonyLaneExpanded).toBe(false);
  });
});
