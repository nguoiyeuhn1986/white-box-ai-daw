import type { ProjectNode } from "@/types/projectExplorer";

export function collectExpandedForSearch(
  root: ProjectNode,
  query: string
): string[] {
  const ids: string[] = [];
  const q = query.trim().toLowerCase();
  if (!q) return ids;

  const walk = (node: ProjectNode): boolean => {
    const nameMatch = node.name.toLowerCase().includes(q);
    let childMatch = false;
    for (const child of node.children) {
      if (walk(child)) childMatch = true;
    }
    if (nameMatch || childMatch) {
      ids.push(node.id);
      return true;
    }
    return false;
  };

  walk(root);
  return ids;
}
