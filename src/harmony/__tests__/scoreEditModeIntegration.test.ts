import { beforeEach, describe, expect, it } from "vitest";
import { useMusicStore } from "@/store/useMusicStore";

describe("score edit mode — note insertion guard", () => {
  beforeEach(() => {
    useMusicStore.setState({
      scoreEditMode: "select",
      notationTool: "select",
      activeTrack: "strings",
      activeInstrument: "violin1",
      tracks: {
        strings: [],
        woodwinds: [],
        brass: [],
        percussion: [],
      },
      historyPast: [],
      historyFuture: [],
    });
  });

  it("blocks addNotationAt in Select Mode", () => {
    useMusicStore.getState().addNotationAt(0, "G4", false, "treble", 0);
    expect(useMusicStore.getState().tracks.strings).toHaveLength(0);
  });

  it("allows addNotationAt in Note Input Mode", () => {
    useMusicStore.getState().setScoreEditMode("noteInput");
    useMusicStore.getState().addNotationAt(0, "G4", false, "treble", 0);
    expect(useMusicStore.getState().tracks.strings.length).toBeGreaterThan(0);
  });

  it("Esc path returns to Select Mode via setScoreEditMode", () => {
    useMusicStore.getState().setScoreEditMode("noteInput");
    expect(useMusicStore.getState().scoreEditMode).toBe("noteInput");
    useMusicStore.getState().setScoreEditMode("select");
    expect(useMusicStore.getState().scoreEditMode).toBe("select");
    expect(useMusicStore.getState().notationTool).toBe("select");
  });
});
