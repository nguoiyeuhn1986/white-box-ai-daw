import { describe, expect, it } from "vitest";
import { createDefaultProjectTree } from "@/types/projectExplorer";
import { createNote, emptyTracks } from "@/types/music";
import { buildCompositionInspector, buildInspectorActionCapabilities } from "@/lib/compositionInspector";

const baseInput = {
  projectTree: createDefaultProjectTree(),
  tracks: {
    ...emptyTracks(),
    strings: Array.from({ length: 16 }, (_, i) =>
      createNote({
        pitch: "C4",
        duration: 1,
        velocity: 80,
        time: i,
        instrument: "violin",
      })
    ),
  },
  selectedProjectNodeId: "theme-b" as string | null,
  selectedNoteIds: [] as string[],
  activeTrack: "strings" as const,
  activeMeasure: null as number | null,
  globalSettings: {
    tempo: 120,
    key: "C",
    density: 80,
    year: 2024,
    style: "symphonic",
  },
  measureChords: { 12: "C", 13: "F", 14: "G", 15: "C" },
  timeSignature: "4/4",
  aiPrompt: "symphony",
  leitmotif: "C–E–G",
  step: "HARMONY" as const,
  themeLibrary: [],
  tempoWord: "Allegro" as const,
  validationIssues: [],
};

describe("compositionInspector", () => {
  it("shows theme details when Theme B is selected", () => {
    const snap = buildCompositionInspector(baseInput);
    expect(snap.title).toBe("Theme B");
    expect(snap.contextKind).toBe("theme");
    expect(snap.fields.find((f) => f.label === "Theme Type")?.value).toBeTruthy();
    expect(snap.fields.find((f) => f.label === "Development Map")).toBeTruthy();
  });

  it("detects PAC cadence at theme end", () => {
    const snap = buildCompositionInspector(baseInput);
    expect(snap.fields.find((f) => f.label === "Cadence")?.value).toBe("PAC");
  });

  it("shows note fields when a note is selected", () => {
    const note = baseInput.tracks.strings[0]!;
    const snap = buildCompositionInspector({
      ...baseInput,
      selectedNoteIds: [note.id],
    });
    expect(snap.contextKind).toBe("note");
    expect(snap.fields.find((f) => f.label === "Pitch")?.value).toBe("C4");
    expect(snap.fields.find((f) => f.label === "Octave")?.value).toBe("4");
    expect(snap.fields.find((f) => f.label === "Playback Velocity")?.value).toBe("80");
    expect(snap.selection.type).toBe("note");
  });

  it("shows chord analysis when a measure with a chord is active", () => {
    const snap = buildCompositionInspector({
      ...baseInput,
      selectedProjectNodeId: null,
      activeMeasure: 14,
    });
    expect(snap.contextKind).toBe("chord");
    expect(snap.fields.find((f) => f.label === "Roman Numeral")?.value).toBe("V");
    expect(snap.fields.find((f) => f.label === "Harmonic Function")?.value).toBe("D");
    expect(snap.fields.find((f) => f.label === "Parallel Motion")).toBeTruthy();
  });

  it("shows measure context when a measure without chord is active", () => {
    const snap = buildCompositionInspector({
      ...baseInput,
      selectedProjectNodeId: null,
      activeMeasure: 4,
      measureChords: {},
    });
    expect(snap.contextKind).toBe("measure");
    expect(snap.fields.find((f) => f.label === "Effective Tempo")).toBeTruthy();
    expect(snap.fields.find((f) => f.label === "AI Validation Summary")).toBeTruthy();
  });

  it("shows phrase fields for phrase nodes", () => {
    const snap = buildCompositionInspector({
      ...baseInput,
      selectedProjectNodeId: "phrase-a1",
    });
    expect(snap.contextKind).toBe("phrase");
    expect(snap.fields.find((f) => f.label === "Motif Source")?.value).toBe("C–E–G");
    expect(snap.fields.find((f) => f.label === "Length")).toBeTruthy();
  });

  it("shows movement tempo and key maps", () => {
    const snap = buildCompositionInspector({
      ...baseInput,
      selectedProjectNodeId: "mov-1",
    });
    expect(snap.contextKind).toBe("movement");
    expect(snap.fields.find((f) => f.label === "Tempo Map")?.value).toContain(
      "120"
    );
    expect(snap.fields.find((f) => f.label === "Key Map")?.value).toContain(
      "C major"
    );
    expect(snap.fields.find((f) => f.label === "Composition Progress")).toBeTruthy();
  });

  it("includes extended note and chord inspector fields", () => {
    const note = baseInput.tracks.strings[0]!;
    const noteSnap = buildCompositionInspector({
      ...baseInput,
      selectedNoteIds: [note.id],
    });
    expect(noteSnap.fields.find((f) => f.label === "MIDI Playback")).toBeTruthy();
    expect(noteSnap.aiSuggestions.length).toBeGreaterThan(0);

    const chordSnap = buildCompositionInspector({
      ...baseInput,
      selectedProjectNodeId: null,
      activeMeasure: 14,
    });
    expect(chordSnap.fields.find((f) => f.label === "Extensions")).toBeTruthy();
    expect(chordSnap.fields.find((f) => f.label === "Voice-leading Score")).toBeTruthy();
    expect(chordSnap.fields.find((f) => f.label === "Expected Resolution")).toBeTruthy();
  });

  it("updates inspector capabilities when selection changes", () => {
    const note = baseInput.tracks.strings[0]!;
    const noteActions = buildInspectorActionCapabilities("note", {
      historyPastLength: 1,
      editableFieldCount: 3,
    });
    expect(noteActions.edit.enabled).toBe(true);
    expect(noteActions.undo.enabled).toBe(true);

    const noneActions = buildInspectorActionCapabilities("none", {
      historyPastLength: 0,
      editableFieldCount: 0,
    });
    expect(noneActions.edit.enabled).toBe(false);
    expect(noneActions.explain.enabled).toBe(false);
    expect(noneActions.edit.reason).toContain("editable");

    const noteSnap = buildCompositionInspector({
      ...baseInput,
      selectedNoteIds: [note.id],
    });
    const measureSnap = buildCompositionInspector({
      ...baseInput,
      selectedProjectNodeId: null,
      selectedNoteIds: [],
      activeMeasure: 4,
      measureChords: {},
    });
    expect(noteSnap.contextKind).toBe("note");
    expect(measureSnap.contextKind).toBe("measure");
    expect(noteSnap.selection.type).not.toBe(measureSnap.selection.type);
  });
});
