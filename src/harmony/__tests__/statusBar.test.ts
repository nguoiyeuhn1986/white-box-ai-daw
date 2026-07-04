import { describe, expect, it } from "vitest";
import { emptyTracks } from "@/types/music";
import {
  buildStatusBarSnapshot,
  formatCursorPosition,
  snapGridLabel,
} from "@/lib/statusBar";

describe("statusBar", () => {
  it("formats cursor with measure and beat", () => {
    expect(formatCursorPosition(4, 0, 4, false)).toBe("m5 · 1/4");
    expect(formatCursorPosition(null, 5, 4, true)).toBe("m2 · 2/4");
  });

  it("formats snap grid labels", () => {
    expect(snapGridLabel(0.125)).toBe("1/8");
    expect(snapGridLabel(0.25)).toBe("1/4");
  });

  it("builds status snapshot with selection and edit mode", () => {
    const snap = buildStatusBarSnapshot({
      activeMeasure: 2,
      playbackPosition: 0,
      timeSignature: "4/4",
      isPlaying: false,
      activeInstrument: "violin1",
      activeTrack: "strings",
      selectedNoteIds: [],
      tracks: emptyTracks(),
      notationSnapGrid: 0.125,
      notationZoom: 1.25,
      scoreEditMode: "noteInput",
      isGenerating: false,
      aiPipelineRunningStage: null,
    });
    expect(snap.cursor).toBe("m3 · 1/4");
    expect(snap.measure).toBe("m3");
    expect(snap.beat).toBe("1/4");
    expect(snap.track).toBe("Strings");
    expect(snap.voice).toBe("Violin I");
    expect(snap.selection).toBe("Violin I");
    expect(snap.editMode).toBe("NOTE INPUT");
    expect(snap.snap).toBe("1/8");
    expect(snap.zoom).toBe("125%");
    expect(snap.playback).toBe("Stopped");
    expect(snap.aiStatus).toBe("Ready");
    expect(snap.cpuPercent).toBeNull();
    expect(snap.memoryAvailable).toBe(false);
  });
});
