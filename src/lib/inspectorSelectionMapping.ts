import { findProjectNode } from "@/lib/projectExplorerTree";
import { createDefaultProjectTree } from "@/types/projectExplorer";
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
    | "projectTree"
  >,
  node: ProjectNode
): InspectorSelectionMapping {
  if (input.selectedNoteIds.length > 0) {
    return { contextKind: "note", nodeType: "note", nodeId: node.id };
  }

  const explicitId = input.selectedProjectNodeId;
  const explicitNode = explicitId
    ? findProjectNode(input.projectTree, explicitId)
    : null;

  let contextKind: InspectorContextKind = "section";
  if (explicitNode?.type === "phrase" || explicitNode?.type === "motif") {
    contextKind = "phrase";
  } else if (explicitNode?.type === "movement") {
    contextKind = "movement";
  } else if (explicitNode?.type === "theme") {
    contextKind = "theme";
  } else if (explicitNode?.type === "section") {
    contextKind = "section";
  } else if (input.activeMeasure !== null) {
    contextKind = "chord";
  } else if (node.type === "symphony" || node.type === "project") {
    contextKind = "symphony";
  }

  const nodeType =
    contextKind === "chord"
      ? "chord"
      : contextKind === "note"
        ? "note"
        : (explicitNode?.type ?? node.type);

  return {
    contextKind,
    nodeType,
    nodeId: explicitId ?? node.id,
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
    },
    node
  );
}
