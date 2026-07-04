import { parseTimeSignature } from "@/lib/notationUtils";
import { stageCompletion } from "@/lib/workflowProgress";
import { findProjectNode } from "@/lib/projectExplorerTree";
import type { ProjectNode } from "@/types/projectExplorer";
import type {
  CompositionTimelineLevelId,
  CompositionTimelineLevelView,
  CompositionTimelineSnapshot,
} from "@/types/compositionTimeline";
import {
  COMPOSITION_LEVEL_LABELS,
  COMPOSITION_TIMELINE_LEVELS,
} from "@/types/compositionTimeline";
import type { Tracks, WorkflowStep } from "@/types/music";

export interface CompositionTimelineInput {
  tracks: Tracks;
  projectTree: ProjectNode;
  selectedProjectNodeId: string | null;
  activeMeasure: number | null;
  step: WorkflowStep;
  timeSignature: string;
  aiPrompt: string;
  leitmotif: string | null;
  measureChords: Record<number, string>;
}

const LEVEL_WORKFLOW_STEP: Record<CompositionTimelineLevelId, WorkflowStep> = {
  motif: "MOTIF",
  phrase: "PHRASE",
  theme: "THEME",
  section: "ORCHESTRATION",
  movement: "MOVEMENT",
  symphony: "SYMPHONY",
};

function pitchedStrings(tracks: Tracks) {
  return tracks.strings.filter((n) => n.velocity > 0);
}

function measureSpan(notes: ReturnType<typeof pitchedStrings>, measureBeats: number): number {
  if (notes.length === 0) return 4;
  const maxEnd = Math.max(...notes.map((n) => n.time + n.duration));
  return Math.max(4, Math.ceil(maxEnd / measureBeats));
}

function findFirstNode(
  root: ProjectNode,
  type: ProjectNode["type"]
): ProjectNode | null {
  if (root.type === type) return root;
  for (const child of root.children) {
    const found = findFirstNode(child, type);
    if (found) return found;
  }
  return null;
}

function levelProgress(
  id: CompositionTimelineLevelId,
  input: CompositionTimelineInput
): { progress: number; complete: boolean } {
  const step = LEVEL_WORKFLOW_STEP[id];
  const { complete, progress } = stageCompletion(step, {
    tracks: input.tracks,
    aiPrompt: input.aiPrompt,
    leitmotif: input.leitmotif,
    measureChords: input.measureChords,
    activeStep: input.step,
    timeSignature: input.timeSignature,
  });
  return { progress, complete };
}

function measureRangeForLevel(
  id: CompositionTimelineLevelId,
  totalMeasures: number,
  input: CompositionTimelineInput
): { start: number; end: number; projectNodeId: string | null } {
  const formNode = input.selectedProjectNodeId
    ? findProjectNode(input.projectTree, input.selectedProjectNodeId)
    : null;
  const sectionNode =
    formNode?.type === "section" || formNode?.type === "phrase"
      ? formNode
      : findFirstNode(input.projectTree, "section");

  const movementNode =
    (input.selectedProjectNodeId &&
      findProjectNode(input.projectTree, input.selectedProjectNodeId)?.type ===
        "movement" &&
      findProjectNode(input.projectTree, input.selectedProjectNodeId)) ||
    findFirstNode(input.projectTree, "movement");

  switch (id) {
    case "motif":
      return { start: 0, end: Math.min(1, totalMeasures - 1), projectNodeId: null };
    case "phrase":
      return { start: 0, end: Math.min(3, totalMeasures - 1), projectNodeId: null };
    case "theme":
      return { start: 0, end: Math.min(7, totalMeasures - 1), projectNodeId: null };
    case "section":
      return {
        start: sectionNode?.measureStart ?? 4,
        end: Math.min(
          totalMeasures - 1,
          (sectionNode?.measureStart ?? 4) + 7
        ),
        projectNodeId: sectionNode?.id ?? null,
      };
    case "movement":
      return {
        start: movementNode?.measureStart ?? 0,
        end: totalMeasures - 1,
        projectNodeId: movementNode?.id ?? null,
      };
    case "symphony":
      return {
        start: 0,
        end: totalMeasures - 1,
        projectNodeId: input.projectTree.id,
      };
    default:
      return { start: 0, end: totalMeasures - 1, projectNodeId: null };
  }
}

function summaryForLevel(
  id: CompositionTimelineLevelId,
  start: number,
  end: number
): string {
  const measures = end - start + 1;
  switch (id) {
    case "motif":
      return `m${start + 1} · cell`;
    case "phrase":
      return `m${start + 1}–${end + 1} · phrase`;
    case "theme":
      return `m${start + 1}–${end + 1} · theme`;
    case "section":
      return `m${start + 1}–${end + 1} · section`;
    case "movement":
      return `m${start + 1}+ · movement`;
    case "symphony":
      return `m1–${end + 1} · full work`;
    default:
      return `${measures} bars`;
  }
}

function detectActiveLevel(
  levels: CompositionTimelineLevelView[],
  activeMeasure: number | null,
  step: WorkflowStep
): CompositionTimelineLevelId {
  const byStep = levels.find((l) => l.workflowStep === step);
  if (byStep) return byStep.id;

  if (activeMeasure !== null) {
    const byMeasure = levels.find(
      (l) => activeMeasure >= l.startMeasure && activeMeasure <= l.endMeasure
    );
    if (byMeasure) return byMeasure.id;
  }

  return "motif";
}

export function buildCompositionTimeline(
  input: CompositionTimelineInput
): CompositionTimelineSnapshot {
  const { measureBeats } = parseTimeSignature(input.timeSignature);
  const strings = pitchedStrings(input.tracks);
  const totalMeasures = measureSpan(strings, measureBeats);

  const levels: CompositionTimelineLevelView[] = COMPOSITION_TIMELINE_LEVELS.map(
    (id) => {
      const { start, end, projectNodeId } = measureRangeForLevel(
        id,
        totalMeasures,
        input
      );
      const { progress, complete } = levelProgress(id, input);
      return {
        id,
        label: COMPOSITION_LEVEL_LABELS[id],
        workflowStep: LEVEL_WORKFLOW_STEP[id],
        startMeasure: start,
        endMeasure: end,
        progress,
        isComplete: complete,
        isActive: false,
        summary: summaryForLevel(id, start, end),
        projectNodeId,
      };
    }
  );

  const activeLevelId = detectActiveLevel(
    levels,
    input.activeMeasure,
    input.step
  );

  return {
    levels: levels.map((l) => ({ ...l, isActive: l.id === activeLevelId })),
    totalMeasures,
    activeLevelId,
  };
}

export function getCompositionLevelNavigation(
  levelId: CompositionTimelineLevelId,
  snapshot: CompositionTimelineSnapshot
): {
  workflowStep: WorkflowStep;
  startMeasure: number;
  projectNodeId: string | null;
} {
  const level = snapshot.levels.find((l) => l.id === levelId) ?? snapshot.levels[0];
  return {
    workflowStep: level.workflowStep,
    startMeasure: level.startMeasure,
    projectNodeId: level.projectNodeId,
  };
}
