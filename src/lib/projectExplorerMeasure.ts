import { getMeasureCount, parseTimeSignature } from "@/lib/notationUtils";
import { collectExpandedForSearch } from "@/lib/projectExplorerFilterSearch";
import {
  collectMovements,
  findProjectNode,
  findProjectParent,
} from "@/lib/projectExplorerTree";
import type { Note, Tracks, ValidationIssue } from "@/types/music";
import type { ProjectNode } from "@/types/projectExplorer";

export function measureEndForNode(
  tree: ProjectNode,
  node: ProjectNode,
  totalMeasures: number
): number {
  if (node.measureEnd !== undefined) {
    return Math.max(node.measureStart, node.measureEnd);
  }

  const parent = findProjectParent(tree, node.id);
  if (!parent) return Math.max(node.measureStart, totalMeasures - 1);

  const siblings = parent.children;
  const index = siblings.findIndex((s) => s.id === node.id);
  const next = siblings[index + 1];
  if (next) return Math.max(node.measureStart, next.measureStart - 1);

  if (parent.type === "movement") {
    const movements = collectMovements(tree);
    const movIndex = movements.findIndex((m) => m.id === parent.id);
    const nextMov = movements[movIndex + 1];
    if (nextMov) return nextMov.measureStart - 1;
  }

  return Math.max(node.measureStart, totalMeasures - 1);
}

export function formatExplorerMeasureRange(
  measureStart: number,
  measureEnd: number
): string {
  const startLabel = measureStart + 1;
  const endLabel = measureEnd + 1;
  if (startLabel === endLabel) return `m${startLabel}`;
  return `m${startLabel}–${endLabel}`;
}

export function formatExplorerNodeLabel(
  node: ProjectNode,
  measureEnd: number
): string {
  return `${node.name} · ${formatExplorerMeasureRange(node.measureStart, measureEnd)}`;
}

export function totalMeasuresFromTracks(
  tracks: Tracks,
  timeSignature: string,
  minMeasures = 8
): number {
  const pitched = [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ].filter((n) => n.velocity > 0);
  const { measureBeats } = parseTimeSignature(timeSignature);
  return Math.max(minMeasures, getMeasureCount(pitched, measureBeats, minMeasures));
}

function measureForNote(note: Note, measureBeats: number): number {
  return Math.floor(note.time / measureBeats);
}

function findNoteById(tracks: Tracks, noteId: string): Note | null {
  for (const family of Object.keys(tracks) as (keyof Tracks)[]) {
    const hit = tracks[family].find((n) => n.id === noteId);
    if (hit) return hit;
  }
  return null;
}

export function collectNodeIdsWithIssues(
  tree: ProjectNode,
  issues: ValidationIssue[],
  tracks: Tracks,
  timeSignature: string,
  totalMeasures: number
): Set<string> {
  const hits = new Set<string>();
  if (issues.length === 0) return hits;

  const { measureBeats } = parseTimeSignature(timeSignature);
  const issueMeasures = new Set<number>();

  for (const issue of issues) {
    const note = findNoteById(tracks, issue.noteId);
    if (note) {
      issueMeasures.add(measureForNote(note, measureBeats));
    }
  }

  const walk = (node: ProjectNode) => {
    const end = measureEndForNode(tree, node, totalMeasures);
    for (const measure of issueMeasures) {
      if (measure >= node.measureStart && measure <= end) {
        hits.add(node.id);
        break;
      }
    }
    node.children.forEach(walk);
  };

  walk(tree);
  return hits;
}

export function nodeHasExplorerIssue(
  nodeId: string,
  issueNodeIds: Set<string>
): boolean {
  return issueNodeIds.has(nodeId);
}

export function findMovementContainingNode(
  tree: ProjectNode,
  nodeId: string
): ProjectNode | null {
  const node = findProjectNode(tree, nodeId);
  if (!node) return null;

  let current: ProjectNode | null = node;
  while (current) {
    if (current.type === "movement") return current;
    const parent = findProjectParent(tree, current.id);
    current = parent;
  }

  return null;
}

function isOnSelectionPath(
  tree: ProjectNode,
  nodeId: string,
  selectedId: string
): boolean {
  if (nodeId === selectedId) return true;
  let current = findProjectParent(tree, selectedId);
  while (current) {
    if (current.id === nodeId) return true;
    current = findProjectParent(tree, current.id);
  }
  return false;
}

/** Expand project/symphony + active movement path; collapse other movements. */
export function computeExplorerExpandedIds(
  tree: ProjectNode,
  selectedId: string,
  searchQuery = ""
): string[] {
  const ids = new Set<string>();
  ids.add(tree.id);

  const symphony =
    tree.type === "symphony"
      ? tree
      : tree.children.find((c) => c.type === "symphony") ?? tree;
  ids.add(symphony.id);

  const activeMovement = findMovementContainingNode(tree, selectedId);
  if (activeMovement) {
    ids.add(activeMovement.id);
  }

  for (const ancestorId of collectAncestorIds(tree, selectedId)) {
    ids.add(ancestorId);
  }
  ids.add(selectedId);

  if (activeMovement) {
    expandMovementStructure(activeMovement, tree, selectedId, ids);
  }

  if (selectedId === "folder-ai-drafts" || selectedId.startsWith("draft-")) {
    ids.add("folder-ai-drafts");
  }

  if (searchQuery.trim()) {
    for (const id of collectExpandedForSearch(tree, searchQuery)) {
      ids.add(id);
    }
  }

  return [...ids];
}

function expandMovementStructure(
  movement: ProjectNode,
  tree: ProjectNode,
  selectedId: string,
  ids: Set<string>
): void {
  for (const child of movement.children) {
    if (child.id === "folder-ai-drafts" || child.id === "folder-sketch") {
      if (isOnSelectionPath(tree, child.id, selectedId)) {
        ids.add(child.id);
      }
      continue;
    }

    if (child.type === "section" || child.type === "theme" || child.type === "folder") {
      if (isOnSelectionPath(tree, child.id, selectedId)) {
        ids.add(child.id);
        walkPathChildren(child, tree, selectedId, ids);
      } else if (child.type === "section" || child.type === "theme") {
        ids.add(child.id);
      }
    }
  }
}

function walkPathChildren(
  node: ProjectNode,
  tree: ProjectNode,
  selectedId: string,
  ids: Set<string>
): void {
  for (const child of node.children) {
    if (isOnSelectionPath(tree, child.id, selectedId)) {
      ids.add(child.id);
      if (child.type !== "phrase" && child.type !== "motif") {
        walkPathChildren(child, tree, selectedId, ids);
      }
    }
  }
}

function collectAncestorIds(root: ProjectNode, id: string): string[] {
  const ids: string[] = [];
  let current = findProjectParent(root, id);
  while (current) {
    ids.unshift(current.id);
    current = findProjectParent(root, current.id);
  }
  return ids;
}
