import type { ProjectNode, ProjectNodeMeta } from "@/types/projectExplorer";

export type DropPosition = "before" | "after" | "inside";

const CONTAINER_TYPES = new Set<ProjectNode["type"]>([
  "project",
  "symphony",
  "movement",
  "section",
  "theme",
  "phrase",
  "folder",
]);

export function findProjectNode(
  root: ProjectNode,
  id: string
): ProjectNode | null {
  if (root.id === id) return root;
  for (const child of root.children) {
    const found = findProjectNode(child, id);
    if (found) return found;
  }
  return null;
}

export function findProjectParent(
  root: ProjectNode,
  id: string,
  parent: ProjectNode | null = null
): ProjectNode | null {
  if (root.id === id) return parent;
  for (const child of root.children) {
    const found = findProjectParent(child, id, root);
    if (found) return found;
  }
  return null;
}

export function collectAncestorIds(
  root: ProjectNode,
  id: string
): string[] {
  const ids: string[] = [];
  let current = findProjectParent(root, id);
  while (current) {
    ids.unshift(current.id);
    current = findProjectParent(root, current.id);
  }
  return ids;
}

export function isDescendant(
  root: ProjectNode,
  ancestorId: string,
  nodeId: string
): boolean {
  const ancestor = findProjectNode(root, ancestorId);
  if (!ancestor) return false;
  return findProjectNode(ancestor, nodeId) !== null && ancestorId !== nodeId;
}

function cloneNodeRecursive(node: ProjectNode): ProjectNode {
  return {
    ...node,
    id: crypto.randomUUID(),
    name: `${node.name} (copy)`,
    meta: node.meta ? { ...node.meta } : undefined,
    children: node.children.map((c) => cloneNodeRecursive(c)),
  };
}

function mapTree(
  node: ProjectNode,
  fn: (n: ProjectNode) => ProjectNode
): ProjectNode {
  const next = fn(node);
  return {
    ...next,
    children: next.children.map((c) => mapTree(c, fn)),
  };
}

export function deleteProjectNode(root: ProjectNode, id: string): ProjectNode {
  if (root.id === id) return root;

  const prune = (node: ProjectNode): ProjectNode => ({
    ...node,
    children: node.children.filter((c) => c.id !== id).map(prune),
  });
  return prune(root);
}

export function renameProjectNode(
  root: ProjectNode,
  id: string,
  name: string
): ProjectNode {
  const trimmed = name.trim();
  if (!trimmed) return root;
  return mapTree(root, (n) => (n.id === id ? { ...n, name: trimmed } : n));
}

export function patchProjectNodeMeta(
  root: ProjectNode,
  id: string,
  patch: Partial<ProjectNodeMeta>
): ProjectNode {
  return mapTree(root, (n) =>
    n.id === id
      ? { ...n, meta: { ...(n.meta ?? {}), ...patch } }
      : n
  );
}

export function saveProjectNodeVersion(
  root: ProjectNode,
  id: string
): ProjectNode {
  return mapTree(root, (n) => {
    if (n.id !== id) return n;
    const currentVersion = n.meta?.version ?? 1;
    const history = [
      ...(n.meta?.versionHistory ?? []),
      { version: currentVersion, name: n.name, savedAt: Date.now() },
    ];
    return {
      ...n,
      meta: {
        ...(n.meta ?? {}),
        version: currentVersion + 1,
        versionHistory: history,
      },
    };
  });
}

export function canDropInside(node: ProjectNode): boolean {
  return CONTAINER_TYPES.has(node.type);
}

export function patchProjectNodeTiming(
  root: ProjectNode,
  id: string,
  patch: { measureStart?: number; measureEnd?: number }
): ProjectNode {
  return mapTree(root, (n) => {
    if (n.id !== id) return n;
    const measureStart = Math.max(
      0,
      patch.measureStart !== undefined ? patch.measureStart : n.measureStart
    );
    let measureEnd =
      patch.measureEnd !== undefined ? patch.measureEnd : n.measureEnd;
    if (measureEnd !== undefined && measureEnd < measureStart) {
      measureEnd = measureStart;
    }
    return {
      ...n,
      measureStart,
      ...(measureEnd !== undefined ? { measureEnd } : {}),
    };
  });
}

export function insertProjectNode(
  root: ProjectNode,
  dragId: string,
  targetId: string,
  position: DropPosition
): ProjectNode {
  if (dragId === targetId || isDescendant(root, dragId, targetId)) return root;

  const dragNode = findProjectNode(root, dragId);
  if (!dragNode || dragNode.type === "project") return root;

  const detached = deleteProjectNode(root, dragId);
  const nodeToInsert = { ...dragNode, children: [...dragNode.children] };

  const target = findProjectNode(detached, targetId);
  if (!target) return root;

  if (position === "inside" && canDropInside(target)) {
    return mapTree(detached, (n) =>
      n.id === targetId ? { ...n, children: [...n.children, nodeToInsert] } : n
    );
  }

  const parent = findProjectParent(detached, targetId);
  if (!parent) return detached;

  return mapTree(detached, (n) => {
    if (n.id !== parent.id) return n;
    const idx = n.children.findIndex((c) => c.id === targetId);
    if (idx < 0) return n;
    const children = [...n.children];
    const insertAt = position === "before" ? idx : idx + 1;
    children.splice(insertAt, 0, nodeToInsert);
    return { ...n, children };
  });
}

export function duplicateProjectNodeInTree(
  root: ProjectNode,
  id: string
): { tree: ProjectNode; newId: string | null } {
  const parent = findProjectParent(root, id);
  const target = findProjectNode(root, id);
  if (!parent || !target || target.type === "project") {
    return { tree: root, newId: null };
  }

  const copy = cloneNodeRecursive(target);
  const tree = mapTree(root, (n) => {
    if (n.id !== parent.id) return n;
    const idx = n.children.findIndex((c) => c.id === id);
    const children = [...n.children];
    children.splice(idx + 1, 0, copy);
    return { ...n, children };
  });
  return { tree, newId: copy.id };
}

export const PROJECT_NODE_ICONS: Record<ProjectNode["type"], string> = {
  project: "◆",
  symphony: "♫",
  movement: "𝄞",
  section: "▣",
  theme: "♪",
  phrase: "›",
  motif: "·",
  folder: "▤",
};

export function collectMovements(root: ProjectNode): ProjectNode[] {
  const movements: ProjectNode[] = [];
  const walk = (node: ProjectNode) => {
    if (node.type === "movement") movements.push(node);
    node.children.forEach(walk);
  };
  walk(root);
  return movements;
}
