import type { ProjectNode } from "@/types/projectExplorer";
import { isDraftExplorerNodeId } from "@/lib/projectExplorerView";

export interface ExplorerFilterContext {
  issueNodeIds?: Set<string>;
}

function isStructureNode(node: ProjectNode): boolean {
  if (node.id === "folder-ai-drafts" || isDraftExplorerNodeId(node.id)) {
    return false;
  }
  return true;
}

function matchesSearch(node: ProjectNode, query: string): boolean {
  if (!query) return true;
  const q = query.toLowerCase();
  return (
    node.name.toLowerCase().includes(q) ||
    node.type.toLowerCase().includes(q) ||
    node.id.toLowerCase().includes(q)
  );
}

function matchesFilter(
  node: ProjectNode,
  filter: import("@/types/projectExplorer").ExplorerFilter,
  ctx: ExplorerFilterContext
): boolean {
  switch (filter) {
    case "structure":
      return isStructureNode(node);
    case "bookmarks":
      return node.meta?.bookmarked === true || node.meta?.pinned === true;
    case "drafts":
      return (
        node.id === "folder-ai-drafts" ||
        isDraftExplorerNodeId(node.id)
      );
    case "issues":
      return ctx.issueNodeIds?.has(node.id) === true;
    default:
      return true;
  }
}

function filterNode(
  node: ProjectNode,
  query: string,
  filter: import("@/types/projectExplorer").ExplorerFilter,
  ctx: ExplorerFilterContext
): ProjectNode | null {
  if (filter === "structure" && !isStructureNode(node)) {
    return null;
  }

  const childMatches = node.children
    .map((child) => filterNode(child, query, filter, ctx))
    .filter((child): child is ProjectNode => child !== null);

  const selfMatches =
    matchesSearch(node, query) && matchesFilter(node, filter, ctx);

  if (filter === "drafts" && node.id === "folder-ai-drafts") {
    return { ...node, children: node.children };
  }

  if (selfMatches || childMatches.length > 0) {
    return {
      ...node,
      children: childMatches.length > 0 ? childMatches : node.children,
    };
  }

  return null;
}

export function filterExplorerTree(
  root: ProjectNode,
  query: string,
  filter: import("@/types/projectExplorer").ExplorerFilter,
  ctx: ExplorerFilterContext = {}
): ProjectNode | null {
  const trimmed = query.trim();
  if (!trimmed && filter === "structure") {
    return filterNode(root, "", filter, ctx) ?? root;
  }
  return filterNode(root, trimmed.toLowerCase(), filter, ctx);
}

export { collectExpandedForSearch } from "@/lib/projectExplorerFilterSearch";
