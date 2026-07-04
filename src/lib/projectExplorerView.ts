import type { ProjectNode } from "@/types/projectExplorer";
import type { ThemeLibraryEntry } from "@/types/themeLibrary";

function mapTree(
  node: ProjectNode,
  fn: (n: ProjectNode) => ProjectNode
): ProjectNode {
  const next = fn(node);
  return {
    ...next,
    children: next.children.map((child) => mapTree(child, fn)),
  };
}

export function isDraftExplorerNodeId(id: string): boolean {
  return id.startsWith("draft-");
}

export function draftIdFromExplorerNode(id: string): string {
  return id.slice("draft-".length);
}

export function buildExplorerDisplayTree(
  root: ProjectNode,
  themeLibrary: ThemeLibraryEntry[]
): ProjectNode {
  const draftChildren: ProjectNode[] = themeLibrary.map((entry) => ({
    id: `draft-${entry.id}`,
    name: entry.themeLineName
      ? `${entry.themeLineName} v${entry.version ?? 1}`
      : entry.name,
    type: "motif",
    measureStart: 0,
    children: [],
    meta: entry.favorite ? { favorite: true } : undefined,
  }));

  return mapTree(root, (node) => {
    if (node.id !== "folder-ai-drafts") return node;
    return {
      ...node,
      children: draftChildren,
    };
  });
}

export function explorerNodeIcon(
  type: ProjectNode["type"],
  id: string,
  hasIssue = false
): string {
  if (hasIssue) return "⚠";
  if (id === "folder-sketch") return "✎";
  if (id === "folder-ai-drafts") return "✦";
  if (isDraftExplorerNodeId(id)) return "◇";
  switch (type) {
    case "project":
      return "◆";
    case "symphony":
      return "♫";
    case "movement":
      return "𝄞";
    case "section":
      return "▣";
    case "theme":
      return "♪";
    case "phrase":
      return "⌁";
    case "motif":
      return "·";
    case "folder":
      return "▤";
    default:
      return "•";
  }
}
