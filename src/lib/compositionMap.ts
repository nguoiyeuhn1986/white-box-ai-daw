import { parseTimeSignature, getMeasureCount } from "@/lib/notationUtils";
import { findProjectNode } from "@/lib/projectExplorerTree";
import { stageCompletion } from "@/lib/workflowProgress";
import type { CompositionMapNode, CompositionMapSnapshot } from "@/types/compositionMap";
import type { ProjectNode } from "@/types/projectExplorer";
import type { Tracks, WorkflowStep } from "@/types/music";

export interface CompositionMapInput {
  projectTree: ProjectNode;
  tracks: Tracks;
  selectedProjectNodeId: string | null;
  activeMeasure: number | null;
  step: WorkflowStep;
  timeSignature: string;
  aiPrompt: string;
  leitmotif: string | null;
  measureChords: Record<number, string>;
}

type MapSlot = {
  id: string;
  label: string;
  kind: CompositionMapNode["kind"];
  projectNodeId?: string;
  fallbackProjectNodeId?: string;
  workflowStep?: WorkflowStep;
  measureStart?: number;
  measureEnd?: number;
};

const DEFAULT_MAP_SLOTS: MapSlot[] = [
  { id: "map-motif", label: "Motif", kind: "motif", workflowStep: "MOTIF" },
  { id: "map-phrase", label: "Phrase", kind: "phrase", workflowStep: "PHRASE" },
  {
    id: "map-theme-a",
    label: "Theme A",
    kind: "theme",
    projectNodeId: "theme-a",
  },
  {
    id: "map-theme-b",
    label: "Theme B",
    kind: "theme",
    projectNodeId: "theme-b",
  },
  {
    id: "map-development",
    label: "Development",
    kind: "development",
    projectNodeId: "sec-development",
  },
  {
    id: "map-movement-1",
    label: "Movement I",
    kind: "movement",
    projectNodeId: "mov-1",
  },
  {
    id: "map-movement-2",
    label: "Movement II",
    kind: "movement",
    projectNodeId: "mov-2",
  },
  {
    id: "map-finale",
    label: "Finale",
    kind: "finale",
    projectNodeId: "sec-finale",
    fallbackProjectNodeId: "mov-4",
  },
];

function pitchedStrings(tracks: Tracks) {
  return tracks.strings.filter((n) => n.velocity > 0);
}

function resolveProjectNode(
  tree: ProjectNode,
  id?: string,
  fallbackId?: string
): ProjectNode | null {
  if (id) {
    const found = findProjectNode(tree, id);
    if (found) return found;
  }
  if (fallbackId) return findProjectNode(tree, fallbackId);
  return null;
}

function measureSpanForNode(
  tree: ProjectNode,
  slot: MapSlot,
  totalMeasures: number,
  measureBeats: number
): { start: number; end: number; projectNodeId: string | null } {
  const projectNode = resolveProjectNode(
    tree,
    slot.projectNodeId,
    slot.fallbackProjectNodeId
  );

  if (projectNode) {
    const siblings =
      findProjectNode(tree, projectNode.id) === tree
        ? tree.children
        : findParentChildren(tree, projectNode.id) ?? [];

    const sorted = [...siblings].sort((a, b) => a.measureStart - b.measureStart);
    const idx = sorted.findIndex((n) => n.id === projectNode.id);
    const next = idx >= 0 ? sorted[idx + 1] : undefined;
    const start = projectNode.measureStart;
    const end =
      next !== undefined
        ? Math.max(start, next.measureStart - 1)
        : Math.min(totalMeasures - 1, start + Math.max(3, Math.floor(measureBeats)));

    return { start, end, projectNodeId: projectNode.id };
  }

  if (slot.workflowStep === "MOTIF") {
    return { start: 0, end: 0, projectNodeId: null };
  }
  if (slot.workflowStep === "PHRASE") {
    const phrase = findProjectNode(tree, "phrase-a1");
    const start = phrase?.measureStart ?? 0;
    return { start, end: Math.min(totalMeasures - 1, start + 3), projectNodeId: phrase?.id ?? null };
  }

  return {
    start: slot.measureStart ?? 0,
    end: slot.measureEnd ?? Math.min(totalMeasures - 1, 3),
    projectNodeId: null,
  };
}

function findParentChildren(
  root: ProjectNode,
  childId: string
): ProjectNode[] | null {
  for (const child of root.children) {
    if (child.id === childId) return root.children;
    const nested = findParentChildren(child, childId);
    if (nested) return nested;
  }
  return null;
}

function progressForSlot(
  slot: MapSlot,
  input: CompositionMapInput,
  start: number,
  end: number
): { progress: number; isComplete: boolean } {
  if (slot.workflowStep) {
    const { progress, complete } = stageCompletion(slot.workflowStep, {
      tracks: input.tracks,
      aiPrompt: input.aiPrompt,
      leitmotif: input.leitmotif,
      measureChords: input.measureChords,
      activeStep: input.step,
      timeSignature: input.timeSignature,
    });
    return { progress, isComplete: complete };
  }

  const strings = pitchedStrings(input.tracks);
  const notesInRange = strings.filter(
    (n) => n.time >= start - 0.001 && n.time <= end + 4
  );
  const hasChords = Object.keys(input.measureChords).some((m) => {
    const measure = Number(m);
    return measure >= start && measure <= end;
  });

  if (notesInRange.length === 0 && !hasChords) {
    return { progress: 0, isComplete: false };
  }
  const density = Math.min(100, notesInRange.length * 12 + (hasChords ? 25 : 0));
  return { progress: density, isComplete: density >= 85 };
}

function summaryForNode(start: number, end: number, label: string): string {
  if (start === end) return `ô ${start + 1} · ${label}`;
  return `ô ${start + 1}–${end + 1} · ${label}`;
}

function detectActiveNode(
  nodes: CompositionMapNode[],
  input: CompositionMapInput
): string | null {
  if (input.selectedProjectNodeId) {
    const byProject = nodes.find(
      (n) => n.projectNodeId === input.selectedProjectNodeId
    );
    if (byProject) return byProject.id;
  }

  if (input.activeMeasure !== null) {
    const byMeasure = nodes.find(
      (n) =>
        input.activeMeasure! >= n.measureStart &&
        input.activeMeasure! <= n.measureEnd
    );
    if (byMeasure) return byMeasure.id;
  }

  const byStep = nodes.find((n) => n.workflowStep === input.step);
  return byStep?.id ?? nodes[0]?.id ?? null;
}

export function buildCompositionMap(input: CompositionMapInput): CompositionMapSnapshot {
  const { measureBeats } = parseTimeSignature(input.timeSignature);
  const strings = pitchedStrings(input.tracks);
  const totalMeasures = Math.max(
    8,
    strings.length === 0
      ? 8
      : getMeasureCount(strings, measureBeats, 8)
  );

  const nodes: CompositionMapNode[] = DEFAULT_MAP_SLOTS.map((slot) => {
    const { start, end, projectNodeId } = measureSpanForNode(
      input.projectTree,
      slot,
      totalMeasures,
      measureBeats
    );
    const { progress, isComplete } = progressForSlot(slot, input, start, end);

    return {
      id: slot.id,
      label: slot.label,
      kind: slot.kind,
      measureStart: start,
      measureEnd: end,
      projectNodeId,
      workflowStep: slot.workflowStep ?? null,
      summary: summaryForNode(start, end, slot.label),
      progress,
      isComplete,
      isActive: false,
    };
  });

  const activeNodeId = detectActiveNode(nodes, input);

  return {
    title: input.projectTree.name,
    nodes: nodes.map((n) => ({ ...n, isActive: n.id === activeNodeId })),
    totalMeasures,
    activeNodeId,
  };
}

export function getCompositionMapNavigation(
  snapshot: CompositionMapSnapshot,
  nodeId: string
): {
  measureStart: number;
  projectNodeId: string | null;
  workflowStep: WorkflowStep | null;
} | null {
  const node = snapshot.nodes.find((n) => n.id === nodeId);
  if (!node) return null;
  return {
    measureStart: node.measureStart,
    projectNodeId: node.projectNodeId,
    workflowStep: node.workflowStep,
  };
}
