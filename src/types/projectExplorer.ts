export const PROJECT_NODE_TYPES = [
  "project",
  "symphony",
  "movement",
  "section",
  "theme",
  "phrase",
  "motif",
  "folder",
] as const;

export type ProjectNodeType = (typeof PROJECT_NODE_TYPES)[number];

export interface ProjectNodeVersion {
  version: number;
  name: string;
  savedAt: number;
}

export interface ProjectNodeMeta {
  colorTag?: string | null;
  bookmarked?: boolean;
  favorite?: boolean;
  /** Pinned nodes stay visible in the explorer header area */
  pinned?: boolean;
  version?: number;
  versionHistory?: ProjectNodeVersion[];
}

export interface ProjectNode {
  id: string;
  name: string;
  type: ProjectNodeType;
  /** Measure index used to focus the notation editor */
  measureStart: number;
  measureEnd?: number;
  children: ProjectNode[];
  meta?: ProjectNodeMeta;
}

export const EXPLORER_COLOR_TAGS = [
  { id: "purple", color: "#7c3aed", label: "AI" },
  { id: "blue", color: "#5b9cf5", label: "Control" },
  { id: "green", color: "#7ddf7d", label: "Complete" },
  { id: "orange", color: "#ff764d", label: "Warning" },
  { id: "red", color: "#ff6b6b", label: "Critical" },
  { id: "gold", color: "#c9a227", label: "Theme" },
] as const;

export const EXPLORER_FILTERS = [
  "structure",
  "drafts",
  "bookmarks",
  "issues",
] as const;

export type ExplorerFilter = (typeof EXPLORER_FILTERS)[number];

export const EXPLORER_FILTER_LABELS: Record<ExplorerFilter, string> = {
  structure: "Structure",
  drafts: "AI Drafts",
  bookmarks: "Bookmarks",
  issues: "Issues",
};

function motif(id: string, name: string, measureStart: number): ProjectNode {
  return { id, name, type: "motif", measureStart, children: [] };
}

function phrase(id: string, name: string, measureStart: number): ProjectNode {
  return { id, name, type: "phrase", measureStart, children: [] };
}

function folder(
  id: string,
  name: string,
  measureStart: number,
  children: ProjectNode[] = []
): ProjectNode {
  return { id, name, type: "folder", measureStart, children };
}

function theme(
  id: string,
  name: string,
  measureStart: number,
  children: ProjectNode[]
): ProjectNode {
  return { id, name, type: "theme", measureStart, children };
}

function section(
  id: string,
  name: string,
  measureStart: number,
  children: ProjectNode[] = []
): ProjectNode {
  return { id, name, type: "section", measureStart, children };
}

function movement(
  id: string,
  name: string,
  measureStart: number,
  children: ProjectNode[]
): ProjectNode {
  return { id, name, type: "movement", measureStart, children };
}

function symphony(
  id: string,
  name: string,
  measureStart: number,
  children: ProjectNode[]
): ProjectNode {
  return { id, name, type: "symphony", measureStart, children };
}

export function createDefaultProjectTree(): ProjectNode {
  return {
    id: "project-root",
    name: "Symphony Project",
    type: "project",
    measureStart: 0,
    children: [
      symphony("symphony-1", "Symphony No.1", 0, [
        movement("mov-1", "Movement I", 0, [
          section("sec-intro", "Introduction", 0),
          theme("theme-a", "Theme A", 4, [
            phrase("phrase-a1", "Phrase 1", 4),
            phrase("phrase-a2", "Phrase 2", 6),
            folder("motifs-a", "Motifs", 4, [
              motif("motif-a1", "Motif α", 4),
              motif("motif-a2", "Motif β", 5),
            ]),
          ]),
          section("sec-bridge", "Bridge", 8),
          theme("theme-b", "Theme B", 12, [
            phrase("phrase-b1", "Phrase 1", 12),
            phrase("phrase-b2", "Phrase 2", 14),
            folder("motifs-b", "Motifs", 12, [
              motif("motif-b1", "Head motif", 12),
            ]),
          ]),
          section("sec-development", "Development", 16),
          section("sec-recap", "Recapitulation", 22),
          section("sec-coda-1", "Coda", 28),
        ]),
        movement("mov-2", "Movement II", 32, [
          section("sec-m2-andante", "Andante", 32),
          theme("theme-c", "Theme C", 36, [
            phrase("phrase-c1", "Phrase 1", 36),
            phrase("phrase-c2", "Phrase 2", 38),
            folder("motifs-c", "Motifs", 36, [
              motif("motif-c1", "Motif 1", 36),
            ]),
          ]),
          section("sec-m2-variations", "Variations", 42),
          section("sec-coda-2", "Coda", 46),
        ]),
        movement("mov-3", "Movement III", 48, [
          section("sec-scherzo", "Scherzo", 48),
          section("sec-trio", "Trio", 52),
          section("sec-scherzo-dc", "Scherzo da capo", 56),
        ]),
        movement("mov-4", "Movement IV", 64, [
          section("sec-finale", "Finale", 64),
          theme("theme-d", "Theme D", 68, [
            phrase("phrase-d1", "Phrase 1", 68),
            phrase("phrase-d2", "Phrase 2", 70),
            folder("motifs-d", "Motifs", 68, [
              motif("motif-d1", "Finale motif", 68),
            ]),
          ]),
          section("sec-m4-development", "Development", 74),
          section("sec-coda-3", "Coda", 80),
        ]),
        folder("folder-sketch", "Sketch", 0, [
          phrase("sketch-1", "Motif sketch", 0),
          phrase("sketch-2", "Harmony sketch", 2),
        ]),
        folder("folder-ai-drafts", "AI Drafts", 0, []),
      ]),
    ],
  };
}

export function getSymphonyRoot(tree: ProjectNode): ProjectNode {
  if (tree.type === "symphony") return tree;
  return tree.children.find((c) => c.type === "symphony") ?? tree;
}

export function collectProjectNodeIds(node: ProjectNode): string[] {
  return [node.id, ...node.children.flatMap(collectProjectNodeIds)];
}

/** Minimal bootstrap expansion — use computeExplorerExpandedIds for full state. */
export function defaultExpandedIds(
  tree: ProjectNode,
  _selectedId: string | null = null
): string[] {
  return [tree.id, getSymphonyRoot(tree).id];
}

export function countProjectNodesByType(
  root: ProjectNode,
  type: ProjectNodeType
): number {
  let count = root.type === type ? 1 : 0;
  for (const child of root.children) {
    count += countProjectNodesByType(child, type);
  }
  return count;
}

export function isNavigableTimelineType(type: ProjectNodeType): boolean {
  return (
    type === "section" ||
    type === "theme" ||
    type === "phrase" ||
    type === "motif"
  );
}
