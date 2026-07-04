import type { WorkflowStep } from "@/types/music";

/** Eight compositional stages in the AI Pipeline (excludes INSPIRATION / EXPORT). */
export type AiPipelineStage = Extract<
  WorkflowStep,
  | "MOTIF"
  | "PHRASE"
  | "THEME"
  | "HARMONY"
  | "COUNTERPOINT"
  | "ORCHESTRATION"
  | "MOVEMENT"
  | "SYMPHONY"
>;

export type AiPipelineStageStatus = "completed" | "current" | "pending";

export interface AiPipelineStageView {
  stage: AiPipelineStage;
  index: number;
  label: string;
  shortLabel: string;
  description: string;
  status: AiPipelineStageStatus;
  estimatedMs: number;
}

export interface AiPipelineState {
  completedStages: AiPipelineStage[];
  runningStage: AiPipelineStage | null;
}
