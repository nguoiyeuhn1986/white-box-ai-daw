import type { WorkflowStep } from "@/types/music";

export type CompositionMapNodeKind =
  | "motif"
  | "phrase"
  | "theme"
  | "section"
  | "development"
  | "movement"
  | "finale";

export interface CompositionMapNode {
  id: string;
  label: string;
  kind: CompositionMapNodeKind;
  measureStart: number;
  measureEnd: number;
  /** Link to Project Explorer node when applicable */
  projectNodeId: string | null;
  workflowStep: WorkflowStep | null;
  summary: string;
  progress: number;
  isComplete: boolean;
  isActive: boolean;
}

export interface CompositionMapSnapshot {
  title: string;
  nodes: CompositionMapNode[];
  totalMeasures: number;
  activeNodeId: string | null;
}
