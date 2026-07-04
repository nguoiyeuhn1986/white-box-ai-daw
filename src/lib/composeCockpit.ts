import { evaluateWorkflow } from "@/lib/workflowProgress";
import { buildSymphonyDashboard } from "@/lib/symphonyDashboard";
import { findProjectNode } from "@/lib/projectExplorerTree";
import { getSymphonyRoot } from "@/types/projectExplorer";
import type { SymphonyDashboardInput } from "@/lib/symphonyDashboard";
import type { WorkflowStep } from "@/types/music";
import type { QualityMetricId } from "@/types/symphonyDashboard";

export const COCKPIT_PIPELINE_STEPS: WorkflowStep[] = [
  "MOTIF",
  "PHRASE",
  "THEME",
  "HARMONY",
  "COUNTERPOINT",
];

export const COCKPIT_METRIC_IDS: QualityMetricId[] = [
  "harmony",
  "counterpoint",
  "orchestration",
];

export type BlueprintNodeKind =
  | "motif"
  | "phrase"
  | "theme"
  | "movement"
  | "symphony";

export interface BlueprintNodeView {
  id: string;
  label: string;
  kind: BlueprintNodeKind;
  workflowStep: WorkflowStep;
  summary: string;
  measureStart: number;
  isComplete: boolean;
  isActive: boolean;
  progress: number;
  projectNodeId: string | null;
  /** Canvas position (before pan/zoom) */
  x: number;
  y: number;
}

export interface PipelineStageChip {
  step: WorkflowStep;
  label: string;
  isComplete: boolean;
  isActive: boolean;
  statusIcon: "✓" | "○" | "●";
}

export interface CockpitSuggestionChip {
  id: string;
  tone: "ok" | "warn" | "info";
  icon: "✓" | "⚠" | "○";
  label: string;
}

export interface ComposeCockpitSnapshot {
  pipeline: PipelineStageChip[];
  overallScore: number;
  metrics: { id: QualityMetricId; label: string; score: number }[];
  suggestions: CockpitSuggestionChip[];
  blueprintNodes: BlueprintNodeView[];
  blueprintTitle: string;
}

const BLUEPRINT_LAYOUT: {
  kind: BlueprintNodeKind;
  step: WorkflowStep;
  label: string;
  y: number;
}[] = [
  { kind: "motif", step: "MOTIF", label: "Motif", y: 0 },
  { kind: "phrase", step: "PHRASE", label: "Phrase", y: 200 },
  { kind: "theme", step: "THEME", label: "Theme", y: 400 },
  { kind: "movement", step: "MOVEMENT", label: "Movement", y: 600 },
  { kind: "symphony", step: "SYMPHONY", label: "Symphony", y: 800 },
];

const NODE_WIDTH = 300;
const CANVAS_CENTER_X = 400;

function pipelineStatusIcon(
  isComplete: boolean,
  isActive: boolean
): PipelineStageChip["statusIcon"] {
  if (isComplete) return "✓";
  if (isActive) return "●";
  return "○";
}

function findMovementLabel(input: SymphonyDashboardInput): string {
  const mov = input.projectTree.children[0];
  return mov?.name ?? "Movement";
}

function buildSuggestions(
  input: SymphonyDashboardInput,
  workflow: ReturnType<typeof evaluateWorkflow>
): CockpitSuggestionChip[] {
  const chips: CockpitSuggestionChip[] = [];
  const stage = (step: WorkflowStep) =>
    workflow.stages.find((s) => s.step === step);

  const harmony = stage("HARMONY");
  const counterpoint = stage("COUNTERPOINT");
  const orchestration = stage("ORCHESTRATION");

  if (harmony?.isComplete) {
    chips.push({
      id: "harmony-done",
      tone: "ok",
      icon: "✓",
      label: "Harmony Complete",
    });
  } else {
    chips.push({
      id: "harmony-pending",
      tone: "warn",
      icon: "⚠",
      label: "Add Harmony",
    });
  }

  if (counterpoint?.isComplete) {
    chips.push({
      id: "counterpoint-done",
      tone: "ok",
      icon: "✓",
      label: "Counterpoint Complete",
    });
  } else {
    chips.push({
      id: "counterpoint-pending",
      tone: "warn",
      icon: "⚠",
      label: "Add Counterpoint",
    });
  }

  if (orchestration?.isComplete) {
    chips.push({
      id: "orchestration-done",
      tone: "ok",
      icon: "✓",
      label: "Orchestration Complete",
    });
  } else {
    chips.push({
      id: "orchestration-pending",
      tone: "warn",
      icon: "⚠",
      label: "Missing Orchestration",
    });
  }

  if (input.aiPrompt.trim()) {
    chips.push({
      id: "prompt",
      tone: "info",
      icon: "○",
      label: input.aiPrompt.trim().slice(0, 48),
    });
  }

  return chips;
}

export function buildComposeCockpitSnapshot(
  input: SymphonyDashboardInput
): ComposeCockpitSnapshot {
  const workflow = evaluateWorkflow({
    tracks: input.tracks,
    aiPrompt: input.aiPrompt,
    leitmotif: input.leitmotif,
    measureChords: input.measureChords,
    activeStep: input.step,
    timeSignature: input.timeSignature,
  });

  const dashboard = buildSymphonyDashboard(input);
  const movementLabel = findMovementLabel(input);

  const pipeline: PipelineStageChip[] = COCKPIT_PIPELINE_STEPS.map((step) => {
    const stage = workflow.stages.find((s) => s.step === step)!;
    return {
      step,
      label: stage.label,
      isComplete: stage.isComplete,
      isActive: stage.isActive,
      statusIcon: pipelineStatusIcon(stage.isComplete, stage.isActive),
    };
  });

  const metrics = COCKPIT_METRIC_IDS.map((id) => {
    const metric = dashboard.qualityMetrics.metrics.find((m) => m.id === id)!;
    return { id, label: metric.label, score: metric.score };
  });

  const blueprintNodes: BlueprintNodeView[] = BLUEPRINT_LAYOUT.map((slot) => {
    const stage = workflow.stages.find((s) => s.step === slot.step)!;
    const label =
      slot.kind === "movement"
        ? movementLabel
        : slot.kind === "symphony"
          ? getSymphonyRoot(input.projectTree).name
          : slot.label;

    let projectNodeId: string | null = null;
    let measureStart = 0;
    if (slot.kind === "movement") {
      projectNodeId = input.projectTree.children[0]?.id ?? null;
      measureStart = input.projectTree.children[0]?.measureStart ?? 0;
    } else if (slot.kind === "symphony") {
      projectNodeId = input.projectTree.id;
      measureStart = input.projectTree.measureStart;
    } else if (slot.kind === "theme") {
      const selected = input.selectedProjectNodeId
        ? findProjectNode(input.projectTree, input.selectedProjectNodeId)
        : null;
      const themeSection =
        selected?.type === "section" &&
        /theme/i.test(selected.name)
          ? selected
          : findProjectNode(input.projectTree, "theme-b") ??
            findProjectNode(input.projectTree, "theme-a");
      projectNodeId = themeSection?.id ?? null;
      measureStart = themeSection?.measureStart ?? 4;
    }

    return {
      id: `bp-${slot.kind}`,
      label,
      kind: slot.kind,
      workflowStep: slot.step,
      summary: stage.description,
      measureStart,
      isComplete: stage.isComplete,
      isActive: stage.isActive,
      progress: stage.progress,
      projectNodeId,
      x: CANVAS_CENTER_X - NODE_WIDTH / 2,
      y: slot.y,
    };
  });

  return {
    pipeline,
    overallScore: dashboard.qualityMetrics.overallScore,
    metrics,
    suggestions: buildSuggestions(input, workflow),
    blueprintNodes,
    blueprintTitle: input.projectTree.name,
  };
}

export const BLUEPRINT_NODE_WIDTH = NODE_WIDTH;
export const BLUEPRINT_NODE_HEIGHT = 120;
export const BLUEPRINT_CANVAS_HEIGHT = 920;
