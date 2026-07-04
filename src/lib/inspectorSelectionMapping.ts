import { findProjectNode } from "@/lib/projectExplorerTree";
import { createDefaultProjectTree } from "@/types/projectExplorer";
import {
  deriveScoreSelection,
  selectionTypeToContextKind,
} from "@/lib/scoreSelection";
import type {
  CompositionInspectorInput,
  InspectorContextKind,
} from "@/types/compositionInspector";
import type { ProjectNode } from "@/types/projectExplorer";
import type {
  InspectorSelectionMapping,
  SelectionContext,
} from "@/types/workstationContext";

/** Maps store selection to inspector context — used by CompositionInspector. */
export function mapSelectionToInspectorContext(
  input: Pick<
    CompositionInspectorInput,
    | "selectedNoteIds"
    | "selectedProjectNodeId"
    | "activeMeasure"
    | "activeTrack"
    | "projectTree"
    | "tracks"
    | "measureChords"
    | "timeSignature"
  >,
  node: ProjectNode
): InspectorSelectionMapping {
  const selection = deriveScoreSelection(input);
  const contextKind = selectionTypeToContextKind(selection.type);

  const nodeType =
    contextKind === "chord" || contextKind === "measure"
      ? contextKind
      : contextKind === "note" || contextKind === "rest" || contextKind === "range"
        ? "note"
        : contextKind === "track"
          ? "section"
          : (findProjectNode(input.projectTree, input.selectedProjectNodeId ?? "")?.type ??
            node.type);

  return {
    contextKind,
    nodeType,
    nodeId: selection.ids[0] ?? input.selectedProjectNodeId ?? node.id,
  };
}

export function selectionContextFromInput(
  input: CompositionInspectorInput & { activeInstrument?: string }
): SelectionContext {
  return {
    selectedProjectNodeId: input.selectedProjectNodeId,
    selectedNoteIds: input.selectedNoteIds,
    activeTrack: input.activeTrack,
    activeInstrument: input.activeInstrument ?? "",
    activeMeasure: input.activeMeasure,
  };
}

export function demoInspectorMappingForNodeId(
  nodeId: string
): InspectorSelectionMapping {
  const tree = createDefaultProjectTree();
  const node = findProjectNode(tree, nodeId) ?? tree;
  return mapSelectionToInspectorContext(
    {
      projectTree: tree,
      selectedProjectNodeId: nodeId,
      selectedNoteIds: [],
      activeMeasure: node.measureStart,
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
}

export { deriveScoreSelection, selectionTypeToContextKind } from "@/lib/scoreSelection";
