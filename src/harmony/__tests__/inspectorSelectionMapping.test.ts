import { describe, expect, it } from "vitest";
import {
  demoInspectorMappingForNodeId,
  mapSelectionToInspectorContext,
} from "@/lib/inspectorSelectionMapping";
import { createDefaultProjectTree } from "@/types/projectExplorer";
import { findProjectNode } from "@/lib/projectExplorerTree";

describe("inspectorSelectionMapping", () => {
  const tree = createDefaultProjectTree();

  it("maps note selection to note context", () => {
    const node = findProjectNode(tree, "theme-a")!;
    const mapping = mapSelectionToInspectorContext(
      {
        projectTree: tree,
        selectedProjectNodeId: "theme-a",
        selectedNoteIds: ["n1"],
        activeMeasure: 4,
        activeTrack: "strings",
        tracks: {
          strings: [],
          woodwinds: [],
          brass: [],
          percussion: [],
        },
        measureChords: {},
        timeSignature: "4/4",
      },
      node
    );
    expect(mapping.contextKind).toBe("note");
    expect(mapping.nodeType).toBe("note");
  });

  it("maps theme node to theme context", () => {
    const mapping = demoInspectorMappingForNodeId("theme-a");
    expect(mapping.contextKind).toBe("theme");
    expect(mapping.nodeId).toBe("theme-a");
  });

  it("maps movement node to movement context", () => {
    const mapping = demoInspectorMappingForNodeId("mov-1");
    expect(mapping.contextKind).toBe("movement");
  });

  it("maps phrase node to phrase context", () => {
    const mapping = demoInspectorMappingForNodeId("phrase-a1");
    expect(mapping.contextKind).toBe("phrase");
  });

  it("falls back to measure context when measure is active without explicit node type", () => {
    const node = findProjectNode(tree, "symphony-1")!;
    const mapping = mapSelectionToInspectorContext(
      {
        projectTree: tree,
        selectedProjectNodeId: null,
        selectedNoteIds: [],
        activeMeasure: 2,
        activeTrack: "strings",
        tracks: {
          strings: [],
          woodwinds: [],
          brass: [],
          percussion: [],
        },
        measureChords: {},
        timeSignature: "4/4",
      },
      node
    );
    expect(mapping.contextKind).toBe("measure");
    expect(mapping.nodeType).toBe("measure");
  });
});
