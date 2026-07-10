import { findProjectNode, findProjectParent, collectMovements } from "@/lib/projectExplorerTree";
import { getOrchestraInstrument } from "@/lib/orchestraInstruments";
import type { ProjectNode } from "@/types/projectExplorer";
import { EMPTY_EDIT_SCOPE, type EditScope } from "@/types/scoreModel";

function movementEndMeasure(tree: ProjectNode, movement: ProjectNode): number {
  const movements = collectMovements(tree);
  const index = movements.findIndex((m) => m.id === movement.id);
  const next = movements[index + 1];
  if (next) return Math.max(0, next.measureStart - 1);
  return 127;
}

function resolveMeasureEnd(
  tree: ProjectNode,
  node: ProjectNode
): number {
  if (node.type === "movement") {
    return movementEndMeasure(tree, node);
  }

  if (node.type === "section" || node.type === "phrase") {
    const parentMovement = findParentMovement(tree, node.id);
    const siblings = parentMovement
      ? parentMovement.children.filter((c) => c.type === node.type)
      : [];
    const index = siblings.findIndex((s) => s.id === node.id);
    const next = siblings[index + 1];
    if (next) return Math.max(node.measureStart, next.measureStart - 1);
    if (parentMovement) return movementEndMeasure(tree, parentMovement);
  }

  return node.measureStart + 7;
}

function findParentMovement(
  tree: ProjectNode,
  nodeId: string
): ProjectNode | null {
  const parent = findProjectParent(tree, nodeId);
  if (!parent) return null;
  if (parent.type === "movement") return parent;
  return findParentMovement(tree, parent.id);
}

export interface EditScopeInput {
  projectTree: ProjectNode;
  selectedProjectNodeId: string | null;
  activeInstrument: string;
  totalMeasures?: number;
  /**
   * Score Editor layout mode ("full" = Full Score, "part" = Current Part).
   * Defaults to "part" (Current Part) when omitted. This default is
   * intentional for legacy/no-layout-context callers; any caller that has
   * access to the Score Editor view state (`useScoreEditorView().layoutMode`)
   * must pass it explicitly.
   */
  layoutMode?: "full" | "part";
}

/**
 * Single shared formatter for every visible scope summary in the app
 * (Score Editor header, top workstation scope banner, etc.). Do not
 * duplicate this string formatting elsewhere — always call this function
 * and pass the current `layoutMode` so Full Score vs. Current Part summaries
 * stay consistent everywhere they are shown:
 *
 * - Full Score:   "<node> · Full Score · <measures>"
 * - Current Part: "<node> · <measures> · <part label>"
 */
export function resolveEditScope(input: EditScopeInput): EditScope {
  const { projectTree, selectedProjectNodeId, activeInstrument } = input;
  const layoutMode = input.layoutMode ?? "part";
  const isFullScore = layoutMode === "full";

  const inst = getOrchestraInstrument(activeInstrument);
  const partLabel = inst?.label ?? activeInstrument;

  if (!selectedProjectNodeId) {
    return {
      ...EMPTY_EDIT_SCOPE,
      activePartId: activeInstrument,
      activePartLabel: partLabel,
      summary: isFullScore ? "Full score" : `Full score · ${partLabel}`,
    };
  }

  const node = findProjectNode(projectTree, selectedProjectNodeId);
  if (!node) {
    return {
      ...EMPTY_EDIT_SCOPE,
      activePartId: activeInstrument,
      activePartLabel: partLabel,
      summary: isFullScore ? "Full score" : `Full score · ${partLabel}`,
    };
  }

  const measureEnd = resolveMeasureEnd(projectTree, node);

  const measureSummary =
    measureEnd >= node.measureStart
      ? `m${node.measureStart + 1}–${measureEnd + 1}`
      : `m${node.measureStart + 1}`;

  return {
    nodeId: node.id,
    nodeLabel: node.name,
    nodeType: node.type,
    measureStart: node.measureStart,
    measureEnd,
    activePartId: activeInstrument,
    activePartLabel: partLabel,
    summary: isFullScore
      ? `${node.name} · Full Score · ${measureSummary}`
      : `${node.name} · ${measureSummary} · ${partLabel}`,
  };
}
