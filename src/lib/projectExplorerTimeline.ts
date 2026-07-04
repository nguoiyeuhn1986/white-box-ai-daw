import type { ProjectNode } from "@/types/projectExplorer";
import { findProjectNode } from "@/lib/projectExplorerTree";
import { measureEndForNode } from "@/lib/projectExplorerMeasure";
import { isNavigableTimelineType } from "@/types/projectExplorer";
import type { MiniTimelineRegion } from "@/lib/miniTimeline";
import { abbreviateSectionLabel, sectionEndMeasure } from "@/lib/miniTimeline";

export function collectMovementTimelineRegions(
  movement: ProjectNode,
  movementEnd: number,
  totalMeasures: number
): MiniTimelineRegion[] {
  const regions: MiniTimelineRegion[] = [];

  const walk = (nodes: ProjectNode[]) => {
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i]!;
      if (node.type === "folder" && node.id !== "folder-sketch") {
        walk(node.children);
        continue;
      }

      if (isNavigableTimelineType(node.type)) {
        const end = Math.min(
          node.measureEnd ??
            sectionEndMeasure(nodes, i, totalMeasures),
          movementEnd
        );
        regions.push({
          id: node.id,
          label: node.name,
          shortLabel: abbreviateSectionLabel(node.name),
          startMeasure: node.measureStart,
          endMeasure: end,
          movementLabel: movement.name,
        });
      }

      if (node.children.length > 0) {
        walk(node.children);
      }
    }
  };

  walk(movement.children);
  return regions.sort((a, b) => a.startMeasure - b.startMeasure);
}

export function regionForProjectNode(
  regions: MiniTimelineRegion[],
  nodeId: string
): MiniTimelineRegion | null {
  return regions.find((r) => r.id === nodeId) ?? null;
}

export function ancestorRegionIds(
  tree: ProjectNode,
  nodeId: string,
  regions: MiniTimelineRegion[]
): string[] {
  const regionIds = new Set(regions.map((r) => r.id));
  const hits: string[] = [];
  let current = nodeId;
  while (current) {
    if (regionIds.has(current)) hits.unshift(current);
    const parent = findParentId(tree, current);
    current = parent ?? "";
  }
  return hits;
}

export function highlightedTimelineRegionIds(
  tree: ProjectNode,
  nodeId: string | null,
  regions: MiniTimelineRegion[],
  totalMeasures = 80
): Set<string> {
  const hits = new Set<string>();
  if (!nodeId) return hits;

  const node = findProjectNode(tree, nodeId);
  if (!node) return hits;

  const nodeEnd = measureEndForNode(tree, node, totalMeasures);

  for (const region of regions) {
    if (region.id === nodeId) {
      hits.add(region.id);
      continue;
    }
    const overlaps =
      node.measureStart <= region.endMeasure && nodeEnd >= region.startMeasure;
    if (overlaps) {
      hits.add(region.id);
    }
  }

  return hits;
}

function findParentId(root: ProjectNode, id: string): string | null {
  for (const child of root.children) {
    if (child.id === id) return root.id;
    const nested = findParentId(child, id);
    if (nested) return nested;
  }
  return null;
}
