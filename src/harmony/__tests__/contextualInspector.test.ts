import { describe, expect, it } from "vitest";
import { createDefaultProjectTree } from "@/types/projectExplorer";
import { createNote, emptyTracks } from "@/types/music";
import {
  deriveScoreSelection,
  selectionTypeToContextKind,
  parseMeasureId,
} from "@/lib/scoreSelection";
import { mapSelectionToInspectorContext } from "@/lib/inspectorSelectionMapping";
import { findProjectNode } from "@/lib/projectExplorerTree";

const tree = createDefaultProjectTree();

const baseTracks = {
  ...emptyTracks(),
  strings: [
    createNote({
      pitch: "C4",
      duration: 1,
      velocity: 80,
      time: 12,
      instrument: "violin",
    }),
    createNote({
      pitch: "D4",
      duration: 1,
      velocity: 0,
      time: 13,
      instrument: "violin",
    }),
  ],
};

describe("scoreSelection", () => {
  it("maps single note selection to note type", () => {
    const note = baseTracks.strings[0]!;
    const selection = deriveScoreSelection({
      projectTree: tree,
      selectedProjectNodeId: "theme-b",
      selectedNoteIds: [note.id],
      activeMeasure: 12,
      activeTrack: "strings",
      tracks: baseTracks,
      measureChords: {},
      timeSignature: "4/4",
    });
    expect(selection.type).toBe("note");
    expect(selectionTypeToContextKind(selection.type)).toBe("note");
  });

  it("maps rest selection to rest type", () => {
    const rest = baseTracks.strings[1]!;
    const selection = deriveScoreSelection({
      projectTree: tree,
      selectedProjectNodeId: null,
      selectedNoteIds: [rest.id],
      activeMeasure: 13,
      activeTrack: "strings",
      tracks: baseTracks,
      measureChords: {},
      timeSignature: "4/4",
    });
    expect(selection.type).toBe("rest");
    expect(selectionTypeToContextKind(selection.type)).toBe("rest");
  });

  it("maps active measure without chord to measure type", () => {
    const selection = deriveScoreSelection({
      projectTree: tree,
      selectedProjectNodeId: null,
      selectedNoteIds: [],
      activeMeasure: 5,
      activeTrack: "strings",
      tracks: baseTracks,
      measureChords: {},
      timeSignature: "4/4",
    });
    expect(selection.type).toBe("measure");
    expect(selection.ids).toEqual(["m5"]);
  });

  it("maps active measure with chord to chord type", () => {
    const selection = deriveScoreSelection({
      projectTree: tree,
      selectedProjectNodeId: null,
      selectedNoteIds: [],
      activeMeasure: 14,
      activeTrack: "strings",
      tracks: baseTracks,
      measureChords: { 14: "G" },
      timeSignature: "4/4",
    });
    expect(selection.type).toBe("chord");
    expect(selectionTypeToContextKind(selection.type)).toBe("chord");
  });

  it("maps phrase and movement explorer nodes", () => {
    expect(
      deriveScoreSelection({
        projectTree: tree,
        selectedProjectNodeId: "phrase-a1",
        selectedNoteIds: [],
        activeMeasure: null,
        activeTrack: "strings",
        tracks: baseTracks,
        measureChords: {},
        timeSignature: "4/4",
      }).type
    ).toBe("phrase");

    expect(
      deriveScoreSelection({
        projectTree: tree,
        selectedProjectNodeId: "mov-1",
        selectedNoteIds: [],
        activeMeasure: null,
        activeTrack: "strings",
        tracks: baseTracks,
        measureChords: {},
        timeSignature: "4/4",
      }).type
    ).toBe("movement");
  });

  it("maps multi-note selection to range type", () => {
    const notes = Array.from({ length: 3 }, (_, i) =>
      createNote({
        pitch: "E4",
        duration: 1,
        velocity: 90,
        time: i * 4,
        instrument: "violin",
      })
    );
    const tracks = {
      ...emptyTracks(),
      strings: notes,
    };
    const selection = deriveScoreSelection({
      projectTree: tree,
      selectedProjectNodeId: null,
      selectedNoteIds: notes.map((n) => n.id),
      activeMeasure: 0,
      activeTrack: "strings",
      tracks,
      measureChords: {},
      timeSignature: "4/4",
    });
    expect(selection.type).toBe("range");
    expect(selection.range?.startMeasureId).toBe("m0");
    expect(selection.range?.endMeasureId).toBe("m2");
    expect(parseMeasureId("m2")).toBe(2);
  });
});

describe("inspector selection mapping", () => {
  it("maps each selection type to the expected inspector context", () => {
    const cases: Array<{ type: string; mapping: ReturnType<typeof mapSelectionToInspectorContext> }> = [
      {
        type: "note",
        mapping: mapSelectionToInspectorContext(
          {
            projectTree: tree,
            selectedProjectNodeId: "theme-a",
            selectedNoteIds: [baseTracks.strings[0]!.id],
            activeMeasure: 12,
            activeTrack: "strings",
            tracks: baseTracks,
            measureChords: {},
            timeSignature: "4/4",
          },
          findProjectNode(tree, "theme-a")!
        ),
      },
      {
        type: "measure",
        mapping: mapSelectionToInspectorContext(
          {
            projectTree: tree,
            selectedProjectNodeId: null,
            selectedNoteIds: [],
            activeMeasure: 3,
            activeTrack: "strings",
            tracks: baseTracks,
            measureChords: {},
            timeSignature: "4/4",
          },
          findProjectNode(tree, "symphony-1")!
        ),
      },
      {
        type: "chord",
        mapping: mapSelectionToInspectorContext(
          {
            projectTree: tree,
            selectedProjectNodeId: null,
            selectedNoteIds: [],
            activeMeasure: 14,
            activeTrack: "strings",
            tracks: baseTracks,
            measureChords: { 14: "G" },
            timeSignature: "4/4",
          },
          findProjectNode(tree, "symphony-1")!
        ),
      },
    ];

    expect(cases[0]?.mapping.contextKind).toBe("note");
    expect(cases[1]?.mapping.contextKind).toBe("measure");
    expect(cases[2]?.mapping.contextKind).toBe("chord");
  });
});
